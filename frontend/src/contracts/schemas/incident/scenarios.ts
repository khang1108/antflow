import { z } from 'zod';
import { relativePathSchema, MAX_ENGAGEMENT_ROUNDS_PER_FINDING } from './primitives';
import { MAX_SCENARIO_REQUESTS, MAX_REQUEST_CONCURRENCY, EXTRACT_VAR_NAME_REGEX } from './impactChecks';

export const variantHttpMethodSchema = z.enum([
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
]);

export type VariantHttpMethod = z.infer<typeof variantHttpMethodSchema>;

export const variantRequestSchema = z.object({
  method: variantHttpMethodSchema,
  path: relativePathSchema,
  headers: z.record(z.string(), z.string()).optional(),
  query: z.record(z.string(), z.string()).optional(),
  body: z.unknown().optional(),
  /** Fire this many identical copies in parallel (race conditions); omitted = 1. */
  concurrency: z.number().int().min(1).max(MAX_REQUEST_CONCURRENCY).optional(),
  extract: z
    .record(
      z
        .string()
        .regex(
          EXTRACT_VAR_NAME_REGEX,
          'extract variable name must match ^[A-Za-z_][A-Za-z0-9_]{0,40}$',
        ),
      z.object({
        from: z.enum(['body', 'header', 'status']),
        path: z.string().trim().min(1).max(200).optional(),
      }),
    )
    .refine(
      (record) =>
        Object.keys(record).length <= 10 &&
        Object.keys(record).every((k) => EXTRACT_VAR_NAME_REGEX.test(k)),
      'extract may define at most 10 validly named variables',
    )
    .optional(),
  parallelGroup: z.string().trim().min(1).max(60).optional(),
});

export type VariantRequest = z.infer<typeof variantRequestSchema>;

export const variantScenarioSchema = z.object({
  id: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  requests: z.array(variantRequestSchema).min(1).max(MAX_SCENARIO_REQUESTS),
});

export type VariantScenario = z.infer<typeof variantScenarioSchema>;

/** A scenario that demonstrably flipped the frozen impact check; replayed against Blue's patches. */
export const winningExploitSchema = z.object({
  findingId: z.string().trim().min(1),
  /** 0 = Red's first exploit; 1+ = a winning variant from that Red/Blue round. */
  round: z.number().int().min(0).max(MAX_ENGAGEMENT_ROUNDS_PER_FINDING),
  exploit: variantScenarioSchema,
});

export type WinningExploit = z.infer<typeof winningExploitSchema>;
