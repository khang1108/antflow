import { z } from 'zod';
import { ISO_DATETIME_MESSAGE, SHA256_REGEX } from './primitives';

// Patch verification (design §9); declared before the finding detail that embeds the latest report.
/** tests = the fix repo's own tests, judge_fixed = an arbiter-judge `patch` session, integrity = diff checks. */
export const verificationCheckIdSchema = z.enum(['tests', 'judge_fixed', 'integrity']);

export type VerificationCheckId = z.infer<typeof verificationCheckIdSchema>;

/** Read leniently: reports written before design §9 carry the retired Trust Gate ids (G1–G7). */
export const verificationCheckResultSchema = z.object({
  id: z.string().trim().min(1).max(40),
  passed: z.boolean(),
  detail: z.string().max(500),
});

export type VerificationCheckResult = z.infer<typeof verificationCheckResultSchema>;

/** Deterministic classification of a verified diff; never taken from Blue's self-reported changeKind. */
export const changeClassSchema = z.enum(['stateless', 'stateful']);

export type ChangeClass = z.infer<typeof changeClassSchema>;

export const autonomyLevelSchema = z.union([z.literal(2), z.literal(3)]);

export type AutonomyLevel = z.infer<typeof autonomyLevelSchema>;

export const trustVerdictSchema = z.enum(['verified', 'failed']);

export type TrustVerdict = z.infer<typeof trustVerdictSchema>;

export const advisoryReviewArtifactSchema = z.object({
  agent: z.string().trim().min(1).default('gatekeeper-reviewer'),
  focusPolicyRef: z.string().trim().min(1),
  verdict: z.enum(['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED']),
  findings: z.array(
    z.object({
      ruleRef: z.string().trim().min(1),
      severity: z.enum(['INFO', 'MEDIUM', 'HIGH', 'CRITICAL']),
      rationale: z.string().trim().min(1),
      recommendedAction: z.string().trim().min(1),
    }),
  ),
  summaryMarkdown: z.string(),
});

export type AdvisoryReviewArtifact = z.infer<typeof advisoryReviewArtifactSchema>;

/**
 * Gates always report; the change class and autonomy fields are null until the ChangeClassifier
 * runs. A failed report is still classified (for the UI) but its autonomy level is always 3.
 */
export const trustReportSchema = z.object({
  incidentId: z.string().trim().min(1),
  findingId: z.string().trim().min(1),
  diffSha256: z.string().regex(SHA256_REGEX, 'diffSha256 must be a 64-char hex SHA-256'),
  verdict: trustVerdictSchema,
  gates: z.array(verificationCheckResultSchema).max(7),
  /** The arbiter-judge `patch` session behind `judge_fixed`; null on pre-§9 reports. */
  judgeSessionId: z.string().trim().min(1).max(80).nullable().default(null),
  changeClass: changeClassSchema.nullable().default(null),
  changeClassReasons: z.array(z.string()).default([]),
  autonomyLevel: autonomyLevelSchema.nullable().default(null),
  autonomyReason: z.string().nullable().default(null),
  /** E.g. Blue's declared changeKind disagrees with the deterministic classification. */
  warnings: z.array(z.string()).default([]),
  /** gatekeeper-reviewer's advisory review of a verified patch; it can only lower autonomy. */
  advisoryReview: advisoryReviewArtifactSchema.nullable().default(null),
  createdAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});

export type TrustReport = z.infer<typeof trustReportSchema>;
