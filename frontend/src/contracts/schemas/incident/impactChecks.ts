import { z } from 'zod';
import { relativePathSchema } from './primitives';

export const impactCheckOpSchema = z.enum([
  'eq',
  'neq',
  'gt',
  'gte',
  'lt',
  'lte',
  'empty',
  'not_empty',
  'contains',
]);

export type ImpactCheckOp = z.infer<typeof impactCheckOpSchema>;

export const impactCheckProbeSchema = z.object({
  method: z.literal('GET'),
  path: relativePathSchema,
  jsonPath: z.string().trim().min(1).max(200),
  op: impactCheckOpSchema,
  value: z.unknown(),
});

export type ImpactCheckProbe = z.infer<typeof impactCheckProbeSchema>;

/** Max scenario requests; a response probe can only point inside this range. */
export const MAX_SCENARIO_REQUESTS = 20;

/** Max parallel copies of one scenario request (race conditions). */
export const MAX_REQUEST_CONCURRENCY = 8;

export const LOWERCASE_HEADER_REGEX = /^[a-z0-9!#$%&'*+.^_`|~-]+$/;

export const EXTRACT_VAR_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;

export const responseProbeSchema = z
  .object({
    requestIndex: z.number().int().min(0).max(MAX_SCENARIO_REQUESTS - 1),
    status: z.number().int().min(100).max(599).optional(),
    jsonPath: z.string().trim().min(1).max(200).optional(),
    op: impactCheckOpSchema.optional(),
    value: z.unknown().optional(),
    minMatches: z.number().int().min(1).max(MAX_REQUEST_CONCURRENCY).optional(),
    header: z
      .string()
      .min(1)
      .max(100)
      .regex(LOWERCASE_HEADER_REGEX, 'header must be a lowercase HTTP header name')
      .optional(),
    maxDurationMs: z.number().int().min(1).max(30_000).optional(),
  })
  .refine(
    (probe) =>
      probe.status !== undefined ||
      probe.maxDurationMs !== undefined ||
      (probe.jsonPath !== undefined && probe.op !== undefined) ||
      (probe.header !== undefined && probe.op !== undefined),
    {
      message: 'a response probe needs a status, maxDurationMs, or a jsonPath/header with an op',
    },
  )
  .refine((probe) => !(probe.jsonPath !== undefined && probe.header !== undefined), {
    message: 'jsonPath and header cannot both be set on the same response probe',
  })
  .refine(
    (probe) =>
      (probe.jsonPath !== undefined || probe.header !== undefined) === (probe.op !== undefined),
    {
      message: 'op must be given together with jsonPath or header',
    },
  );

export type ResponseProbe = z.infer<typeof responseProbeSchema>;

export const impactCheckSpecSchema = z
  .object({
    probes: z.array(impactCheckProbeSchema).max(20),
    responseProbes: z.array(responseProbeSchema).min(1).max(10).optional(),
    combinator: z.enum(['all', 'any']).default('all'),
  })
  .refine((spec) => spec.probes.length > 0 || (spec.responseProbes?.length ?? 0) > 0, {
    message: 'an impact check needs at least one GET probe or response probe',
  });

export type ImpactCheckSpec = z.infer<typeof impactCheckSpecSchema>;
