import { z } from 'zod';
import { ISO_DATETIME_MESSAGE, SHA256_REGEX, vulnClassSchema, advisorySeveritySchema, incidentSourceSchema, incidentStatusSchema, findingStatusSchema, publishModeSchema } from './primitives';
import { advisoryDigestSchema, reachablePathSchema, auditHypothesisSchema, exposureReportSchema } from './advisories';
import { frozenImpactOracleSchema, remediationPlanSchema, engagementRoundSchema, finalVerificationSchema } from './remediation';
import { trustReportSchema } from './verification';

export const containmentModeSchema = z.enum(['none', 'active', 'lifted', 'expired']);

export type ContainmentMode = z.infer<typeof containmentModeSchema>;

export const incidentSummarySchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  source: incidentSourceSchema,
  targetId: z.string().trim().min(1),
  advisoryId: z.string().trim().min(1).nullable(),
  accountableHumanId: z.string().trim().min(1),
  status: incidentStatusSchema,
  severity: advisorySeveritySchema.nullable(),
  title: z.string().trim().min(1).max(240),
  containmentMode: containmentModeSchema.default('none'),
  findingsCount: z.number().int().nonnegative().default(0),
  openedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  updatedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  closedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
});

export type IncidentSummary = z.infer<typeof incidentSummarySchema>;

export const incidentFindingDetailSchema = z.object({
  id: z.string().trim().min(1),
  incidentId: z.string().trim().min(1),
  findingKey: z.string().trim().min(1),
  title: z.string().trim().min(1),
  vulnClass: vulnClassSchema,
  severity: advisorySeveritySchema,
  status: findingStatusSchema,
  branchName: z.string().trim().min(1).nullable(),
  diffSha256: z.string().regex(SHA256_REGEX).nullable(),
  prNumber: z.number().int().positive().nullable(),
  prUrl: z.string().url().nullable(),
  publishMode: publishModeSchema.nullable(),
  policyId: z.string().trim().min(1).nullable(),
  approvalRequestId: z.string().trim().min(1).nullable(),
  oracle: frozenImpactOracleSchema.nullable(),
  remediationPlans: z.array(remediationPlanSchema).default([]),
  rounds: z.array(engagementRoundSchema).default([]),
  // A record from another schema version is shown as unverified instead of failing the whole incident.
  finalVerification: finalVerificationSchema.nullable().catch(null),
  /** Latest patch-verification report for this finding (null until verification ran). */
  trustReport: trustReportSchema.nullable().default(null),
  /** Design §14.8: the system, the member the exploit entered (and its exposure), and the repo Blue fixes. */
  systemId: z.string().trim().min(1).nullable().default(null),
  entryServiceId: z.string().trim().min(1).nullable().default(null),
  entryExposure: z.enum(['public', 'internal']).nullable().default(null),
  fixTargetId: z.string().trim().min(1).nullable().default(null),
  createdAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
  updatedAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }),
});

export type IncidentFindingDetail = z.infer<typeof incidentFindingDetailSchema>;

export const incidentDetailSchema = z.object({
  incident: incidentSummarySchema,
  campaignCandidate: z.object({
    campaignId: z.string().min(1),
    candidateId: z.string().min(1),
  }).nullable().optional(),
  cveBlock: z.object({
    digest: advisoryDigestSchema.nullable(),
    containment: z.object({
      mode: containmentModeSchema,
      note: z.string().nullable(),
      expiresAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
    }),
  }),
  impactBlock: z.object({
    exposure: exposureReportSchema.nullable(),
    hypothesis: auditHypothesisSchema.nullable().default(null),
    huntSummary: z.object({
      status: z.enum(['not_run', 'clean', 'hits_found']),
      matchCount: z.number().int().nonnegative(),
      firstSeenAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
      lastSeenAt: z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE }).nullable(),
    }),
    tt77SeverityRef: z.string().nullable(),
  }),
  evidenceBlock: z.object({
    oracles: z.array(frozenImpactOracleSchema),
    exploitSummaries: z.array(
      z.object({
        findingId: z.string().trim().min(1),
        summary: z.string(),
        requestPreview: z.string().optional(),
        responsePreview: z.string().optional(),
      }),
    ),
    reachablePaths: z.array(reachablePathSchema),
  }),
  remediationBlock: z.object({
    findings: z.array(incidentFindingDetailSchema),
  }),
});

export type IncidentDetail = z.infer<typeof incidentDetailSchema>;
