import { z } from 'zod';
import { advisorySeveritySchema } from '@contracts/index';

export const targetImportOutcomeSchema = z.discriminatedUnion('outcome', [
  z.object({ targetId: z.string(), outcome: z.literal('not_affected'), reason: z.string() }),
  // Design §6: an affected import starts the advisory chain; an incident opens only when the
  // Arbiter confirms an exploit, and every other exit is a VEX statement.
  z.object({ targetId: z.string(), outcome: z.literal('campaign_started'), resolvedVersion: z.string() }),
  z.object({ targetId: z.string(), outcome: z.literal('campaign_running') }),
  z.object({
    targetId: z.string(),
    outcome: z.literal('already_open'),
    incidentId: z.string(),
  }),
  z.object({ targetId: z.string(), outcome: z.literal('error'), reason: z.string() }),
]);

export type TargetImportOutcome = z.infer<typeof targetImportOutcomeSchema>;

export const systemImpactLevelSchema = z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'NONE']);

export type SystemImpactLevel = z.infer<typeof systemImpactLevelSchema>;

export const contextualReachabilityTierSchema = z.enum([
  'entrypoint_reachable',
  'internal_code_called',
  'ungraphable_prod_dep',
  'uncalled_prod_dep',
  'dev_only_dep',
]);

export type ContextualReachabilityTier = z.infer<typeof contextualReachabilityTierSchema>;

export const advisoryAssessmentSchema = z.object({
  targetId: z.string(),
  packageName: z.string(),
  resolvedVersion: z.string(),
  dependencyScope: z.enum(['prod', 'dev_only']),
  reachabilityTier: contextualReachabilityTierSchema.or(z.string()),
  systemImpactLevel: systemImpactLevelSchema,
  systemImpactScore: z.number(),
  disposition: z.string(),
  incidentId: z.string().nullable(),
  matchedEntrypoints: z.array(z.string()).default([]),
  hasAuthGuard: z.boolean().default(false),
  structuralSignals: z.array(z.string()).default([]),
  rationale: z.string().default(''),
});

export type AdvisoryAssessment = z.infer<typeof advisoryAssessmentSchema>;

export const advisoryRecordSummarySchema = z.object({
  id: z.string(),
  advisoryId: z.string(),
  aliases: z.array(z.string()).optional(),
  ecosystem: z.enum(['npm', 'pypi', 'maven', 'packagist']),
  packageName: z.string(),
  severity: advisorySeveritySchema,
  status: z.enum(['received', 'not_affected', 'incident_opened']).or(z.string()).optional(),
  receivedAt: z.string(),
  summary: z.string().optional(),
  fixedVersions: z.array(z.string()).optional(),
  cvss: z.number().nullable().optional(),
  maxSystemImpactLevel: systemImpactLevelSchema.nullable().optional(),
  maxSystemImpactScore: z.number().nullable().optional(),
  assessments: z.array(advisoryAssessmentSchema).optional(),
});

export type AdvisoryRecordSummary = z.infer<typeof advisoryRecordSummarySchema>;

export type AdvisoryFilterBucket = 'all' | 'actionable' | 'queued' | 'uncalled' | 'dev_only';
