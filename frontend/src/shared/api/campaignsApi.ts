import { httpClient } from '@/shared/auth/authClient';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import type { HttpClient } from './httpClient';
import type { LlmReasoningEffortDto, ModelSelectionDto } from './integrationsApi';

export const AGENT_TEAMS = ['red', 'blue', 'arbiter', 'intel'] as const;
export type AgentTeamDto = (typeof AGENT_TEAMS)[number];

export const AGENT_TEAM_LABELS: Record<AgentTeamDto, string> = {
  red: 'Red Team',
  blue: 'Blue Team',
  arbiter: 'Arbiter',
  intel: 'Threat Intel',
};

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

export type CampaignKindDto = 'audit' | 'advisory' | 'runtime';
export type CampaignStatusDto =
  | 'planning'
  | 'running'
  | 'awaiting_confirmation'
  | 'closed_confirmed'
  | 'closed_clean'
  | 'closed_inconclusive'
  | 'failed'
  | 'cancelled';
export type CampaignControlDto = 'run' | 'paused' | 'stop_requested';

export interface CampaignMemberDto {
  targetId: string;
  displayName: string;
  exposure: 'public' | 'internal';
  commitSha: string | null;
}

export interface CampaignDto {
  id: string;
  targetId: string;
  systemId: string | null;
  members: CampaignMemberDto[];
  kind: CampaignKindDto;
  status: CampaignStatusDto;
  accountableHumanId: string;
  playbookRuns: CampaignPlaybookRunDto[];
  budgetStepsUsed: number;
  budgetStepsMax: number;
  /** Design §10 row 4: live steering state, read by the runner before every agent step. */
  control: CampaignControlDto;
  stoppedAgents: string[];
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
}

export const ACTIVE_CAMPAIGN_STATUSES: readonly CampaignStatusDto[] = ['planning', 'running', 'awaiting_confirmation'];

export interface BlackboardEntryDto {
  id: string;
  authorAgent: string;
  kind: 'note' | 'hypothesis' | 'probe_result' | 'hint' | 'escalation' | 'human_hint';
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
  /** Design §14.6: the member the exploit entered; null = the campaign's entry member. */
  entryService: string | null;
  confidence: 'standard' | 'lower';
  submittedAt: string;
}

export interface CampaignAgentRunDto {
  id: string;
  /** The red-lead run that spawned this sub-agent; null for red-lead, orchestrator fallback and judge runs. */
  parentRunId: string | null;
  agent: string;
  team: AgentTeamDto;
  modelId: string;
  effort: string | null;
  playbookId: string | null;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number | null;
  stopReason: string | null;
  summary: string | null;
  startedAt: string;
  /** Null while the run is still open. */
  finishedAt: string | null;
}

export type JudgeVerdictDto = 'confirmed' | 'not_confirmed' | 'inconclusive' | 'fixed' | 'not_fixed';

export interface JudgeSessionDto {
  id: string;
  candidateId: string | null;
  purpose: 'candidate' | 'patch';
  systemId: string;
  verdict: JudgeVerdictDto | null;
  verdictDowngraded: boolean;
  reasoning: string | null;
  citedRequestIds: string[];
  modelId: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface JudgeRequestDto {
  id: string;
  seq: number;
  serviceId: string;
  purpose: string;
  /** Placeholder form ({{principal:x}}), redacted server-side. */
  request: unknown;
  response: unknown;
  recordedAt: string;
}

export interface CampaignPrincipalDto {
  name: string;
  description: string;
  service: string | null;
  ownedObjects: string[];
}

export interface CampaignDetailDto {
  campaign: CampaignDto;
  entries: BlackboardEntryDto[];
  candidates: FindingCandidateDto[];
  agentRuns: CampaignAgentRunDto[];
  principals: CampaignPrincipalDto[];
  hypotheses: Array<Record<string, string>>;
  judgeSessions: Record<string, Array<{ session: JudgeSessionDto; citedRequests: JudgeRequestDto[] }>>;
}

export interface CampaignListFilterDto {
  targetId?: string;
  systemId?: string;
  kind?: CampaignKindDto;
  status?: CampaignStatusDto;
  limit?: number;
}

export interface AgentEffectiveSettingDto {
  modelId: string | null;
  providerConfigId: string | null;
  effortCeiling: LlmReasoningEffortDto | null;
  enabled: boolean;
  disabledBy: 'team' | 'agent' | null;
}

export interface AgentSettingDto {
  scopeKind: 'team' | 'agent';
  scopeId: string;
  model: ModelSelectionDto | null;
  effort: LlmReasoningEffortDto | null;
  enabled: boolean;
  updatedBy: string;
  updatedAt: string;
}

export type UpdateAgentSettingInputDto =
  | {
      scopeKind: 'team';
      scopeId: AgentTeamDto;
      model: ModelSelectionDto | null;
      effort: LlmReasoningEffortDto | null;
      enabled: boolean;
    }
  | {
      scopeKind: 'agent';
      scopeId: string;
      model: ModelSelectionDto | null;
      effort: LlmReasoningEffortDto | null;
      enabled: boolean;
    };

export interface AgentCatalogEntryDto {
  name: string;
  team: AgentTeamDto;
  effort: LlmReasoningEffortDto;
  stage: string;
  tools: string[];
  skills: string[];
  playbooks: string[];
  maxSteps: number;
  output: string | null;
  systemPrompt: string;
  setting: AgentEffectiveSettingDto;
}

export type PlaybookVersionStatusDto = 'proposed' | 'active' | 'superseded' | 'rejected';

export interface PlaybookVersionDto {
  id: string;
  playbookId: string;
  version: number;
  markdown: string;
  rationale: string;
  proposedBy: string;
  status: PlaybookVersionStatusDto;
  /** No regression runner ships (the in-repo benchmark was removed); activation needs a second approver. */
  regression: 'not_available';
  createdAt: string;
  activatedAt: string | null;
}

export interface PlaybookCatalogEntryDto {
  id: string;
  shippedVersion: number;
  activeVersion: number;
  frontmatter: { id: string; version: number; basis: string[]; campaign_kinds: string[]; techniques: string[]; oracle_hint: string };
  body: string;
  /** The shipped file verbatim (frontmatter + body). */
  markdown: string;
  versions: PlaybookVersionDto[];
}

export type ActivationSubjectKindDto = 'playbook_version' | 'skill_version' | 'suppression_rule';
export type ActivationStatusDto = 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed';

export interface ActivationRequestDto {
  id: string;
  subjectKind: ActivationSubjectKindDto;
  subjectId: string;
  proposedBy: string;
  proposedByKind: 'human' | 'agent';
  status: ActivationStatusDto;
  decidedBy: string | null;
  decisionNote: string | null;
  expiresAt: string;
  decidedAt: string | null;
  consumedAt: string | null;
  createdAt: string;
}

export type SuppressionStatusDto = 'proposed' | 'active' | 'rejected' | 'revoked';

export interface SuppressionRuleDto {
  id: string;
  targetId: string;
  vulnClass: string;
  method: string | null;
  pathPattern: string | null;
  reason: string;
  sourceIncidentId: string | null;
  proposedBy: string;
  status: SuppressionStatusDto;
  createdAt: string;
  activatedAt: string | null;
}

export interface FallbackPrincipalDto {
  name: string;
  description: string;
  /** Header name -> env var name in the target's vaulted .env (never a secret value). */
  headersFromEnv: Record<string, string>;
  ownedObjects: string[];
}

export interface RulesOfEngagementDto {
  inScope: string[];
  outOfScope: string[];
  rateLimitPerMinute: number;
  intensity: 'low' | 'standard' | 'high';
  fallbackPrincipals: FallbackPrincipalDto[];
}

export interface AgentCostDto {
  team: AgentTeamDto;
  agent: string;
  modelId: string;
  runs: number;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number | null;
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
  triggerKind: string;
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
    deleteInvariant: (invariantId: string) =>
      client.delete<void>(`/security/invariants/${enc(invariantId)}`),

    listCampaigns: (targetId: string) =>
      client.get<{ campaigns: CampaignDto[] }>(`/security/targets/${enc(targetId)}/campaigns`),
    listAllCampaigns: (filter: CampaignListFilterDto = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filter)) if (value !== undefined) params.set(key, String(value));
      const q = params.toString();
      return client.get<{ campaigns: CampaignDto[] }>(`/security/campaigns${q ? `?${q}` : ''}`);
    },
    getCampaign: (campaignId: string) =>
      client.get<CampaignDetailDto>(`/security/campaigns/${enc(campaignId)}`),
    addHint: (campaignId: string, text: string) =>
      client.post<{ entryId: string }>(`/security/campaigns/${enc(campaignId)}/hints`, { text }),
    steerCampaign: (campaignId: string, action: 'pause' | 'resume' | 'stop') =>
      client.post<CampaignDto>(`/security/campaigns/${enc(campaignId)}/${action}`, {}),
    stopAgent: (campaignId: string, agent: string) =>
      client.post<CampaignDto>(`/security/campaigns/${enc(campaignId)}/agents/${enc(agent)}/stop`, {}),
    agentCosts: () => client.get<{ agentCosts: AgentCostDto[] }>('/security/agent-costs'),

    listAgents: () => client.get<{ agents: AgentCatalogEntryDto[] }>(API_ENDPOINTS.security.agents),
    listAgentSettings: () => client.get<{ settings: AgentSettingDto[] }>(API_ENDPOINTS.security.agentSettings),
    updateAgentSetting: (input: UpdateAgentSettingInputDto) =>
      client.put<AgentSettingDto>(API_ENDPOINTS.security.agentSettings, input),
    listPlaybooks: () => client.get<{ playbooks: PlaybookCatalogEntryDto[] }>('/security/playbooks'),
    proposePlaybookVersion: (playbookId: string, input: { markdown: string; rationale: string }) =>
      client.post<{ version: PlaybookVersionDto; activationRequest: ActivationRequestDto }>(`/security/playbooks/${enc(playbookId)}/versions`, input),

    listActivationRequests: (filter: { subjectKind?: ActivationSubjectKindDto; status?: ActivationStatusDto } = {}) => {
      const params = new URLSearchParams();
      if (filter.subjectKind) params.set('subjectKind', filter.subjectKind);
      if (filter.status) params.set('status', filter.status);
      const q = params.toString();
      return client.get<{ activationRequests: ActivationRequestDto[] }>(`/security/activation-requests${q ? `?${q}` : ''}`);
    },
    decideActivation: (id: string, decision: 'approved' | 'rejected', note?: string) =>
      client.post<ActivationRequestDto>(`/security/activation-requests/${enc(id)}/decide`, note ? { decision, note } : { decision }),

    listSuppressionRules: (filter: { targetId?: string; status?: SuppressionStatusDto } = {}) => {
      const params = new URLSearchParams();
      if (filter.targetId) params.set('targetId', filter.targetId);
      if (filter.status) params.set('status', filter.status);
      const q = params.toString();
      return client.get<{ suppressionRules: SuppressionRuleDto[] }>(`/security/suppression-rules${q ? `?${q}` : ''}`);
    },
    revokeSuppressionRule: (id: string) => client.post<SuppressionRuleDto>(`/security/suppression-rules/${enc(id)}/revoke`, {}),

    getRulesOfEngagement: (targetId: string) =>
      client.get<{ targetId: string; rules: RulesOfEngagementDto; updatedAt: string | null }>(`/security/targets/${enc(targetId)}/rules-of-engagement`),
    putRulesOfEngagement: (targetId: string, rules: RulesOfEngagementDto) =>
      client.put<{ targetId: string; rules: RulesOfEngagementDto; updatedAt: string | null }>(`/security/targets/${enc(targetId)}/rules-of-engagement`, rules),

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
