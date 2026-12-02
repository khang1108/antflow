import { z } from 'zod';
import { ISO_DATETIME_MESSAGE, SHA256_REGEX, MAX_ENGAGEMENT_ROUNDS_PER_FINDING, engagementRoundStatusSchema } from './primitives';

export const frozenImpactOracleSchema = z.object({
  findingId: z.string().trim().min(1),
  script: z.string().min(1),
  scriptSha256: z.string().regex(SHA256_REGEX, 'scriptSha256 must be a 64-char hex SHA-256'),
  cleanResult: z.literal(false),
  exploitedResult: z.literal(true),
  frozenAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});

export type FrozenImpactOracle = z.infer<typeof frozenImpactOracleSchema>;

export const remediationPlanSchema = z.object({
  findingId: z.string().trim().min(1),
  round: z.number().int().min(1).max(MAX_ENGAGEMENT_ROUNDS_PER_FINDING),
  strategy: z.enum(['dependency_upgrade', 'code_mitigation', 'both']),
  targetVersion: z.string().trim().min(1).optional(),
  filesToChange: z.array(z.string().trim().min(1)),
  risks: z.array(z.string().trim().min(1)),
  /** New test from `regression-writer` that encodes the PoC and the control; kept only if testCommand passed. */
  regressionTest: z
    .object({
      path: z.string().trim().min(1),
      coversExploit: z.string().trim().min(1),
      coversControl: z.string().trim().min(1),
    })
    .optional(),
});

export type RemediationPlan = z.infer<typeof remediationPlanSchema>;

export const engagementRoundSchema = z.object({
  findingId: z.string().trim().min(1),
  round: z.number().int().min(1).max(MAX_ENGAGEMENT_ROUNDS_PER_FINDING),
  status: engagementRoundStatusSchema,
  patchDiffSha256: z
    .string()
    .regex(SHA256_REGEX, 'patchDiffSha256 must be a 64-char hex SHA-256')
    .optional(),
  phase1Passed: z.boolean().optional(),
  variantsTried: z.number().int().nonnegative(),
  winningVariantIds: z.array(z.string().trim().min(1)),
});

export type EngagementRound = z.infer<typeof engagementRoundSchema>;

export const finalVerificationSchema = z.object({
  findingId: z.string().trim().min(1),
  diffSha256: z.string().regex(SHA256_REGEX, 'diffSha256 must be a 64-char hex SHA-256'),
  /** §9 (1): the fix repo's own test suite passed, pre-existing tests untouched. */
  testCommandPassed: z.literal(true),
  existingTestsUnmodified: z.literal(true),
  /** §9 (2): the arbiter-judge `patch` session that ruled `fixed` on a fresh system with this diff. */
  judgeSessionId: z.string().trim().min(1).max(80),
  judgeVerdict: z.literal('fixed'),
  /** §14.8: every member's commit the judge session ran (the fix target at the verified commit). */
  verifiedOn: z
    .array(z.object({ targetId: z.string().trim().min(1).max(80), commitSha: z.string().max(80).nullable(), patched: z.boolean() }))
    .max(8)
    .default([]),
});

export type FinalVerification = z.infer<typeof finalVerificationSchema>;
