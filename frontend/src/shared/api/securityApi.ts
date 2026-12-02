import { z } from 'zod';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import { httpClient } from '@/shared/auth/authClient';
import type { HttpClient } from './httpClient';

// ---------------------------------------------------------------------------
// SSE Event Contract
// ---------------------------------------------------------------------------

export const securitySseEventTypeSchema = z.enum([
  'AUDIT_QUEUED',
  'AUDIT_STARTED',
  'DAG_COMPILED',
  'REPO_INGESTED',
  'CODE_GRAPH_BUILT',
  'NODE_STARTED',
  'NODE_COMPLETED',
  'NODE_SKIPPED',
  'WORKER_STATUS_CHANGED',
  'TOOL_CALL_EXECUTED',
  'THREAT_MODEL_READY',
  'FINDING_FEEDBACK_RECORDED',
  'HYPOTHESIS_VERIFIED',
  'PATCH_GENERATED',
  'DUAL_ORACLE_RESULT',
  'ADVISORY_REVIEW_READY',
  'APPROVAL_REQUIRED',
  'DRAFT_PR_CREATED',
  'AUDIT_COMPLETED',
  'AUDIT_FAILED',
  'ADVISORY_RECEIVED',
  'INCIDENT_OPENED',
  'EXPOSURE_ASSESSED',
  'REACHABILITY_ASSESSED',
  'EXPLOIT_CONFIRMED',
  'IMPACT_ORACLE_FROZEN',
  'CONTAINMENT_ACTIVATED',
  'CONTAINMENT_LIFTED',
  'CONTAINMENT_EXPIRED',
  'DETECTION_RULE_CREATED',
  'HUNT_COMPLETED',
  'REMEDIATION_PLAN_READY',
  'ENGAGEMENT_ROUND_STARTED',
  'ROUND_BYPASSED',
  'ROUND_HELD',
  'FINAL_VERIFICATION_RESULT',
  'DRAFT_PR_AUTO_OPENED',
  'PR_MERGED',
  'INCIDENT_ESCALATED',
  'INCIDENT_RESOLVED',
  'NOTIFICATION_SENT',
  'NOTIFICATION_SENT_FAILED',
  'RUNTIME_DETECTION',
  'DEPENDENCY_UPGRADE_ATTEMPTED',
  'TRUST_GATE_RESULT',
  'CHANGE_CLASSIFIED',
  'COST_RECORDED',
  'AGENT_THINKING_STARTED',
  'AGENT_THINKING_FINISHED',
  'AGENT_ATTEMPT_TRACE',
  'ROLLOUT_STARTED',
  'ROLLOUT_STEP_PASSED',
  'ROLLOUT_ROLLED_BACK',
  'ROLLOUT_PASSED',
]);

export type SecuritySseEventType = z.infer<typeof securitySseEventTypeSchema>;

export const securitySseEventSchema = z.object({
  id: z.string(),
  sessionId: z.string(),
  correlationId: z.string().optional(),
  sequenceNumber: z.number().int().nonnegative(),
  eventType: securitySseEventTypeSchema,
  workerId: z.string().nullable().optional(),
  origin: z.string().optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  occurredAt: z.string(),
});

export type SecuritySseEventDto = z.infer<typeof securitySseEventSchema>;

// ---------------------------------------------------------------------------
// Domain DTOs (Contract Section 1)
// ---------------------------------------------------------------------------

export type TargetLanguage = 'node_ts' | 'python' | 'other';
export type TargetEcosystem = 'node_ts' | 'python' | 'go' | 'java' | 'rust' | 'php' | 'other';
export type TargetSource = 'fixture' | 'git_clone';
export type AuditScope = 'full_service' | 'diff_scoped';
export type AuditScheduleMode = 'off' | 'nightly_diff' | 'weekly_full';

export interface WatchdogTickDto {
  packagesQueried: number;
  advisoriesFetched: number;
  incidentsOpened: number;
  skippedKnown: number;
  truncated: boolean;
  completedAt?: string;
  queuedCount?: number;
  filteredCount?: number;
}

export type WatchdogPollTrigger = 'scheduled' | 'manual' | 'onboard' | 'resync';

export interface WatchdogPollRunDto {
  id: string;
  trigger: WatchdogPollTrigger;
  targetIds: string[];
  packagesQueried: number;
  advisoriesFetched: number;
  actionableFound: number;
  incidentsOpened: number;
  queuedCount: number;
  filteredDevOrUncalled: number;
  skippedKnown: number;
  truncated: boolean;
  completedAt: string;
}

export interface WatchdogLockfileCoverageDto {
  path: string;
  ecosystem: string;
  readable: boolean;
  prodPackages: number;
  devPackages: number;
  error?: string;
}

export interface WatchdogTargetCoverageDto {
  targetId: string;
  displayName: string;
  language: string;
  lockfiles: WatchdogLockfileCoverageDto[];
  healthy: boolean;
}

export interface WatchdogCoverageTotalsDto {
  targetsCount: number;
  healthyTargetsCount: number;
  prodPackagesCount: number;
  devPackagesCount: number;
  queuedAssessmentsCount: number;
}

export interface WatchdogCoverageDto {
  targets: WatchdogTargetCoverageDto[];
  totals: WatchdogCoverageTotalsDto;
}

export interface WatchdogConfigDto {
  orgId: string;
  enabled: boolean;
  paused: boolean;
  osvEnabled: boolean;
  threatIntelEnabled: boolean;
  gitSyncEnabled: boolean;
  intervalMinutes: number;
  minSeverity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  maxCampaignsPerTick: number;
  lastTickAt: string | null;
  nextTickAt: string | null;
  updatedAt: string;
  updatedBy: string;
  inFlight?: boolean;
}

export interface UpdateWatchdogConfigInputDto {
  enabled?: boolean;
  paused?: boolean;
  osvEnabled?: boolean;
  threatIntelEnabled?: boolean;
  gitSyncEnabled?: boolean;
  intervalMinutes?: number;
  minSeverity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  maxCampaignsPerTick?: number;
}

export interface CuratedThreatPresetDto {
  presetKey: string;
  bulletinKey: string;
  title: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  cweId: string;
  sourceUrl: string;
  summary: string;
}

export interface ThreatHuntRunDto {
  id: string;
  orgId: string;
  bulletinId: string;
  targetId: string;
  headCommit: string;
  trigger: 'auto' | 'manual';
  prefilterMatched: boolean;
  prefilterReason: string;
  outcome: 'not_applicable' | 'immune' | 'incident_opened' | 'campaign_started' | 'already_open' | 'failed';
  incidentId: string | null;
  matchedFiles: string[];
  createdAt: string;
}

export interface ThreatBulletinDto {
  id: string;
  orgId: string;
  bulletinKey: string;
  sourceKind: 'cve_advisory' | 'security_research' | 'curated_feed' | 'manual_bulletin';
  title: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  cweId: string;
  sourceUrl: string | null;
  rawSummary: string;
  patternCard: {
    patternSummary: string;
    mechanism: string;
    graphSignals: string[];
    codeIndicators: string[];
    guardIndicators: string[];
    attackVector: string;
  };
  status: 'new' | 'distilled' | 'hunted' | 'dismissed';
  createdAt: string;
  updatedAt: string;
  huntRuns?: ThreatHuntRunDto[];
}

export interface SubmitThreatBulletinInputDto {
  presetKey?: string;
  bulletinKey?: string;
  title?: string;
  severity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  cweId?: string;
  sourceUrl?: string;
  summary?: string;
  targetIds?: string[];
}

export interface RuntimeStatusDto {
  watchdog: {
    enabled: boolean;
    intervalMs: number;
    inFlight: boolean;
    lastTick: WatchdogTickDto | null;
  };
  anomaly: {
    enabled: boolean;
    windowSeconds: number;
  };
  auditScheduler: {
    enabled: boolean;
    scheduledHour: number;
  };
  gateway: {
    port: number;
    listening?: boolean;
    servingTargetsCount?: number;
  };
  sandbox: {
    enabled: boolean;
  };
  notifications: {
    inApp: boolean;
    slackConfigured: boolean;
  };
}

export interface TargetAuditScheduleDto {
  targetId: string;
  auditSchedule: AuditScheduleMode;
  scheduledHour: number;
  lastScheduledRun: AuditRunDto | null;
}

export interface TargetGraphStatsDto {
  files: number;
  symbols: number;
  entrypoints: number;
  sinks: number;
  attackPaths: number;
  crossServiceLinksCount: number;
}

export interface RegisteredTargetDto {
  targetId: string;
  displayName: string;
  language: TargetLanguage;
  ecosystems?: TargetEcosystem[];
  repoRef: string;
  githubRepo?: string | null;
  baseBranch: string;
  defaultSkillPacks: string[];
  pipelineYaml?: string | null;
  envKeys?: string[];
  hasEnvVars?: boolean;
  gatewayUpstreamUrl?: string | null;
  bugCount?: number;
  decoyCount?: number;
  source?: TargetSource;
  graphStats?: TargetGraphStatsDto;
}

export interface TargetConfigDto {
  targetId: string;
  displayName: string;
  repoRef: string;
  baseBranch: string;
  githubRepo: string | null;
  pipelineYaml: string;
  envKeys: string[];
  hasEnvVars: boolean;
  gatewayUpstreamUrl: string | null;
}

export interface TargetOnboardingSummaryDto {
  targetId: string;
  departmentId: string;
  departmentName: string;
  workerCount: number;
  graphStats: {
    files: number;
    symbols: number;
    entrypoints: number;
    sinks: number;
    attackPaths: number;
  };
  crossServiceLinksCount: number;
  connectedServices: string[];
}

export interface OnboardTargetInputDto {
  repoUrl: string;
  targetId?: string;
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string;
  pipelineYaml?: string;
  envText?: string;
}

export interface UpdateTargetConfigInputDto {
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string | null;
  pipelineYaml: string;
  envText?: string;
  clearEnv?: boolean;
  /** Design §14.11: values layered on top of every member's .env when this repo runs inside its system. */
  systemEnvText?: string;
  clearSystemEnv?: boolean;
}

export interface PrepareTargetSandboxResponseDto {
  targetId: string;
  imageTag: string;
  cacheHit: boolean;
  built: boolean;
  durationMs: number;
  skippedReason?: string;
}

export interface OnboardTargetResponseDto {
  target: RegisteredTargetDto;
  onboarding: TargetOnboardingSummaryDto;
}

export interface ResyncTargetResponseDto {
  target: RegisteredTargetDto;
  onboarding?: TargetOnboardingSummaryDto;
}

export interface TargetDeboardCheckDto {
  targetId: string;
  removable: boolean;
  source: TargetSource;
  blockers: {
    activeRollouts: number;
    activeContainments: number;
    runningAudits: number;
    inFlightIncidents: number;
  };
  impact: {
    activePoliciesToRevoke: number;
    historicalIncidentsPreserved: number;
    willDeleteManagedWorkspace: boolean;
  };
}

export interface DeleteTargetResponseDto {
  deletedTargetId: string;
  policiesRevoked: number;
  workspaceRemoved: boolean;
}

export interface SkillPackDto {
  id: string;
  label: string;
  description: string;
}

export interface ListTargetsResponseDto {
  targets: RegisteredTargetDto[];
  fleetCrossServiceLinksCount?: number;
  skillPacks: SkillPackDto[];
}

export interface CreateAuditInputDto {
  targetId: string;
  auditScope: AuditScope;
  baseRef?: string;
}

export type AuditRunStatus = 'running' | 'completed' | 'inconclusive' | 'failed' | 'unsupported_runtime';

export interface CreateAuditResponseDto {
  auditRunId: string;
  status: AuditRunStatus;
}

/** One Recon hypothesis as stored on the audit run (and on each `source: audit` incident). */
export interface AuditHypothesisDto {
  id: string;
  origin: 'recon' | 'triage';
  title: string;
  cweId: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  attackVector: string;
  affectedFiles: string[];
  entrypoints: { kind: string; methodOrAction: string; location: string }[];
  tt77ControlRef?: string;
}

export interface AuditRunDto {
  id: string;
  targetId: string;
  auditScope: AuditScope;
  baseRef: string | null;
  headCommit: string | null;
  status: AuditRunStatus;
  hypotheses: AuditHypothesisDto[];
  incidentIds: string[];
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  modelId: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number | null;
}

// ---------------------------------------------------------------------------
// Typed REST Client
// ---------------------------------------------------------------------------

export function createSecurityApi(client: HttpClient) {
  return {
    listTargets: () =>
      client.get<ListTargetsResponseDto>(API_ENDPOINTS.security.targets),

    onboardTarget: (input: OnboardTargetInputDto) =>
      client.post<OnboardTargetResponseDto>('/security/targets/onboard', input),

    getTargetConfig: (targetId: string) =>
      client.get<TargetConfigDto>(
        `/security/targets/${encodeURIComponent(targetId)}/config`,
      ),

    updateTargetConfig: (targetId: string, input: UpdateTargetConfigInputDto) =>
      client.put<OnboardTargetResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}/config`,
        input,
      ),

    prepareTargetSandbox: (targetId: string) =>
      client.post<PrepareTargetSandboxResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}/prepare-sandbox`,
        {},
      ),

    resyncTarget: (targetId: string, input?: { pullRemote?: boolean }) =>
      client.post<ResyncTargetResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}/resync`,
        input ?? {},
      ),

    checkTargetDeboard: (targetId: string) =>
      client.get<TargetDeboardCheckDto>(
        `/security/targets/${encodeURIComponent(targetId)}/deboard-check`,
      ),

    deleteTarget: (targetId: string) =>
      client.delete<DeleteTargetResponseDto>(
        `/security/targets/${encodeURIComponent(targetId)}`,
      ),

    createAudit: (input: CreateAuditInputDto) =>
      client.post<CreateAuditResponseDto>(API_ENDPOINTS.security.audits, input),

    listAudits: (limit = 1) =>
      client.get<{ auditRuns: AuditRunDto[] }>(`${API_ENDPOINTS.security.audits}?limit=${limit}`),

    getAudit: (auditRunId: string) =>
      client.get<AuditRunDto>(API_ENDPOINTS.security.auditDetail(auditRunId)),

    getTargetAuditSchedule: (targetId: string) =>
      client.get<TargetAuditScheduleDto>(
        `/security/targets/${encodeURIComponent(targetId)}/audit-schedule`,
      ),

    updateTargetAuditSchedule: (targetId: string, auditSchedule: AuditScheduleMode) =>
      client.post<{ targetId: string; auditSchedule: AuditScheduleMode }>(
        `/security/targets/${encodeURIComponent(targetId)}/audit-schedule`,
        { auditSchedule },
      ),

    getRuntimeStatus: () =>
      client.get<RuntimeStatusDto>('/security/runtime-status'),

    pollWatchdog: (targetIds?: string[]) =>
      client.post<{ tick: WatchdogTickDto }>(
        '/security/watchdog/poll',
        targetIds && targetIds.length > 0 ? { targetIds } : {},
      ),

    getWatchdogHistory: (limit = 15) =>
      client.get<{ pollRuns: WatchdogPollRunDto[] }>(
        `/security/watchdog/history?limit=${limit}`,
      ),

    getWatchdogCoverage: () =>
      client.get<WatchdogCoverageDto>('/security/watchdog/coverage'),

    getWatchdogConfig: () =>
      client.get<{ config: WatchdogConfigDto }>('/security/watchdog/config'),

    updateWatchdogConfig: (patch: UpdateWatchdogConfigInputDto) =>
      client.put<{ config: WatchdogConfigDto }>('/security/watchdog/config', patch),

    runWatchdogNow: () =>
      client.post<{
        osvTick: WatchdogTickDto | null;
        bulletinsProcessed: number;
        incidentsOpened: number;
        /** Plan 6.10: a contextual bulletin match starts a focused campaign, never an incident directly. */
        campaignsStarted: number;
      }>('/security/watchdog/run-now', {}),

    listWatchdogBulletins: () =>
      client.get<{
        bulletins: ThreatBulletinDto[];
        curatedPresets: CuratedThreatPresetDto[];
      }>('/security/watchdog/bulletins'),

    submitWatchdogBulletin: (input: SubmitThreatBulletinInputDto) =>
      client.post<{
        bulletin: ThreatBulletinDto | null;
        huntRuns: ThreatHuntRunDto[];
      }>('/security/watchdog/bulletins', input),
  };
}

export const securityApi = createSecurityApi(httpClient);
