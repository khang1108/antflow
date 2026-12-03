import { z } from 'zod';
import { advisorySeveritySchema, impactCheckSpecSchema, variantScenarioSchema } from './incident';
import { systemSnapshotMemberSchema } from './system';

const ISO_DATETIME_MESSAGE = 'must be a valid ISO-8601 datetime with timezone offset';
const isoDatetime = () => z.string().datetime({ offset: true, message: ISO_DATETIME_MESSAGE });

/**
 * Design doc §3.1: a campaign is the red-team run against one target. Hypotheses, probes and
 * partial results live on its blackboard; only an Arbiter-confirmed finding becomes an Incident.
 */
export const campaignKindSchema = z.enum(['audit', 'advisory', 'runtime']);
export type CampaignKind = z.infer<typeof campaignKindSchema>;

export const campaignStatusSchema = z.enum([
  'planning',
  'running',
  'awaiting_confirmation',
  'closed_confirmed',
  'closed_clean',
  /** Nothing confirmed, but some playbook cell never got an evidenced result: not a clean bill. */
  'closed_inconclusive',
  'failed',
  'cancelled',
]);
export type CampaignStatus = z.infer<typeof campaignStatusSchema>;
/** Statuses a campaign never leaves; reaching one closes every agent run still open (migration 0016). */
export const TERMINAL_CAMPAIGN_STATUSES: ReadonlySet<CampaignStatus> = new Set<CampaignStatus>([
  'closed_confirmed',
  'closed_clean',
  'closed_inconclusive',
  'failed',
  'cancelled',
]);

/** Design §10 row 4: a human's steering of a running campaign, read by the runner between steps. */
export const campaignControlSchema = z.enum(['run', 'paused', 'stop_requested']);
export type CampaignControl = z.infer<typeof campaignControlSchema>;

/**
 * What a hunter reports for one matrix cell (`record_cell_result`). The orchestrator checks the
 * evidence against the probes it actually saw before storing it; a hunter's word alone never counts.
 */
export const cellOutcomeSchema = z.enum(['probed_negative', 'candidate_submitted', 'blocked', 'not_applicable']);
export type CellOutcome = z.infer<typeof cellOutcomeSchema>;

export const campaignCellResultSchema = z.object({
  cellId: z.string().trim().min(1).max(20),
  outcome: cellOutcomeSchema,
  agent: z.string().trim().min(1).max(120),
  evidence: z.string().trim().min(1).max(1000),
  candidateId: z.string().trim().min(1).nullable().default(null),
  recordedAt: isoDatetime(),
});
export type CampaignCellResult = z.infer<typeof campaignCellResultSchema>;

/** One applicable playbook's progress within a campaign (§3.1 mandatory-coverage rule). */
export const MAX_DYNAMIC_CELLS = 40;

export const campaignPlaybookRunSchema = z.object({
  playbookId: z.string().trim().min(1).max(120),
  playbookVersion: z.number().int().positive(),
  status: z.enum(['pending', 'running', 'done']),
  cellsGenerated: z.number().int().nonnegative().default(0),
  cellsRun: z.number().int().nonnegative().default(0),
  /** Latest evidenced result per cell; the playbook is `done` only once every cell has one. */
  cellResults: z.array(campaignCellResultSchema).default([]),
  /**
   * Cells added while the campaign runs (open-hunt: one per threat-modeler hypothesis), numbered
   * after the static matrix cells. Coverage counts them exactly like matrix cells.
   */
  dynamicCells: z.array(z.record(z.string(), z.string().max(1000))).max(MAX_DYNAMIC_CELLS).default([]),
  startedAt: isoDatetime().nullable().default(null),
  completedAt: isoDatetime().nullable().default(null),
});
export type CampaignPlaybookRun = z.infer<typeof campaignPlaybookRunSchema>;

export const campaignSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  /** The entry member (a system of one: the only target). */
  targetId: z.string().trim().min(1),
  /** Design §14.3/§14.6: the system attacked, frozen at start with each member's commit. */
  systemId: z.string().trim().min(1).nullable().default(null),
  members: z.array(systemSnapshotMemberSchema).default([]),
  kind: campaignKindSchema,
  status: campaignStatusSchema,
  /** Which worker is accountable for this run (red-lead's owner worker). */
  accountableHumanId: z.string().trim().min(1),
  sessionId: z.string().trim().min(1),
  /** Playbooks the orchestrator must run before the campaign can close (§3.1). */
  playbookRuns: z.array(campaignPlaybookRunSchema).default([]),
  budgetStepsUsed: z.number().int().nonnegative().default(0),
  budgetStepsMax: z.number().int().positive().default(400),
  control: campaignControlSchema.default('run'),
  /** Agents a human stopped individually; the runner never spawns or continues them. */
  stoppedAgents: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
  /** The signal that started this campaign (e.g. 'CVE-2025-29927'); null for a plain audit. */
  originRef: z.string().trim().min(1).max(120).nullable().default(null),
  createdAt: isoDatetime(),
  updatedAt: isoDatetime(),
  closedAt: isoDatetime().nullable().default(null),
});
export type Campaign = z.infer<typeof campaignSchema>;

/**
 * One candidate submitted by a playbook agent (`submit_candidate` tool) for Arbiter confirmation.
 * Carries its own exploit scenario and the playbook's control list; the Arbiter derives the actual
 * control requests from these (§7), never trusting Red's own verdict.
 */
export const findingCandidateStatusSchema = z.enum([
  'submitted',
  'confirmed',
  'rejected',
  /** The judge could not tell, or its citations did not satisfy the rule (design §7). */
  'needs_more_evidence',
]);
export type FindingCandidateStatus = z.infer<typeof findingCandidateStatusSchema>;

export const candidateControlSchema = z.object({
  id: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(300),
  /** How the control's request differs from the exploit scenario (swap principal, drop auth, …). */
  derivation: z.enum(['owner_principal', 'anonymous_principal', 'sequential_replay', 'benign_replay', 'custom']),
  /** For `custom`: an explicit scenario the Arbiter runs as-is instead of deriving one. */
  scenario: variantScenarioSchema.optional(),
});
export type CandidateControl = z.infer<typeof candidateControlSchema>;

export const findingCandidateSchema = z.object({
  id: z.string().trim().min(1),
  campaignId: z.string().trim().min(1),
  playbookId: z.string().trim().min(1),
  submittedByAgent: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(240),
  vulnClass: z.string().trim().min(1).max(80),
  severity: advisorySeveritySchema,
  exploit: variantScenarioSchema,
  oracle: impactCheckSpecSchema,
  controls: z.array(candidateControlSchema).min(1),
  /** Test principal (manifest `testPrincipals`) that legitimately owns the targeted object. */
  ownerPrincipal: z.string().trim().min(1).max(40).nullable().default(null),
  /**
   * Design §14.6: the system member (targetId) the exploit enters through; requests without their
   * own `service` go there. Null = the campaign's entry member (a system of one).
   */
  entryService: z.string().trim().min(1).max(80).nullable().default(null),
  /** Red-authored oracle with no playbook/invariant backing it is flagged, never silently trusted. */
  confidence: z.enum(['standard', 'lower']).default('standard'),
  status: findingCandidateStatusSchema,
  rejectionReason: z.string().trim().max(1000).nullable().default(null),
  incidentId: z.string().trim().min(1).nullable().default(null),
  submittedAt: isoDatetime(),
  resolvedAt: isoDatetime().nullable().default(null),
});
export type FindingCandidate = z.infer<typeof findingCandidateSchema>;

/** A free-form note on the shared campaign blackboard (§3.1, §4 `blackboard_read`/`blackboard_write`). */
export const blackboardEntrySchema = z.object({
  id: z.string().trim().min(1),
  campaignId: z.string().trim().min(1),
  authorAgent: z.string().trim().min(1).max(120),
  /** `human_hint`: authenticated human guidance (design §10 row 4); only the steering API writes it. */
  kind: z.enum(['note', 'hypothesis', 'probe_result', 'hint', 'escalation', 'human_hint']),
  body: z.string().trim().min(1).max(4000),
  relatedPlaybookId: z.string().trim().min(1).max(120).nullable().default(null),
  createdAt: isoDatetime(),
});
export type BlackboardEntry = z.infer<typeof blackboardEntrySchema>;

/** Design §7.2: a human-declared business invariant and its (optional) frozen, LLM-composed check. */
export const businessInvariantSchema = z.object({
  id: z.string().trim().min(1),
  orgId: z.string().trim().min(1),
  targetId: z.string().trim().min(1),
  /** Plain business language from the security engineer — no fixed technical structure. */
  statement: z.string().trim().min(1).max(1000),
  declaredBy: z.string().trim().min(1),
  /** Null until invariant-operationalizer composes and freezes a check for it. */
  frozenCheck: z
    .object({
      scenario: variantScenarioSchema,
      spec: impactCheckSpecSchema,
      scriptSha256: z.string().regex(/^[a-f0-9]{64}$/),
      composedByAgent: z.string().trim().min(1).max(120),
      frozenAt: isoDatetime(),
    })
    .nullable()
    .default(null),
  /** §7.2 step 4: the engineer must review the frozen check in plain language before real use. */
  reviewedBy: z.string().trim().min(1).nullable().default(null),
  reviewedAt: isoDatetime().nullable().default(null),
  createdAt: isoDatetime(),
  updatedAt: isoDatetime(),
});
export type BusinessInvariant = z.infer<typeof businessInvariantSchema>;
