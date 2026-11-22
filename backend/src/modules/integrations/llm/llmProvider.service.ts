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
  createDynamicLanguageModel,
  type DynamicLanguageModel,
  type LlmProviderType,
} from '../../security-engine/llm/modelRegistry';
import type { LlmProviderRepository, StoredLlmProviderConfig } from './llmProvider.repository';
import {
  CURATED_MODELS_BY_PROVIDER,
  type CreateLlmProviderInput,
  type UpdateLlmProviderInput,
} from './llmProvider.schemas';

export interface PublicLlmProviderConfig {
  id: string;
  displayName: string;
  provider: LlmProviderType;
  baseUrl: string | null;
  awsRegion: string | null;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  defaultModel: string | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AvailableLlmModelProvider {
  id: string;
  displayName: string;
  provider: LlmProviderType;
  defaultModel: string | null;
  isDefault: boolean;
  models: string[];
}

export interface LlmProviderServiceDeps {
  dbClient: DatabaseClient;
  repo: LlmProviderRepository;
  auditRepo: AuditRepository;
  vaultCrypto: VaultCrypto;
  tokenGenerator: TokenGenerator;
  clock: Clock;
  fetchImpl?: typeof fetch;
}

export interface LlmProviderService {
  listConfigs(ctx: RequestContext): Promise<{
    providers: PublicLlmProviderConfig[];
    curatedModels: typeof CURATED_MODELS_BY_PROVIDER;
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
  ): Promise<{ ok: boolean; latencyMs: number; message: string }>;
  /** Internal backend-only model instantiation using an engineer's encrypted config. */
  resolveLanguageModel(
    owner: { orgId: string; principalId: string },
    binding?: { providerConfigId?: string; modelId?: string },
  ): Promise<DynamicLanguageModel | null>;
  collectPrincipalSecrets(orgId: string, principalId: string): Promise<string[]>;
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

  async function requireOwned(ctx: RequestContext, id: string): Promise<StoredLlmProviderConfig> {
    const existing = await deps.repo.findById(ctx.orgId, ctx.actorId, id);
    if (!existing) {
      throw new NotFoundError(`LLM provider configuration '${id}' not found.`);
    }
    return existing;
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

  return {
    async listConfigs(ctx) {
      const rows = await deps.repo.listByPrincipal(ctx.orgId, ctx.actorId);
      return {
        providers: rows.map(toPublicConfig),
        curatedModels: CURATED_MODELS_BY_PROVIDER,
      };
    },

    async listAvailableModels(orgId) {
      const rows = await deps.repo.listByOrg(orgId);
      return {
        providers: rows.map((row) => ({
          id: row.id,
          displayName: row.displayName,
          provider: row.provider,
          defaultModel: row.defaultModel,
          isDefault: row.isDefault,
          models: deduplicateNonEmpty([
            row.defaultModel,
            ...(CURATED_MODELS_BY_PROVIDER[row.provider] ?? []),
          ]),
        })),
      };
    },

    async createConfig(ctx, input) {
      const nowIso = deps.clock.now().toISOString();
      const id = deps.tokenGenerator.generateId('llmcfg');
      const encryptedApiKey = input.apiKey ? deps.vaultCrypto.encrypt(input.apiKey) : null;
      const apiKeyHint = input.apiKey ? maskSecretHint(input.apiKey) : null;

      const saved = await deps.dbClient.withTransaction(async () => {
        if (input.isDefault) {
          await deps.repo.clearDefault(ctx.orgId, ctx.actorId);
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
          defaultModel: input.defaultModel ?? null,
          isDefault: input.isDefault,
          nowIso,
        });
      });

      await deps.auditRepo.append(ctx, {
        action: 'integration:llm:create',
        targetType: 'llm_provider_config',
        targetId: saved.id,
        outcome: 'success',
        evidence: {
          displayName: saved.displayName,
          provider: saved.provider,
          hasApiKey: Boolean(saved.encryptedApiKey),
          defaultModel: saved.defaultModel,
          isDefault: saved.isDefault,
        },
      });

      return { provider: toPublicConfig(saved) };
    },

    async updateConfig(ctx, id, input) {
      await requireOwned(ctx, id);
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

      const updated = await deps.dbClient.withTransaction(async () => {
        if (input.isDefault) {
          await deps.repo.clearDefault(ctx.orgId, ctx.actorId);
        }
        return deps.repo.update(ctx.orgId, ctx.actorId, id, {
          displayName: input.displayName,
          baseUrl: input.baseUrl,
          awsRegion: input.awsRegion,
          encryptedApiKey: nextEncryptedKey,
          apiKeyHint: nextHint,
          defaultModel: input.defaultModel,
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
        evidence: {
          displayName: updated.displayName,
          provider: updated.provider,
          hasApiKey: Boolean(updated.encryptedApiKey),
          defaultModel: updated.defaultModel,
          isDefault: updated.isDefault,
        },
      });

      return { provider: toPublicConfig(updated) };
    },

    async deleteConfig(ctx, id) {
      const existing = await requireOwned(ctx, id);
      const deleted = await deps.repo.delete(ctx.orgId, ctx.actorId, id);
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
      const cfg = await requireOwned(ctx, id);
      const apiKey = cfg.encryptedApiKey ? deps.vaultCrypto.decrypt(cfg.encryptedApiKey) : undefined;
      const curated = deduplicateNonEmpty([cfg.defaultModel, ...CURATED_MODELS_BY_PROVIDER[cfg.provider]]);

      if (cfg.provider === 'openai_compatible' || cfg.provider === 'openai') {
        const base = cfg.baseUrl ?? 'https://api.openai.com/v1';
        const live = await fetchLiveOpenAIModels(base, apiKey);
        if (live.ok) {
          const merged = deduplicateNonEmpty([cfg.defaultModel, ...live.models]);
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

    async testConnection(ctx, id) {
      const cfg = await requireOwned(ctx, id);
      const started = deps.clock.now().getTime();
      const apiKey = cfg.encryptedApiKey ? deps.vaultCrypto.decrypt(cfg.encryptedApiKey) : undefined;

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

      const modelId = cfg.defaultModel ?? CURATED_MODELS_BY_PROVIDER[cfg.provider][0];
      if (!modelId) {
        return {
          ok: false,
          latencyMs: 0,
          message: 'No modelId configured or curated for this provider.',
        };
      }
      try {
        createDynamicLanguageModel({
          provider: cfg.provider,
          modelId,
          apiKey,
          baseUrl: cfg.baseUrl ?? undefined,
          awsRegion: cfg.awsRegion ?? undefined,
        });
        return {
          ok: true,
          latencyMs: Math.max(0, deps.clock.now().getTime() - started),
          message: `Provider '${cfg.displayName}' (${cfg.provider}) validated with encrypted key & model '${modelId}'.`,
        };
      } catch (error) {
        return {
          ok: false,
          latencyMs: Math.max(0, deps.clock.now().getTime() - started),
          message: error instanceof Error ? error.message : 'Failed to instantiate provider model.',
        };
      }
    },

    async resolveLanguageModel(owner, binding) {
      const cfg = binding?.providerConfigId
        ? await deps.repo.findById(owner.orgId, owner.principalId, binding.providerConfigId)
        : await deps.repo.findDefaultByPrincipal(owner.orgId, owner.principalId);

      if (!cfg) {
        return null;
      }

      const modelId =
        binding?.modelId?.trim() ||
        cfg.defaultModel ||
        CURATED_MODELS_BY_PROVIDER[cfg.provider][0];
      if (!modelId) {
        throw new ValidationError(`No modelId available for provider config '${cfg.id}'.`);
      }

      const apiKey = cfg.encryptedApiKey ? deps.vaultCrypto.decrypt(cfg.encryptedApiKey) : undefined;
      return createDynamicLanguageModel({
        provider: cfg.provider,
        modelId,
        apiKey,
        baseUrl: cfg.baseUrl ?? undefined,
        awsRegion: cfg.awsRegion ?? undefined,
      });
    },

    async collectPrincipalSecrets(orgId, principalId) {
      const rows = await deps.repo.listByPrincipal(orgId, principalId);
      const secrets: string[] = [];
      for (const row of rows) {
        if (!row.encryptedApiKey) continue;
        try {
          const decrypted = deps.vaultCrypto.decrypt(row.encryptedApiKey);
          if (decrypted) secrets.push(decrypted);
        } catch {
          // Skip rows encrypted with a rotated/unavailable key rather than crashing redaction
        }
      }
      return secrets;
    },
  };
}
