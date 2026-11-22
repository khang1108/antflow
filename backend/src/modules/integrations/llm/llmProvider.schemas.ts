import { z } from 'zod';
import {
  LLM_PROVIDER_TYPES,
  LLM_REASONING_EFFORTS,
  type LlmProviderType,
} from '../../security-engine/llm/modelRegistry';

export const llmProviderTypeSchema = z.enum(LLM_PROVIDER_TYPES);
export const llmReasoningEffortSchema = z.enum(LLM_REASONING_EFFORTS);

const modelIdSchema = z.string().trim().min(1).max(200);

/** Models members may pick for their workers; deduplicated, order kept. */
export const allowedModelsSchema = z
  .array(modelIdSchema)
  .max(100)
  .transform((models) => [...new Set(models)]);

/** A member's pick from the catalog; validated against the config's allowed models server-side. */
export const workerModelSelectionSchema = z.object({
  providerConfigId: z.string().trim().min(1).max(120),
  modelId: modelIdSchema,
  effort: llmReasoningEffortSchema.optional(),
});
export type WorkerModelSelectionInput = z.infer<typeof workerModelSelectionSchema>;

export const CURATED_MODELS_BY_PROVIDER: Record<LlmProviderType, readonly string[]> = {
  bedrock: [
    'us.anthropic.claude-sonnet-4-5-20250929-v1:0',
    'us.anthropic.claude-haiku-4-5-20251001-v1:0',
    'anthropic.claude-3-5-sonnet-20241022-v2:0',
  ],
  openai_compatible: [
    'gpt-4o',
    'claude-sonnet-4-5',
    'deepseek-chat',
    'qwen2.5-coder:32b',
    'llama-3.3-70b-instruct',
  ],
  openai: ['gpt-4.1', 'gpt-4.1-mini', 'o3-mini', 'gpt-4o'],
  anthropic: [
    'claude-sonnet-4-5-20250929',
    'claude-haiku-4-5-20251001',
    'claude-3-7-sonnet-20250219',
  ],
  google: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
};

export const optionalShortTrimmed = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().min(1).max(200).optional(),
);

export const httpBaseUrlSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z
    .string()
    .trim()
    .refine((raw) => {
      try {
        const u = new URL(raw);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'baseUrl must be a valid http:// or https:// URL')
    .transform((raw) => raw.replace(/\/+$/, ''))
    .optional(),
);

export const createLlmProviderSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    provider: llmProviderTypeSchema,
    baseUrl: httpBaseUrlSchema,
    awsRegion: optionalShortTrimmed,
    apiKey: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().min(1).max(500).optional(),
    ),
    defaultModel: optionalShortTrimmed,
    allowedModels: allowedModelsSchema.default([]),
    isDefault: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (val.defaultModel && val.allowedModels.length > 0 && !val.allowedModels.includes(val.defaultModel)) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultModel'],
        message: 'defaultModel must be one of allowedModels.',
      });
    }
    if (val.provider === 'openai_compatible' && !val.baseUrl) {
      ctx.addIssue({
        code: 'custom',
        path: ['baseUrl'],
        message: 'baseUrl is required for openai_compatible providers.',
      });
    }
  });

export const updateLlmProviderSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  baseUrl: httpBaseUrlSchema.nullable().optional(),
  awsRegion: optionalShortTrimmed.nullable().optional(),
  apiKey: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(1).max(500).optional(),
  ),
  clearApiKey: z.boolean().optional(),
  defaultModel: optionalShortTrimmed.nullable().optional(),
  allowedModels: allowedModelsSchema.optional(),
  isDefault: z.boolean().optional(),
});

export const llmProviderIdParamsSchema = z.object({
  id: z.string().trim().min(1),
});

export type CreateLlmProviderInput = z.infer<typeof createLlmProviderSchema>;
export type UpdateLlmProviderInput = z.infer<typeof updateLlmProviderSchema>;
