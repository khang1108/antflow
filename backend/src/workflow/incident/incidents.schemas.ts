import { z } from 'zod';
import { entryExposureSchema } from '../../contracts/system';
import {
  advisoryDigestSchema,
  auditHypothesisSchema,
  advisorySeveritySchema,
  containmentModeSchema,
  engagementRoundStatusSchema,
  exposureReportSchema,
  finalVerificationSchema,
  findingStatusSchema,
  frozenImpactOracleSchema,
  MAX_ENGAGEMENT_ROUNDS_PER_FINDING,
  incidentSourceSchema,
  incidentStatusSchema,
  publishModeSchema,
  reachablePathSchema,
  remediationPlanSchema,
  vulnClassSchema,
  winningExploitSchema,
} from '../../contracts/incident';
import { securityEventTypeSchema } from '../../contracts/types';

export const openIncidentInputSchema = z.object({
  source: incidentSourceSchema,
  targetId: z.string().trim().min(1).max(120),
  advisoryId: z.string().trim().min(1).max(120).optional(),
  accountableHumanId: z.string().trim().min(1).max(120),
  workerId: z.string().trim().min(1).max(120).optional(),
  title: z.string().trim().min(1).max(240).optional(),
  severity: advisorySeveritySchema.optional(),
});
export type OpenIncidentInput = z.infer<typeof openIncidentInputSchema>;

export const transitionIncidentInputSchema = z.object({
  to: incidentStatusSchema,
  reason: z.string().trim().min(1).max(1000),
  evidence: z.record(z.string(), z.unknown()).optional(),
  eventType: securityEventTypeSchema.optional(),
  containmentMode: containmentModeSchema.optional(),
  containmentNote: z.string().trim().max(500).nullable().optional(),
});
export type TransitionIncidentInput = z.infer<typeof transitionIncidentInputSchema>;

export const listIncidentsFilterSchema = z.object({
  status: incidentStatusSchema.optional(),
  source: incidentSourceSchema.optional(),
  targetId: z.string().trim().min(1).max(120).optional(),
});
export type ListIncidentsFilter = z.infer<typeof listIncidentsFilterSchema>;

export const attachFindingInputSchema = z.object({
  findingKey: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(240),
  vulnClass: vulnClassSchema,
  severity: advisorySeveritySchema,
  branchName: z.string().trim().min(1).max(200).optional(),
  oracle: frozenImpactOracleSchema.optional(),
  /** Design §14.8: where the confirmed exploit entered the system. */
  systemId: z.string().trim().min(1).max(80).optional(),
  entryServiceId: z.string().trim().min(1).max(80).optional(),
  entryExposure: entryExposureSchema.optional(),
});
export type AttachFindingInput = z.infer<typeof attachFindingInputSchema>;

export const transitionFindingInputSchema = z.object({
  to: findingStatusSchema,
  reason: z.string().trim().min(1).max(1000).optional(),
  branchName: z.string().trim().min(1).max(200).optional(),
  diffSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  publishedIdempotencyKey: z.string().trim().min(1).max(300).optional(),
  prNumber: z.number().int().positive().optional(),
  prUrl: z.string().url().optional(),
  publishMode: publishModeSchema.optional(),
  policyId: z.string().trim().min(1).max(120).optional(),
  approvalRequestId: z.string().trim().min(1).max(120).optional(),
  finalVerification: finalVerificationSchema.optional(),
});
export type TransitionFindingInput = z.infer<typeof transitionFindingInputSchema>;

export const recordRoundInputSchema = z.object({
  roundNumber: z.number().int().min(1).max(MAX_ENGAGEMENT_ROUNDS_PER_FINDING),
  status: engagementRoundStatusSchema,
  remediationPlan: remediationPlanSchema.optional(),
  patchDiffSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  phase1Passed: z.boolean().optional(),
  variantsTried: z.number().int().nonnegative().default(0),
  winningVariantIds: z.array(z.string().trim().min(1)).default([]),
  oracleRetries: z.number().int().nonnegative().default(0),
});
export type RecordRoundInput = z.infer<typeof recordRoundInputSchema>;

export const patchIncidentDetailInputSchema = z.object({
  title: z.string().trim().min(1).max(240).optional(),
  severity: advisorySeveritySchema.optional(),
  containmentMode: containmentModeSchema.optional(),
  containmentNote: z.string().trim().max(500).nullable().optional(),
  digest: advisoryDigestSchema.optional(),
  hypothesis: auditHypothesisSchema.optional(),
  exposure: exposureReportSchema.optional(),
  reachability: z.array(reachablePathSchema).optional(),
  oracle: frozenImpactOracleSchema.optional(),
  winningExploit: winningExploitSchema.optional(),
  tt77SeverityRef: z.string().trim().min(1).max(120).optional(),
  campaignCandidate: z
    .object({ campaignId: z.string().trim().min(1).max(80), candidateId: z.string().trim().min(1).max(80) })
    .optional(),
  huntSummary: z
    .object({
      status: z.enum(['not_run', 'clean', 'hits_found']),
      matchCount: z.number().int().nonnegative(),
      firstSeenAt: z.string().datetime({ offset: true }).nullable(),
      lastSeenAt: z.string().datetime({ offset: true }).nullable(),
    })
    .optional(),
});
export type PatchIncidentDetailInput = z.infer<typeof patchIncidentDetailInputSchema>;
