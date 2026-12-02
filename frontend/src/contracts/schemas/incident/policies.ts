import { z } from 'zod';
import { ISO_DATETIME_MESSAGE, GITHUB_REPO_REGEX, policyStatusSchema } from './primitives';

export const canaryThresholdsSchema = z.object({
  /** candidate 5xx may exceed stable by at most this many percentage points. */
  max5xxDeltaPct: z.number().min(0).max(100),
  /** p95 violation needs both ratio > maxP95Ratio and an absolute increase >= minP95DeltaMs. */
  maxP95Ratio: z.number().min(1).max(100),
  minP95DeltaMs: z.number().min(0).max(60_000),
  maxBusinessSuccessDropPct: z.number().min(0).max(100),
});

export type CanaryThresholds = z.infer<typeof canaryThresholdsSchema>;

export const canaryConfigSchema = z
  .object({
    steps: z.array(z.number().int().min(1).max(100)).min(1).max(10),
    holdSeconds: z.number().int().min(10).max(86_400),
    minRequestsPerStep: z.number().int().min(1).max(1_000_000),
    maxStepSeconds: z.number().int().min(10).max(86_400),
    thresholds: canaryThresholdsSchema,
  })
  .refine((c) => c.steps.every((w, i) => i === 0 || w > c.steps[i - 1]!), 'canary steps must strictly increase')
  .refine((c) => c.steps[c.steps.length - 1] === 100, 'the last canary step must be 100')
  .refine((c) => c.maxStepSeconds >= c.holdSeconds, 'maxStepSeconds must be >= holdSeconds');

export type CanaryConfig = z.infer<typeof canaryConfigSchema>;

/** Demo defaults from spec §3.8; production policies should use minutes-to-hours per step. */
export const DEFAULT_CANARY_CONFIG: CanaryConfig = {
  steps: [5, 25, 50, 100],
  holdSeconds: 30,
  minRequestsPerStep: 200,
  maxStepSeconds: 120,
  thresholds: { max5xxDeltaPct: 1, maxP95Ratio: 1.5, minP95DeltaMs: 50, maxBusinessSuccessDropPct: 2 },
};

/** Level-1 actions a policy pre-authorizes; anything not listed needs an ApprovalRequest. */
export const containmentActionKindSchema = z.enum(['block_signature']);

export type ContainmentActionKind = z.infer<typeof containmentActionKindSchema>;

/**
 * Remediation policy extended into the spec v6 Autonomy Policy (one per target): the Draft-PR
 * scope it always had, plus the level-2 canary config and the pre-authorized containment playbook.
 * Defaults keep pre-P3 rows valid and fail closed (level 2 off, no containment actions).
 */
export const remediationPolicySchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  githubRepo: z.string().trim().regex(GITHUB_REPO_REGEX, 'must be in owner/repo format'),
  allowedAction: z.literal('open_draft_pr'),
  branchPrefix: z.literal('antflow/fix-'),
  requiredChecks: z
    .array(z.string().trim().min(1))
    .default(['phase1_oracle', 'engagement_held', 'held_out_variants']),
  status: policyStatusSchema,
  signedBy: z.string().trim().min(1),
  signedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  expiresAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  revokedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
  revokedBy: z.string().trim().min(1).nullable(),
  level2Enabled: z.boolean().default(false),
  /** Globs added on top of the classifier's built-in protected paths; a match forces level 3. */
  protectedPaths: z.array(z.string().trim().min(1).max(300)).max(100).default([]),
  canary: canaryConfigSchema.default(DEFAULT_CANARY_CONFIG),
});

export type RemediationPolicy = z.infer<typeof remediationPolicySchema>;

export const autonomyPolicySchema = remediationPolicySchema;

export type AutonomyPolicy = RemediationPolicy;
