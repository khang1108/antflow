import { httpClient } from '@/shared/auth/authClient';
import type { HttpClient } from './httpClient';

// Engineer-in-the-loop surface (Red Team Engine v2, Phase 8): finding feedback, business
// invariants, and the read-only campaign blackboard. Mirrors backend api/v1/security/campaigns.routes.ts.

export type FindingFeedbackVerdict = 'true_positive' | 'false_positive' | 'accepted_risk' | 'duplicate';

export interface FindingFeedbackDto {
  id: string;
  incidentId: string;
  verdict: FindingFeedbackVerdict;
  note: string | null;
  duplicateOfIncidentId: string | null;
  actorId: string;
  createdAt: string;
}

export interface RecordFindingFeedbackInputDto {
  verdict: FindingFeedbackVerdict;
  note?: string;
  duplicateOfIncidentId?: string;
}

export interface BusinessInvariantDto {
  id: string;
  targetId: string;
  statement: string;
  declaredBy: string;
  /** Scenario uses {{principal:x}} placeholders; real credentials never leave the backend. */
  frozenCheck: { composedByAgent: string; frozenAt: string; scriptSha256: string } | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Plain-language rendering of the frozen check: what the engineer approves. */
  frozenCheckSummary: string | null;
  operationalizing: boolean;
  lastOperationalizeError: string | null;
}

export interface CampaignPlaybookRunDto {
  playbookId: string;
  playbookVersion: number;
  status: 'pending' | 'running' | 'done';
  cellsGenerated: number;
  cellsRun: number;
  startedAt: string | null;
  completedAt: string | null;
}

export interface CampaignDto {
  id: string;
  targetId: string;
  kind: 'audit' | 'advisory' | 'runtime';
  status: string;
  accountableHumanId: string;
  playbookRuns: CampaignPlaybookRunDto[];
  budgetStepsUsed: number;
  budgetStepsMax: number;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export interface BlackboardEntryDto {
  id: string;
  authorAgent: string;
  kind: 'note' | 'hypothesis' | 'probe_result' | 'hint' | 'escalation';
  body: string;
  relatedPlaybookId: string | null;
  createdAt: string;
}

export interface FindingCandidateDto {
  id: string;
  playbookId: string;
  submittedByAgent: string;
  title: string;
  vulnClass: string;
  severity: string;
  status: string;
  rejectionReason: string | null;
  incidentId: string | null;
  submittedAt: string;
}

export interface CampaignDetailDto {
  campaign: CampaignDto;
  entries: BlackboardEntryDto[];
  candidates: FindingCandidateDto[];
}

export type SkillVersionStatus = 'proposed' | 'approved' | 'rejected' | 'superseded';

export interface SkillVersionDto {
  id: string;
  skillId: string;
  version: number;
  team: 'red' | 'blue';
  body: string;
  rationale: string;
  proposedByAgent: string;
  triggerKind: 'finding_confirmed' | 'held_out_bypass' | 'missed_bug';
  triggerRef: string;
  targetId: string;
  status: SkillVersionStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  regression: SkillRegressionDto | null;
}

export interface SkillRegressionMetricsDto {
  recall: number | null;
  precision: number | null;
  hits: string[];
  notes: string[];
}

/** Design §10.2: served version vs. proposal on every answer-key target; approval needs `passed`. */
export interface SkillRegressionDto {
  status: 'running' | 'passed' | 'failed' | 'error';
  report: {
    team: 'red' | 'blue';
    passed: boolean;
    reason: string;
    targets: Array<{ targetId: string; baseline: SkillRegressionMetricsDto; candidate: SkillRegressionMetricsDto; passed: boolean }>;
    inputTokens: number;
    outputTokens: number;
    estimatedUsd: number | null;
  } | null;
  error: string | null;
  completedAt: string | null;
}

export interface MissedBugReportDto {
  id: string;
  targetId: string;
  reportedBy: string;
  title: string;
  vulnClass: string;
  route: string | null;
  description: string;
  createdAt: string;
}

export interface ReportMissedBugInputDto {
  title: string;
  vulnClass: string;
  route?: string;
  description: string;
}

/** Design §6: where the advisory chain stopped for one target and advisory. */
export type VexStatusDto =
  | 'not_present'
  | 'present_not_reachable'
  | 'reachable_not_triggerable'
  | 'exploitable'
  | 'under_investigation';

export interface VexEvidenceStepDto {
  step: 1 | 2 | 3 | 4;
  question: 'installed' | 'called' | 'triggerable' | 'exploitable';
  detail: string;
  fixCommits?: Array<{ url: string; filesChanged: string[]; truncated: boolean }>;
  assessment?: { triggerable: boolean; condition: string; carrier: string; observableImpact: string; evidence: string[] } | null;
  reachablePaths?: Array<{ entrypoint: string; callSite: string }>;
}

export interface VexStatementDto {
  id: string;
  targetId: string;
  advisoryId: string;
  aliases: string[];
  package: string;
  status: VexStatusDto;
  evidence: VexEvidenceStepDto[];
  campaignId: string | null;
  incidentId: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

const enc = encodeURIComponent;

function vexQuery(filter: { targetId?: string; advisoryId?: string }): string {
  const params = new URLSearchParams();
  if (filter.targetId) params.set('targetId', filter.targetId);
  if (filter.advisoryId) params.set('advisoryId', filter.advisoryId);
  const q = params.toString();
  return q ? `?${q}` : '';
}

export function createCampaignsApi(client: HttpClient) {
  return {
    recordFeedback: (incidentId: string, input: RecordFindingFeedbackInputDto) =>
      client.post<FindingFeedbackDto>(`/security/incidents/${enc(incidentId)}/feedback`, input),
    listFeedback: (incidentId: string) =>
      client.get<{ feedback: FindingFeedbackDto[] }>(`/security/incidents/${enc(incidentId)}/feedback`),

    listInvariants: (targetId: string) =>
      client.get<{ invariants: BusinessInvariantDto[] }>(`/security/targets/${enc(targetId)}/invariants`),
    declareInvariant: (targetId: string, statement: string) =>
      client.post<BusinessInvariantDto>(`/security/targets/${enc(targetId)}/invariants`, { statement }),
    operationalizeInvariant: (invariantId: string) =>
      client.post<BusinessInvariantDto>(`/security/invariants/${enc(invariantId)}/operationalize`, {}),
    reviewInvariant: (invariantId: string) =>
      client.post<BusinessInvariantDto>(`/security/invariants/${enc(invariantId)}/review`, {}),
    deleteInvariant: (invariantId: string) =>
      client.delete<void>(`/security/invariants/${enc(invariantId)}`),

    listCampaigns: (targetId: string) =>
      client.get<{ campaigns: CampaignDto[] }>(`/security/targets/${enc(targetId)}/campaigns`),
    getCampaign: (campaignId: string) =>
      client.get<CampaignDetailDto>(`/security/campaigns/${enc(campaignId)}`),

    listSkillVersions: (status?: SkillVersionStatus) =>
      client.get<{ skillVersions: SkillVersionDto[] }>(`/security/skill-versions${status ? `?status=${status}` : ''}`),
    approveSkillVersion: (id: string) =>
      client.post<SkillVersionDto>(`/security/skill-versions/${enc(id)}/approve`, {}),
    rejectSkillVersion: (id: string) =>
      client.post<SkillVersionDto>(`/security/skill-versions/${enc(id)}/reject`, {}),
    startSkillRegression: (id: string) =>
      client.post<SkillVersionDto>(`/security/skill-versions/${enc(id)}/regression`, {}),

    listMissedBugs: (targetId: string) =>
      client.get<{ missedBugs: MissedBugReportDto[] }>(`/security/targets/${enc(targetId)}/missed-bugs`),
    reportMissedBug: (targetId: string, input: ReportMissedBugInputDto) =>
      client.post<MissedBugReportDto>(`/security/targets/${enc(targetId)}/missed-bugs`, input),

    listVex: (filter: { targetId?: string; advisoryId?: string } = {}) =>
      client.get<{ statements: VexStatementDto[] }>(`/security/vex${vexQuery(filter)}`),
    reviewVex: (id: string, note?: string) =>
      client.post<VexStatementDto>(`/security/vex/${enc(id)}/review`, note ? { note } : {}),
    exportOpenVex: (filter: { targetId?: string; advisoryId?: string } = {}) =>
      client.get<Record<string, unknown>>(`/security/vex/export${vexQuery(filter)}`),
  };
}

export const campaignsApi = createCampaignsApi(httpClient);
