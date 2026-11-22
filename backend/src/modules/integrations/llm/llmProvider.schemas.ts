import { z } from 'zod';
import { LLM_PROVIDER_TYPES, type LlmProviderType } from '../../security-engine/llm/modelRegistry';

export const llmProviderTypeSchema = z.enum(LLM_PROVIDER_TYPES);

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

const optionalShortTrimmed = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().min(1).max(200).optional(),
);

const httpBaseUrlSchema = z.preprocess(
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
    isDefault: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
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
  isDefault: z.boolean().optional(),
});

export const llmProviderIdParamsSchema = z.object({
  id: z.string().trim().min(1),
});

export type CreateLlmProviderInput = z.infer<typeof createLlmProviderSchema>;
export type UpdateLlmProviderInput = z.infer<typeof updateLlmProviderSchema>;
