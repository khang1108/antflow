import { createAmazonBedrock, type AmazonBedrockProviderSettings } from '@ai-sdk/amazon-bedrock';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV3, LanguageModelV4 } from '@ai-sdk/provider';
import { ValidationError } from '../../core/errors';

export const LLM_PROVIDER_TYPES = [
  'bedrock',
  'openai_compatible',
  'openai',
  'anthropic',
  'google',
] as const;

export type LlmProviderType = (typeof LLM_PROVIDER_TYPES)[number];
export type DynamicLanguageModel = LanguageModelV3 | LanguageModelV4;

export interface DynamicModelInput {
  provider: LlmProviderType;
  modelId: string;
  apiKey?: string;
  baseUrl?: string;
  awsRegion?: string;
  fetch?: typeof fetch;
  awsCredentials?: {
    accessKeyId: string;
    secretAccessKey: string;
    sessionToken?: string;
  };
}

export function createDynamicLanguageModel(input: DynamicModelInput): DynamicLanguageModel {
  const modelId = input.modelId.trim();
  if (!modelId) {
    throw new ValidationError('modelId is required to instantiate a language model.');
  }

  switch (input.provider) {
    case 'bedrock': {
      const settings: AmazonBedrockProviderSettings = {
        region: input.awsRegion,
        ...(input.fetch ? { fetch: input.fetch } : {}),
        ...(input.apiKey
          ? { apiKey: input.apiKey }
          : input.awsCredentials
            ? {
                accessKeyId: input.awsCredentials.accessKeyId,
                secretAccessKey: input.awsCredentials.secretAccessKey,
                sessionToken: input.awsCredentials.sessionToken,
              }
            : {}),
      };
      return createAmazonBedrock(settings)(modelId);
    }
    case 'openai_compatible': {
      if (!input.baseUrl) {
        throw new ValidationError('baseUrl is required for openai_compatible providers.');
      }
      return createOpenAICompatible({
        name: 'custom-gateway',
        baseURL: input.baseUrl,
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.fetch ? { fetch: input.fetch } : {}),
      })(modelId);
    }
    case 'openai':
      return createOpenAI({
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.baseUrl ? { baseURL: input.baseUrl } : {}),
        ...(input.fetch ? { fetch: input.fetch } : {}),
      })(modelId);
    case 'anthropic':
      return createAnthropic({
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.baseUrl ? { baseURL: input.baseUrl } : {}),
        ...(input.fetch ? { fetch: input.fetch } : {}),
      })(modelId);
    case 'google':
      return createGoogleGenerativeAI({
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.baseUrl ? { baseURL: input.baseUrl } : {}),
        ...(input.fetch ? { fetch: input.fetch } : {}),
      })(modelId);
  }
}

/** Reasoning effort a worker runs its model at; absent means the provider's own default. */
export const LLM_REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type LlmReasoningEffort = (typeof LLM_REASONING_EFFORTS)[number];

/** Extra generateText settings carrying a worker's effort to its provider. */
export interface ModelCallSettings {
  reasoning?: LlmReasoningEffort;
  providerOptions?: { bedrock: { reasoningConfig: { maxReasoningEffort: LlmReasoningEffort } } };
}

/**
 * Bedrock ignores the generic `reasoning` setting and only reads its own reasoningConfig (which
 * it maps to output_config.effort for Claude); every other provider maps `reasoning` itself.
 */
export function buildModelCallSettings(
  provider: LlmProviderType,
  effort: LlmReasoningEffort | undefined,
): ModelCallSettings {
  if (!effort) return {};
  if (provider === 'bedrock') {
    return { providerOptions: { bedrock: { reasoningConfig: { maxReasoningEffort: effort } } } };
  }
  return { reasoning: effort };
}

/** A worker's model, resolved from the admin-curated DB catalog. */
export interface ResolvedWorkerModel {
  model: LanguageModelV3;
  providerConfigId: string;
  provider: LlmProviderType;
  modelId: string;
  effort?: LlmReasoningEffort;
  /** Spread into generateText so the worker's effort reaches the provider. */
  callSettings: ModelCallSettings;
}

/** Agent-markdown `model_tier` (design §4): which class of model an agent needs, never a model name. */
export type AgentModelTier = 'frontier' | 'fast';

/**
 * Resolves a worker's model. With `tier`, an agent run of that worker asks for that class of model:
 * the worker's own model serves it if it is of that tier, otherwise another model of that tier
 * from the same admin-curated provider allowlist (worker's own model when none is).
 */
export type WorkerModelResolver = (
  orgId: string,
  runtimeBindingRef: string | null | undefined,
  tier?: AgentModelTier,
) => Promise<ResolvedWorkerModel>;

const FAST_MODEL_PATTERNS: readonly RegExp[] = [/haiku/, /flash/, /\bmini\b|-mini/, /nano/, /\blite\b|-lite/, /small/, /instant/];

/** Tier of a catalog modelId, by family name (small/cheap families are `fast`; everything else `frontier`). */
export function classifyModelTier(modelId: string): AgentModelTier {
  const normalized = normalizeModelIdForPricing(modelId);
  return FAST_MODEL_PATTERNS.some((pattern) => pattern.test(normalized)) ? 'fast' : 'frontier';
}

/** The model of `tier` to use from an allowlist: the preferred one if it fits, else the first that does. */
export function pickModelForTier(
  allowedModels: readonly string[],
  tier: AgentModelTier,
  preferred: readonly (string | null | undefined)[],
): string | null {
  for (const candidate of preferred) {
    if (candidate && allowedModels.includes(candidate) && classifyModelTier(candidate) === tier) return candidate;
  }
  return allowedModels.find((modelId) => classifyModelTier(modelId) === tier) ?? null;
}

/** USD per 1M tokens for one model family (Anthropic first-party list prices; partner rates differ). */
export interface ModelTokenPrice {
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
}

/**
 * Per-model token prices, matched against the catalog modelId (first-party `claude-sonnet-4-5`,
 * Bedrock `us.anthropic.claude-sonnet-4-5-20250929-v1:0`, ...). Order matters: more specific
 * versions first. A model with no entry is unpriced: cost telemetry records USD as unknown instead
 * of silently borrowing another model's rate.
 */
const MODEL_TOKEN_PRICES: ReadonlyArray<{ pattern: RegExp; price: ModelTokenPrice }> = [
  { pattern: /claude-fable-5-2/, price: { inputUsdPerMillion: 8, outputUsdPerMillion: 40 } },
  { pattern: /claude-fable-5(?:-1)?(?![-.]?\d)/, price: { inputUsdPerMillion: 10, outputUsdPerMillion: 50 } },
  { pattern: /claude-opus-5-5/, price: { inputUsdPerMillion: 4, outputUsdPerMillion: 20 } },
  { pattern: /claude-opus-(?:5|4-[5-8])(?![-.]?\d)/, price: { inputUsdPerMillion: 5, outputUsdPerMillion: 25 } },
  { pattern: /claude-opus-4(?:-[01])?(?![-.]?\d)/, price: { inputUsdPerMillion: 15, outputUsdPerMillion: 75 } },
  { pattern: /claude-sonnet-(?:5-5|5)(?![-.]?\d)/, price: { inputUsdPerMillion: 2, outputUsdPerMillion: 10 } },
  { pattern: /claude-sonnet-4(?:-[56])?(?![-.]?\d)/, price: { inputUsdPerMillion: 3, outputUsdPerMillion: 15 } },
  { pattern: /claude-haiku-5-5/, price: { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.5 } },
  { pattern: /claude-haiku-4-5/, price: { inputUsdPerMillion: 1, outputUsdPerMillion: 5 } },
];

/** Strips a trailing date stamp / Bedrock `-v1:0` suffix so `claude-sonnet-4-5-20250929-v1:0` matches `claude-sonnet-4-5`. */
function normalizeModelIdForPricing(modelId: string): string {
  return modelId
    .toLowerCase()
    .replace(/-v\d+(?::\d+)?$/, '')
    .replace(/[-@]\d{8}$/, '');
}

/** Token price for a catalog modelId, or null when the model is not in the price table. */
export function resolveModelTokenPrice(modelId: string): ModelTokenPrice | null {
  const normalized = normalizeModelIdForPricing(modelId);
  for (const entry of MODEL_TOKEN_PRICES) {
    if (entry.pattern.test(normalized)) return entry.price;
  }
  return null;
}

/** Coarse model size label on a core worker profile, shown in telemetry; the model itself comes from the DB catalog. */
export type ModelTierName = 'fast' | 'strong';
