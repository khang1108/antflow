import { z } from 'zod';

// Read projection of origin/feature/red-team-v2 e7bcd65, not a second execution contract.
// Unknown fields (including exploit credentials/headers and raw oracle scripts) are discarded.
const id = z.string().min(1).max(240);
const timestamp = z.string().datetime({ offset: true });
export const campaignStatusSchema = z.enum([
  'planning', 'running', 'awaiting_confirmation', 'closed_confirmed',
  'closed_clean', 'closed_inconclusive', 'failed', 'cancelled',
]);
export const cellOutcomeSchema = z.enum(['probed_negative', 'candidate_submitted', 'blocked', 'not_applicable']);
export const campaignReadSchema = z.object({
  id, orgId: id, targetId: id, sessionId: id,
  systemId: id.nullable().optional(),
  members: z.array(z.unknown()).optional(),
  control: z.enum(['run', 'paused', 'stop_requested']).optional(),
  stoppedAgents: z.array(id).optional(),
  kind: z.enum(['audit', 'advisory', 'runtime']),
  status: campaignStatusSchema,
  budgetStepsUsed: z.number().int().nonnegative(),
  budgetStepsMax: z.number().int().positive(),
  createdAt: timestamp, updatedAt: timestamp, closedAt: timestamp.nullable(),
  playbookRuns: z.array(z.object({
    playbookId: id, playbookVersion: z.number().int().positive(),
    status: z.enum(['pending', 'running', 'done']),
    cellsGenerated: z.number().int().nonnegative(),
    cellsRun: z.number().int().nonnegative(),
    cellResults: z.array(z.object({
      cellId: id, outcome: cellOutcomeSchema, agent: id,
      evidence: z.string().max(1000), candidateId: id.nullable(), recordedAt: timestamp,
    })),
  })),
}).superRefine((campaign, ctx) => {
  for (const run of campaign.playbookRuns) {
    if (new Set(run.cellResults.map((cell) => cell.cellId)).size !== run.cellResults.length || run.cellResults.length > run.cellsGenerated) {
      ctx.addIssue({ code: 'custom', message: 'Invalid cell evidence inventory.' });
    }
  }
  if (campaign.status === 'closed_clean' && campaign.playbookRuns.some((run) => run.status !== 'done' || run.cellResults.length !== run.cellsGenerated || run.cellResults.some((cell) => cell.outcome === 'blocked'))) {
    ctx.addIssue({ code: 'custom', message: 'Clean result conflicts with incomplete or blocked coverage.' });
  }
});
export const campaignEntrySchema = z.object({
  id, campaignId: id, authorAgent: id,
  kind: z.enum(['note', 'hypothesis', 'probe_result', 'hint', 'escalation', 'human_hint']),
  body: z.string().max(4000), relatedPlaybookId: id.nullable(), createdAt: timestamp,
});
export const campaignCandidateSchema = z.object({
  id, campaignId: id, playbookId: id, submittedByAgent: id,
  title: z.string().max(240), vulnClass: z.string().max(80),
  severity: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']),
  confidence: z.enum(['standard', 'lower']),
  status: z.enum(['submitted', 'confirmed', 'rejected', 'needs_more_evidence']),
  rejectionReason: z.string().max(1000).nullable(), incidentId: id.nullable(),
  submittedAt: timestamp, resolvedAt: timestamp.nullable(),
  controls: z.array(z.object({
    id, description: z.string().max(300),
    derivation: z.enum(['owner_principal', 'anonymous_principal', 'sequential_replay', 'benign_replay', 'custom']),
  })),
});
export const campaignDetailReadSchema = z.object({
  campaign: campaignReadSchema,
  entries: z.array(campaignEntrySchema),
  candidates: z.array(campaignCandidateSchema),
  agentRuns: z.array(z.unknown()).optional(),
  judgeSessions: z.record(z.string(), z.array(z.unknown())).optional(),
  principals: z.array(z.unknown()).optional(),
  hypotheses: z.array(z.unknown()).optional(),
}).superRefine((detail, ctx) => {
  if ([...detail.entries, ...detail.candidates].some((item) => item.campaignId !== detail.campaign.id)) {
    ctx.addIssue({ code: 'custom', message: 'Campaign records have mismatched scope.' });
  }
});
export const targetSchema = z.object({ targetId: id, displayName: z.string().min(1) });
export type CampaignRead = z.infer<typeof campaignReadSchema>;
export type CampaignEntry = z.infer<typeof campaignEntrySchema>;
export type CampaignCandidate = z.infer<typeof campaignCandidateSchema>;
export type CampaignDetailRead = z.infer<typeof campaignDetailReadSchema>;
export type CampaignTargetRead = z.infer<typeof targetSchema>;
export type CampaignStatus = CampaignRead['status'];
export interface CampaignIndex {
  targets: CampaignTargetRead[];
  campaigns: CampaignRead[];
  unavailableTargets: CampaignTargetRead[];
}
