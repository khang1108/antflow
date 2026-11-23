import type { LanguageModelV3 } from '@ai-sdk/provider';
import { APICallError, generateText } from 'ai';
import { NotFoundError, ValidationError } from '../../../core/errors';
import {
  maskSecretHint,
  type Clock,
  type TokenGenerator,
  type VaultCrypto,
} from '../../../core/security';
import type { DatabaseClient } from '../../../db/client';
import type { AuditRepository } from '../../../repositories/auditRepository';
import type { RequestContext } from '../../../repositories/types';
import {
  buildModelCallSettings,
  createDynamicLanguageModel,
  type DynamicLanguageModel,
  type LlmProviderType,
  type LlmReasoningEffort,
  type ResolvedWorkerModel,
} from '../../security-engine/llm/modelRegistry';
import {
  decodeRuntimeBindingRef,
  type WorkerModelSelection,
} from '../../security-engine/workforce/workerProfiles';
import type { LlmProviderRepository, StoredLlmProviderConfig } from './llmProvider.repository';
import {
  CURATED_MODELS_BY_PROVIDER,
  type CreateLlmProviderInput,
  type UpdateLlmProviderInput,
} from './llmProvider.schemas';
import {
  BEDROCK_INFERENCE_PROFILES_BY_REGION,
  bedrockProfilesForRegion,
} from './bedrockInferenceProfiles';

export interface PublicLlmProviderConfig {
  id: string;
  displayName: string;
  provider: LlmProviderType;
  baseUrl: string | null;
  awsRegion: string | null;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  defaultModel: string | null;
  allowedModels: string[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Secret-blind catalog entry members pick a worker model from. */
export interface AvailableLlmModelProvider {
  id: string;
  displayName: string;
  provider: LlmProviderType;
  defaultModel: string | null;
  isDefault: boolean;
  models: string[];
}

export type { ResolvedWorkerModel };

export interface LlmProviderServiceDeps {
  dbClient: DatabaseClient;
  repo: LlmProviderRepository;
  auditRepo: AuditRepository;
  vaultCrypto: VaultCrypto;
  tokenGenerator: TokenGenerator;
  clock: Clock;
  fetchImpl?: typeof fetch;
  /** Overridable in tests; the default sends a real 1-token generation to the provider. */
  probeModel?: (model: DynamicLanguageModel) => Promise<void>;
}

export interface LlmProviderService {
  listConfigs(ctx: RequestContext): Promise<{
    providers: PublicLlmProviderConfig[];
    curatedModels: typeof CURATED_MODELS_BY_PROVIDER;
    bedrockInferenceProfiles: typeof BEDROCK_INFERENCE_PROFILES_BY_REGION;
  }>;
  listAvailableModels(orgId: string): Promise<{
    providers: AvailableLlmModelProvider[];
  }>;
  createConfig(
    ctx: RequestContext,
    input: CreateLlmProviderInput,
  ): Promise<{ provider: PublicLlmProviderConfig }>;
  updateConfig(
    ctx: RequestContext,
    id: string,
    input: UpdateLlmProviderInput,
  ): Promise<{ provider: PublicLlmProviderConfig }>;
  deleteConfig(ctx: RequestContext, id: string): Promise<void>;
  listModels(
    ctx: RequestContext,
    id: string,
  ): Promise<{ models: string[]; source: 'live' | 'curated'; liveFetchError?: string }>;
  testConnection(
    ctx: RequestContext,
    id: string,
    modelId?: string,
  ): Promise<{ ok: boolean; latencyMs: number; message: string }>;
  /** Throws unless the config is in this org and still allows the model. */
  assertSelectableModel(orgId: string, selection: WorkerModelSelection): Promise<void>;
  /**
   * Resolves a worker's model: its own selection, else the org default provider's default
   * model. Fails closed if the config is gone or the model is no longer allowed.
   */
  resolveWorkerModel(orgId: string, runtimeBindingRef?: string | null): Promise<ResolvedWorkerModel>;
  collectOrgSecrets(orgId: string): Promise<string[]>;
}

function toPublicConfig(row: StoredLlmProviderConfig): PublicLlmProviderConfig {
  return {
    id: row.id,
    displayName: row.displayName,
    provider: row.provider,
    baseUrl: row.baseUrl,
    awsRegion: row.awsRegion,
    hasApiKey: Boolean(row.encryptedApiKey),
    apiKeyHint: row.apiKeyHint,
    defaultModel: row.defaultModel,
    allowedModels: row.allowedModels,
    isDefault: row.isDefault,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function deduplicateNonEmpty(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = raw?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

/**
 * The default model is always one of the allowed models: an empty list with a default becomes
 * [default]; a default outside a non-empty list is rejected.
 */
function normalizeModelCatalog(
  allowedModels: readonly string[],
  defaultModel: string | null,
): { allowedModels: string[]; defaultModel: string | null } {
  const allowed = deduplicateNonEmpty([...allowedModels]);
  if (!defaultModel) return { allowedModels: allowed, defaultModel: null };
  if (allowed.length === 0) return { allowedModels: [defaultModel], defaultModel };
  if (!allowed.includes(defaultModel)) {
    throw new ValidationError(`defaultModel '${defaultModel}' must be one of the allowed models.`);
  }
  return { allowedModels: allowed, defaultModel };
}

function decryptSecretsFromConfigs(
  vaultCrypto: VaultCrypto,
  rows: readonly StoredLlmProviderConfig[],
): string[] {
  const secrets: string[] = [];
  for (const row of rows) {
    if (!row.encryptedApiKey) continue;
    try {
      const decrypted = vaultCrypto.decrypt(row.encryptedApiKey);
      if (decrypted) secrets.push(decrypted);
    } catch {
      // Skip rows encrypted with a rotated/unavailable key rather than crashing redaction
    }
  }
  return secrets;
}

function extractOpenAIModelIds(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object') return [];
  const data = (payload as { data?: unknown; models?: unknown }).data ?? (payload as { models?: unknown }).models;
  if (!Array.isArray(data)) return [];
  return deduplicateNonEmpty(
    data.map((entry) => {
      if (typeof entry === 'string') return entry;
      if (entry && typeof entry === 'object' && 'id' in entry && typeof entry.id === 'string') {
        return entry.id;
      }
      return undefined;
    }),
  );
}

export function createLlmProviderService(deps: LlmProviderServiceDeps): LlmProviderService {
  const fetchFn = deps.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  const probe =
    deps.probeModel ??
    (async (model: DynamicLanguageModel) => {
      await generateText({
        model,
        prompt: 'Reply with OK.',
        maxOutputTokens: 8,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(15000),
      });
    });

  async function requireInOrg(ctx: RequestContext, id: string): Promise<StoredLlmProviderConfig> {
    const existing = await deps.repo.findById(ctx.orgId, id);
    if (!existing) {
      throw new NotFoundError(`LLM provider configuration '${id}' not found.`);
    }
    return existing;
  }

  function decryptApiKey(cfg: StoredLlmProviderConfig): string | undefined {
    return cfg.encryptedApiKey ? deps.vaultCrypto.decrypt(cfg.encryptedApiKey) : undefined;
  }

  function catalogEvidence(cfg: StoredLlmProviderConfig) {
    return {
      displayName: cfg.displayName,
      provider: cfg.provider,
      hasApiKey: Boolean(cfg.encryptedApiKey),
      defaultModel: cfg.defaultModel,
      allowedModels: cfg.allowedModels,
      isDefault: cfg.isDefault,
    };
  }

  async function fetchLiveOpenAIModels(
    baseUrl: string,
    apiKey?: string,
  ): Promise<{ ok: true; models: string[] } | { ok: false; error: string }> {
    const endpoint = `${baseUrl.replace(/\/+$/, '')}/models`;
    try {
      const res = await fetchFn(endpoint, {
        method: 'GET',
        headers: {
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        return { ok: false, error: `HTTP ${res.status} from ${endpoint}` };
      }
      const raw = (await res.json()) as unknown;
      const models = extractOpenAIModelIds(raw);
      return { ok: true, models };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Failed to reach provider /models endpoint',
      };
    }
  }

  async function requireSelectable(
    orgId: string,
    selection: WorkerModelSelection,
  ): Promise<StoredLlmProviderConfig> {
    const cfg = await deps.repo.findById(orgId, selection.providerConfigId);
    if (!cfg) {
      throw new ValidationError(
        `LLM provider '${selection.providerConfigId}' was not found in this organization.`,
      );
    }
    if (!cfg.allowedModels.includes(selection.modelId)) {
      throw new ValidationError(
        `Model '${selection.modelId}' is not allowed for provider '${cfg.displayName}'. Ask an org admin to allow it.`,
      );
    }
    return cfg;
  }

  return {
    async listConfigs(ctx) {
      const rows = await deps.repo.listByOrg(ctx.orgId);
      return {
        providers: rows.map(toPublicConfig),
        curatedModels: CURATED_MODELS_BY_PROVIDER,
        bedrockInferenceProfiles: BEDROCK_INFERENCE_PROFILES_BY_REGION,
      };
    },

    async listAvailableModels(orgId) {
      const rows = await deps.repo.listByOrg(orgId);
      return {
        providers: rows
          .filter((row) => row.allowedModels.length > 0)
          .map((row) => ({
            id: row.id,
            displayName: row.displayName,
            provider: row.provider,
            defaultModel: row.defaultModel,
            isDefault: row.isDefault,
            models: row.allowedModels,
          })),
      };
    },

    async createConfig(ctx, input) {
      const nowIso = deps.clock.now().toISOString();
      const id = deps.tokenGenerator.generateId('llmcfg');
      const encryptedApiKey = input.apiKey ? deps.vaultCrypto.encrypt(input.apiKey) : null;
      const apiKeyHint = input.apiKey ? maskSecretHint(input.apiKey) : null;
      // A new Bedrock provider allows every inference profile its region can call, so the admin
      // only has to supply a (short-term) key; a default outside that list is rejected.
      const seededModels =
        input.provider === 'bedrock' && input.allowedModels.length === 0
          ? bedrockProfilesForRegion(input.awsRegion).map((profile) => profile.id)
          : input.allowedModels;
      const catalog = normalizeModelCatalog(seededModels, input.defaultModel ?? null);

      const saved = await deps.dbClient.withTransaction(async () => {
        if (input.isDefault) {
          await deps.repo.clearDefault(ctx.orgId);
        }
        return deps.repo.create({
          id,
          orgId: ctx.orgId,
          principalId: ctx.actorId,
          displayName: input.displayName,
          provider: input.provider,
          baseUrl: input.baseUrl ?? null,
          awsRegion: input.awsRegion ?? null,
          encryptedApiKey,
          apiKeyHint,
          defaultModel: catalog.defaultModel,
          allowedModels: catalog.allowedModels,
          isDefault: input.isDefault,
          nowIso,
        });
      });

      await deps.auditRepo.append(ctx, {
        action: 'integration:llm:create',
        targetType: 'llm_provider_config',
        targetId: saved.id,
        outcome: 'success',
        evidence: catalogEvidence(saved),
      });

      return { provider: toPublicConfig(saved) };
    },

    async updateConfig(ctx, id, input) {
      const existing = await requireInOrg(ctx, id);
      const nowIso = deps.clock.now().toISOString();

      let nextEncryptedKey: string | null | undefined;
      let nextHint: string | null | undefined;
      if (input.clearApiKey) {
        nextEncryptedKey = null;
        nextHint = null;
      } else if (input.apiKey !== undefined) {
        nextEncryptedKey = deps.vaultCrypto.encrypt(input.apiKey);
        nextHint = maskSecretHint(input.apiKey);
      }

      const catalog =
        input.allowedModels !== undefined || input.defaultModel !== undefined
          ? normalizeModelCatalog(
              input.allowedModels ?? existing.allowedModels,
              input.defaultModel !== undefined ? input.defaultModel : existing.defaultModel,
            )
          : undefined;

      const updated = await deps.dbClient.withTransaction(async () => {
        if (input.isDefault) {
          await deps.repo.clearDefault(ctx.orgId);
        }
        return deps.repo.update(ctx.orgId, id, {
          displayName: input.displayName,
          baseUrl: input.baseUrl,
          awsRegion: input.awsRegion,
          encryptedApiKey: nextEncryptedKey,
          apiKeyHint: nextHint,
          defaultModel: catalog?.defaultModel,
          allowedModels: catalog?.allowedModels,
          isDefault: input.isDefault,
          updatedAt: nowIso,
        });
      });

      if (!updated) {
        throw new NotFoundError(`LLM provider configuration '${id}' not found.`);
      }

      await deps.auditRepo.append(ctx, {
        action: 'integration:llm:update',
        targetType: 'llm_provider_config',
        targetId: updated.id,
        outcome: 'success',
        evidence: catalogEvidence(updated),
      });

      return { provider: toPublicConfig(updated) };
    },

    async deleteConfig(ctx, id) {
      const existing = await requireInOrg(ctx, id);
      const deleted = await deps.repo.delete(ctx.orgId, id);
      if (!deleted) {
        throw new NotFoundError(`LLM provider configuration '${id}' not found.`);
      }
      await deps.auditRepo.append(ctx, {
        action: 'integration:llm:delete',
        targetType: 'llm_provider_config',
        targetId: existing.id,
        outcome: 'success',
        evidence: {
          displayName: existing.displayName,
          provider: existing.provider,
        },
      });
    },

    async listModels(ctx, id) {
      const cfg = await requireInOrg(ctx, id);
      const apiKey = decryptApiKey(cfg);
      const curated = deduplicateNonEmpty([
        ...cfg.allowedModels,
        ...(cfg.provider === 'bedrock'
          ? bedrockProfilesForRegion(cfg.awsRegion).map((profile) => profile.id)
          : CURATED_MODELS_BY_PROVIDER[cfg.provider]),
      ]);

      if (cfg.provider === 'openai_compatible' || cfg.provider === 'openai') {
        const base = cfg.baseUrl ?? 'https://api.openai.com/v1';
        const live = await fetchLiveOpenAIModels(base, apiKey);
        if (live.ok) {
          const merged = deduplicateNonEmpty([...cfg.allowedModels, ...live.models]);
          return {
            models: merged.length > 0 ? merged : curated,
            source: 'live',
          };
        }
        return {
          models: curated,
          source: 'curated',
          liveFetchError: live.error,
        };
      }

      return {
        models: curated,
        source: 'curated',
      };
    },

    async testConnection(ctx, id, requestedModelId) {
      const cfg = await requireInOrg(ctx, id);
      if (requestedModelId && !cfg.allowedModels.includes(requestedModelId)) {
        throw new ValidationError(`Model '${requestedModelId}' is not in this provider's allowed models.`);
      }
      const started = deps.clock.now().getTime();
      const apiKey = decryptApiKey(cfg);

      if (cfg.provider === 'openai_compatible' || cfg.provider === 'openai') {
        const base = cfg.baseUrl ?? 'https://api.openai.com/v1';
        const live = await fetchLiveOpenAIModels(base, apiKey);
        const latencyMs = Math.max(0, deps.clock.now().getTime() - started);
        if (live.ok) {
          return {
            ok: true,
            latencyMs,
            message: `Connected (${live.models.length} model(s) listed by gateway).`,
          };
        }
        return {
          ok: false,
          latencyMs,
          message: live.error,
        };
      }

      if (cfg.provider === 'bedrock' && !cfg.awsRegion) {
        return {
          ok: false,
          latencyMs: 0,
          message: 'AWS region is required for Bedrock provider configurations.',
        };
      }

      if ((cfg.provider === 'anthropic' || cfg.provider === 'google') && !apiKey) {
        return {
          ok: false,
          latencyMs: 0,
          message: `API key is required for ${cfg.provider} provider configurations.`,
        };
      }

      const modelId =
        requestedModelId ??
        cfg.defaultModel ?? cfg.allowedModels[0] ?? CURATED_MODELS_BY_PROVIDER[cfg.provider][0];
      if (!modelId) {
        return {
          ok: false,
          latencyMs: 0,
          message: 'No modelId configured or curated for this provider.',
        };
      }
      try {
        const model = createDynamicLanguageModel({
          provider: cfg.provider,
          modelId,
          apiKey,
          baseUrl: cfg.baseUrl ?? undefined,
          awsRegion: cfg.awsRegion ?? undefined,
        });
        await probe(model);
        return {
          ok: true,
          latencyMs: Math.max(0, deps.clock.now().getTime() - started),
          message: `Connected: '${modelId}' answered a live test request.`,
        };
      } catch (error) {
        return {
          ok: false,
          latencyMs: Math.max(0, deps.clock.now().getTime() - started),
          message: describeProviderError(error),
        };
      }
    },

    async assertSelectableModel(orgId, selection) {
      await requireSelectable(orgId, selection);
    },

    async resolveWorkerModel(orgId, runtimeBindingRef) {
      const binding = decodeRuntimeBindingRef(runtimeBindingRef);
      let cfg: StoredLlmProviderConfig;
      let modelId: string;
      let effort: LlmReasoningEffort | undefined;
      if (binding?.model) {
        cfg = await requireSelectable(orgId, binding.model);
        modelId = binding.model.modelId;
        effort = binding.model.effort;
      } else {
        const fallback = await deps.repo.findDefault(orgId);
        if (!fallback) {
          throw new ValidationError(
            'This worker has no model selected and the organization has no default LLM provider. Ask an org admin to set one.',
          );
        }
        const fallbackModel = fallback.defaultModel ?? fallback.allowedModels[0];
        if (!fallbackModel || !fallback.allowedModels.includes(fallbackModel)) {
          throw new ValidationError(
            `Default LLM provider '${fallback.displayName}' has no allowed model. Ask an org admin to add one.`,
          );
        }
        cfg = fallback;
        modelId = fallbackModel;
      }

      const model = createDynamicLanguageModel({
        provider: cfg.provider,
        modelId,
        apiKey: decryptApiKey(cfg),
        baseUrl: cfg.baseUrl ?? undefined,
        awsRegion: cfg.awsRegion ?? undefined,
      }) as LanguageModelV3;
      return {
        model,
        providerConfigId: cfg.id,
        provider: cfg.provider,
        modelId,
        ...(effort ? { effort } : {}),
        callSettings: buildModelCallSettings(cfg.provider, effort),
      };
    },

    async collectOrgSecrets(orgId) {
      return decryptSecretsFromConfigs(deps.vaultCrypto, await deps.repo.listByOrg(orgId));
    },
  };
}

const PROVIDER_ERROR_BODY_LIMIT = 300;

/**
 * Human-readable reason for a failed provider call. Bedrock rejections often surface as an
 * APICallError with an empty message, so fall back to the HTTP status and the provider's body.
 */
function describeProviderError(error: unknown): string {
  if (APICallError.isInstance(error)) {
    const parts: string[] = [];
    if (error.message.trim()) parts.push(error.message.trim());
    if (error.statusCode !== undefined) parts.push(`HTTP ${error.statusCode}`);
    const body = error.responseBody?.trim();
    if (body && !parts.some((part) => part.includes(body))) {
      parts.push(body.length > PROVIDER_ERROR_BODY_LIMIT ? `${body.slice(0, PROVIDER_ERROR_BODY_LIMIT)}…` : body);
    }
    if (parts.length > 0) return parts.join(' · ');
  }
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (error instanceof Error && error.name && error.name !== 'Error') return `${error.name} (no message from provider)`;
  return 'Provider test request failed without an error message.';
}
