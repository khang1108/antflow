import { z } from 'zod';
import { ISO_DATETIME_MESSAGE, SHA256_REGEX } from './primitives';
import { canaryConfigSchema } from './policies';

// ---------------------------------------------------------------------------
// P3: Shield Gateway, containment, canary rollout and incident metrics (spec v6.0 §3.4, §3.8, §6.5, §9.3)
// ---------------------------------------------------------------------------

export const isoDatetime = () => z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE });

export const deploymentVariantSchema = z.enum(['stable', 'candidate']);

export type DeploymentVariant = z.infer<typeof deploymentVariantSchema>;

/** Gateway sliding-window metrics for one variant; internal probe requests are excluded. */
export const variantMetricsSchema = z.object({
  requests: z.number().int().nonnegative(),
  err5xxPct: z.number().min(0).max(100),
  p95Ms: z.number().nonnegative(),
  /** 2xx share over the manifest's businessRoutes; 100 when there were no business requests. */
  businessSuccessPct: z.number().min(0).max(100),
  businessRequests: z.number().int().nonnegative(),
});

export type VariantMetrics = z.infer<typeof variantMetricsSchema>;

export const rolloutStatusSchema = z.enum([
  'pending',
  'starting',
  'canary',
  'passed',
  'rolled_back',
  'aborted',
]);

export type RolloutStatus = z.infer<typeof rolloutStatusSchema>;

export const rolloutStepVerdictSchema = z.enum(['pending', 'pass', 'violation']);

export type RolloutStepVerdict = z.infer<typeof rolloutStepVerdictSchema>;

export const rolloutStepSchema = z.object({
  index: z.number().int().nonnegative(),
  weightPct: z.number().int().min(0).max(100),
  startedAt: isoDatetime(),
  endedAt: isoDatetime().nullable(),
  stable: variantMetricsSchema.nullable(),
  candidate: variantMetricsSchema.nullable(),
  invariantsPassed: z.boolean().nullable(),
  exploitReplayBlocked: z.boolean().nullable(),
  verdict: rolloutStepVerdictSchema,
  /** Which signal violated (hard or statistical); null unless verdict = violation. */
  violation: z.string().max(500).nullable(),
});

export type RolloutStep = z.infer<typeof rolloutStepSchema>;

export const rolloutSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  findingId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  policyId: z.string().trim().min(1),
  commitSha: z.string().regex(/^[a-f0-9]{40}$/, 'commitSha must be a 40-char hex git SHA'),
  diffSha256: z.string().regex(SHA256_REGEX, 'diffSha256 must be a 64-char hex SHA-256'),
  status: rolloutStatusSchema,
  /** Index into canary.steps; null before the first step starts. */
  currentStep: z.number().int().nonnegative().nullable(),
  canary: canaryConfigSchema,
  steps: z.array(rolloutStepSchema),
  rollbackReason: z.string().max(500).nullable(),
  rollbackLatencyMs: z.number().int().nonnegative().nullable(),
  /** Candidate requests served before the rollback took effect (M6). */
  candidateRequestsBeforeRollback: z.number().int().nonnegative().nullable(),
  /** Every staging canary step passed; the result is evidence on the Draft PR. */
  passedAt: isoDatetime().nullable(),
  startedAt: isoDatetime(),
  endedAt: isoDatetime().nullable(),
  startedBy: z.string().trim().min(1),
});

export type Rollout = z.infer<typeof rolloutSchema>;
