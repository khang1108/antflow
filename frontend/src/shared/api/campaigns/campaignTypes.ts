import type { AgentTeamDto } from './agentTypes';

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
  /** The signal that started this campaign (e.g. 'CVE-2025-29927'); null for a plain audit. */
  originRef?: string | null;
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

/** One tool call of an agent run; excerpts are redacted, masked and truncated server-side. */
export interface CampaignToolCallDto {
  id: string;
  runId: string;
  /** 1-based model step that issued the call; `seq` orders calls inside one step. */
  step: number;
  seq: number;
  toolName: string;
  inputExcerpt: string;
  outputExcerpt: string;
  isError: boolean;
  recordedAt: string;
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
