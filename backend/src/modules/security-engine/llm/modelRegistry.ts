import { createAmazonBedrock, type AmazonBedrockProviderSettings } from '@ai-sdk/amazon-bedrock';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModelV3, LanguageModelV4 } from '@ai-sdk/provider';
import { ValidationError } from '../../../core/errors';
import type { BackendEnv } from '../../../core/config/env';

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
      })(modelId);
    }
    case 'openai':
      return createOpenAI({
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.baseUrl ? { baseURL: input.baseUrl } : {}),
      })(modelId);
    case 'anthropic':
      return createAnthropic({
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.baseUrl ? { baseURL: input.baseUrl } : {}),
      })(modelId);
    case 'google':
      return createGoogleGenerativeAI({
        ...(input.apiKey ? { apiKey: input.apiKey } : {}),
        ...(input.baseUrl ? { baseURL: input.baseUrl } : {}),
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

export type WorkerModelResolver = (
  orgId: string,
  runtimeBindingRef: string | null | undefined,
) => Promise<ResolvedWorkerModel>;

/** Legacy v4.2 audit pipeline (dagExecutor) tiers, still read from env; v5.0 workers use the DB catalog. */
export type ModelTierName = 'fast' | 'strong';

const MODEL_TIER_NAMES: readonly ModelTierName[] = ['fast', 'strong'];

export type ModelAuthMode = 'bearer_token' | 'iam_credentials' | 'not_configured';

export interface ModelRegistryHealth {
  provider: 'bedrock';
  region?: string;
  authMode: ModelAuthMode;
  configuredTiers: ModelTierName[];
  missingTiers: ModelTierName[];
}

export interface ModelRegistry {
  getModel(tier: ModelTierName): LanguageModelV3;
  /** Never includes apiKey/accessKeyId/secretAccessKey — safe to serve from a health endpoint. */
  describeHealth(): ModelRegistryHealth;
}

export function createModelRegistry(security: BackendEnv['security']): ModelRegistry {
  const { aws, models } = security;

  const authMode: ModelAuthMode = aws.bearerToken
    ? 'bearer_token'
    : aws.credentials
      ? 'iam_credentials'
      : 'not_configured';

  const getModel = (tier: ModelTierName): LanguageModelV3 => {
    const tierConfig = models[tier];
    if (!tierConfig) {
      throw new ValidationError(
        `Model tier '${tier}' is not configured (set ANTFLOW_${tier.toUpperCase()}_PROVIDER / ANTFLOW_${tier.toUpperCase()}_MODEL)`,
      );
    }

    switch (tierConfig.provider) {
      case 'bedrock':
        return createDynamicLanguageModel({
          provider: 'bedrock',
          modelId: tierConfig.model,
          apiKey: aws.bearerToken,
          awsRegion: aws.region,
          awsCredentials: aws.credentials,
        }) as LanguageModelV3;
      default:
        throw new ValidationError(`Unsupported model provider '${tierConfig.provider}'`);
    }
  };

  const describeHealth = (): ModelRegistryHealth => ({
    provider: 'bedrock',
    region: aws.region,
    authMode,
    configuredTiers: MODEL_TIER_NAMES.filter((tier) => models[tier] !== undefined),
    missingTiers: MODEL_TIER_NAMES.filter((tier) => models[tier] === undefined),
  });

  return { getModel, describeHealth };
}
