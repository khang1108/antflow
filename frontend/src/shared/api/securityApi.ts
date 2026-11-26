import { useEffect, useRef } from 'react';
import { z } from 'zod';
import { apiConfig } from '@/shared/config/apiConfig';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import { getStoredBrowserToken, httpClient } from '@/shared/auth/authClient';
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

export type SseConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'open'
  | 'reconnecting'
  | 'closed';

// ---------------------------------------------------------------------------
// Domain DTOs (Contract Section 1)
// ---------------------------------------------------------------------------

export interface SecurityHealthDto {
  llm: {
    fast?: string;
    strong?: string;
  };
  docker: {
    available: boolean;
    image: string;
    message?: string;
  };
  github: {
    status: 'connected' | 'not_connected';
    repo?: string;
  };
}

export type TargetLanguage = 'node_ts' | 'python' | 'other';
export type TargetSource = 'fixture' | 'git_clone' | 'custom_manifest';
export type AuditScope = 'full_service' | 'diff_scoped';
export type AuditScheduleMode = 'off' | 'nightly_diff' | 'weekly_full';

export interface WatchdogTickDto {
  packagesQueried: number;
  advisoriesFetched: number;
  incidentsOpened: number;
  skippedKnown: number;
  truncated: boolean;
  completedAt?: string;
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

export interface TargetRuntimeConfigDto {
  language: TargetLanguage;
  startCommand: string;
  healthUrl?: string;
  testCommand: string;
  envFile?: string;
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
  repoRef: string;
  githubRepo?: string;
  baseBranch: string;
  defaultSkillPacks: string[];
  bugCount?: number;
  decoyCount?: number;
  source?: TargetSource;
  graphStats?: TargetGraphStatsDto;
}

export interface TargetCatalogEntryDto {
  targetId: string;
  displayName: string;
  repoRef: string;
  githubRepo?: string | null;
  baseBranch: string;
  language: TargetLanguage;
  defaultSkillPacks: string[];
  source: TargetSource;
  registered: boolean;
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

export type OnboardTargetInputDto =
  | {
      mode: 'catalog';
      targetId: string;
      githubRepo?: string;
      ownerPrincipalId?: string;
    }
  | {
      mode: 'git_clone';
      repoUrl: string;
      targetId?: string;
      displayName?: string;
      baseBranch?: string;
      githubRepo?: string;
      runtime?: Partial<TargetRuntimeConfigDto>;
      defaultSkillPacks?: string[];
    }
  | {
      mode: 'manifest_init';
      targetId: string;
      displayName: string;
      repoRef: string;
      baseBranch?: string;
      githubRepo?: string;
      runtime: TargetRuntimeConfigDto;
      defaultSkillPacks?: string[];
    };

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
  skillPacks: SkillPackDto[];
}

export interface RegisterTargetInputDto {
  targetId: string;
  displayName: string;
  repoRef: string;
  githubRepo?: string;
  baseBranch: string;
  runtime: TargetRuntimeConfigDto;
  defaultSkillPacks: string[];
}

export interface CodeGraphDto {
  targetId: string;
  auditScope?: AuditScope;
  stats: {
    files: number;
    symbols: number;
    entrypoints: number;
    sinks: number;
    attackPaths: number;
  };
  godNodes: Array<{ id: string; label: string; edges: number }>;
  attackPaths: Array<{
    entrypoint: string;
    sink: string;
    guards: string[];
    sharedStateWith: string[];
    filesInPath: string[];
  }>;
  diffBlastRadiusFiles?: string[];
}

export interface ThreatHypothesisDto {
  id: string;
  title: string;
  cweId: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  tt77ControlRef?: string;
  affectedFiles: string[];
  attackVector: string;
  whyStaticScannerMisses: string;
}

export interface ThreatModelDto {
  artifactVersion: '1.0';
  targetId: string;
  detectedStack: {
    language: TargetLanguage;
    framework: string;
    runtimeSupport: 'supported' | 'unsupported_runtime';
    hasPackageTests: boolean;
  };
  entrypoints: Array<{
    kind: 'http_route' | 'bridge_handler' | 'cli_job' | 'ai_tool';
    methodOrAction: string;
    location: string;
  }>;
  trustBoundaries: string[];
  hypotheses: ThreatHypothesisDto[];
}

export type VerificationVerdict =
  | 'CONFIRMED_EXPLOITABLE'
  | 'DISPROVED_FALSE_POSITIVE'
  | 'UNSUPPORTED_RUNTIME'
  | 'INCONCLUSIVE';

export interface VerificationDto {
  hypothesisId: string;
  verdict: VerificationVerdict;
  executionMode: 'full_boot' | 'none';
  pocLanguage: 'node' | 'python' | 'none';
  pocScript?: string;
  oracleRedTrace: string;
  stateDiffSummary: string;
  durationMs: number;
}

export interface PatchDto {
  findingId: string;
  hypothesisId: string;
  branchName: string;
  baseCommitSha: string;
  filesChanged: string[];
  unifiedDiff: string;
  diffSha256: string;
  regressionTestPath: string;
  rootCauseSummary: string;
}

export interface DualOracleDto {
  findingId: string;
  phase: 'phase1_deterministic' | 'phase2_anti_reward_hacking';
  passed: boolean;
  securityPocRedToGreen: boolean;
  regressionTestsPassed: boolean;
  existingTestsUnmodified: boolean;
  retriesUsed: number;
  evidenceSummary: string;
}

export interface AdvisoryReviewDto {
  workerId?: string;
  workerDisplayName: string;
  focusPolicyRef: string;
  verdict: 'PASS_ADVISORY' | 'WARN_NEEDS_ATTENTION' | 'BLOCK_RECOMMENDED';
  findings?: Array<{
    ruleRef: string;
    severity: 'INFO' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    rationale: string;
    recommendedAction: string;
  }>;
  summaryMarkdown: string;
}

export type PrDeliveryMode =
  | 'github_sandbox_draft_pr'
  | 'read_only_patch_export'
  | 'github_not_connected';

export interface FindingApprovalDto {
  id: string;
  findingId: string;
  findingTitle: string;
  branchName: string;
  sessionId: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired' | 'consumed';
  actionFingerprint: string;
  prMode: PrDeliveryMode;
  pocSummary?: string;
  unifiedDiff?: string;
  advisoryReviews?: AdvisoryReviewDto[];
  prUrl?: string;
  prNumber?: number;
  patchDownloadUrl?: string;
  rejectionReason?: string;
}

export interface CreateAuditInputDto {
  targetId: string;
  auditScope: AuditScope;
  baseRef?: string;
}

export type AuditRunStatus = 'running' | 'completed' | 'failed' | 'unsupported_runtime';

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

export interface ApprovalDecisionInputDto {
  decision: 'approve' | 'reject';
  reason?: string;
}

export interface ApprovalDecisionResponseDto {
  approvalId: string;
  findingId: string;
  status: FindingApprovalDto['status'];
  prMode: PrDeliveryMode;
  prUrl?: string;
  prNumber?: number;
  branchName?: string;
  patchDownloadUrl?: string;
}

export interface SecuritySessionDetailDto {
  session: {
    id: string;
    targetId?: string;
    auditScope?: AuditScope;
    status:
      | 'queued'
      | 'running'
      | 'awaiting_approval'
      | 'completed'
      | 'failed'
      | 'cancelled';
    queuePosition?: number;
    startedAt?: string;
    completedAt?: string;
  };
  assignment?: {
    id: string;
    title: string;
    status: string;
  };
  snapshot?: unknown;
  codeGraph?: CodeGraphDto | null;
  threatModel?: ThreatModelDto | null;
  verifications: VerificationDto[];
  patches: PatchDto[];
  dualOracles: DualOracleDto[];
  advisoryReviews: AdvisoryReviewDto[];
  approvals: FindingApprovalDto[];
  artifacts?: unknown[];
}

// ---------------------------------------------------------------------------
// Typed REST Client
// ---------------------------------------------------------------------------

export function createSecurityApi(client: HttpClient) {
  return {
    getHealth: () =>
      client.get<SecurityHealthDto>(API_ENDPOINTS.security.health),

    listTargets: () =>
      client.get<ListTargetsResponseDto>(API_ENDPOINTS.security.targets),

    listTargetCatalog: () =>
      client.get<{ catalog: TargetCatalogEntryDto[] }>('/security/targets/catalog'),

    onboardTarget: (input: OnboardTargetInputDto) =>
      client.post<OnboardTargetResponseDto>('/security/targets/onboard', input),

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

    registerTarget: (input: RegisterTargetInputDto) =>
      client.post<{ target: RegisteredTargetDto }>(
        API_ENDPOINTS.security.targets,
        input,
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

    pollWatchdog: () =>
      client.post<{ tick: WatchdogTickDto }>('/security/watchdog/poll', {}),

    getSessionDetail: (sessionId: string) =>
      client.get<SecuritySessionDetailDto>(
        API_ENDPOINTS.security.sessionDetail(sessionId),
      ),

    cancelSession: (sessionId: string) =>
      client.post<{ status: 'cancelled' }>(
        API_ENDPOINTS.security.cancelSession(sessionId),
      ),

    submitApprovalDecision: (
      approvalId: string,
      input: ApprovalDecisionInputDto,
    ) =>
      client.post<ApprovalDecisionResponseDto>(
        API_ENDPOINTS.security.approvalDecision(approvalId),
        input,
      ),

    getTt77Report: (
      sessionId: string,
      format: 'markdown' | 'json' | 'patch' = 'markdown',
      findingId?: string,
    ) =>
      client.get<string | Record<string, unknown>>(
        API_ENDPOINTS.security.tt77Report(sessionId, format, findingId),
        {
          headers: {
            Accept:
              format === 'json' ? 'application/json' : 'text/plain, text/markdown',
          },
        },
      ),
  };
}

export const securityApi = createSecurityApi(httpClient);

// ---------------------------------------------------------------------------
// SSE Subscription with Bearer Auth & Cursor-Based Auto-Reconnect
// ---------------------------------------------------------------------------

export interface SecuritySseSubscribeOptions {
  initialCursor?: number;
  baseUrl?: string;
  reconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  getToken?: () => string | null;
  fetchImpl?: typeof fetch;
  onEvent: (event: SecuritySseEventDto) => void;
  onStatusChange?: (status: SseConnectionStatus) => void;
}

function parseSseDataFrame(frame: string): string | null {
  const dataLines: string[] = [];
  for (const line of frame.split('\n')) {
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  return dataLines.length > 0 ? dataLines.join('\n') : null;
}

export function subscribeSecuritySessionEvents(
  sessionId: string,
  options: SecuritySseSubscribeOptions,
): () => void {
  let cursor = Math.max(0, options.initialCursor ?? 0);
  let closed = false;
  let activeController: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const baseUrl = (options.baseUrl ?? apiConfig.baseUrl).replace(/\/+$/, '');
  const baseDelay = options.reconnectDelayMs ?? 1_500;
  const maxDelay = options.maxReconnectDelayMs ?? 15_000;
  const getToken = options.getToken ?? getStoredBrowserToken;
  const fetchFn =
    options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  const scheduleReconnect = () => {
    if (closed) {
      return;
    }
    options.onStatusChange?.('reconnecting');
    const delay = Math.min(baseDelay * 2 ** attempt, maxDelay);
    attempt += 1;
    retryTimer = setTimeout(() => {
      void connect();
    }, delay);
  };

  const handleRawFrame = (frame: string) => {
    const rawData = parseSseDataFrame(frame);
    if (!rawData) {
      return;
    }
    try {
      const raw = JSON.parse(rawData) as unknown;
      const parsed = securitySseEventSchema.safeParse(raw);
      if (!parsed.success) {
        return;
      }
      cursor = Math.max(cursor, parsed.data.sequenceNumber);
      options.onEvent(parsed.data);
    } catch {
      // Ignore malformed heartbeat/comment frames
    }
  };

  const connect = async () => {
    if (closed) {
      return;
    }

    options.onStatusChange?.(attempt === 0 ? 'connecting' : 'reconnecting');
    const controller = new AbortController();
    activeController = controller;

    const url = `${baseUrl}${API_ENDPOINTS.security.sessionEvents(sessionId, cursor)}`;
    const headers: Record<string, string> = {
      Accept: 'text/event-stream',
    };
    const token = getToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers,
        credentials: 'include',
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        closed = true;
        activeController = null;
        options.onStatusChange?.('closed');
        return;
      }

      if (!response.ok || !response.body) {
        throw new Error(`SSE request failed with status ${response.status}`);
      }

      attempt = 0;
      options.onStatusChange?.('open');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!closed) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer = (buffer + decoder.decode(value, { stream: true })).replace(
          /\r\n/g,
          '\n',
        );

        let separatorIdx = buffer.indexOf('\n\n');
        while (separatorIdx !== -1) {
          const frame = buffer.slice(0, separatorIdx);
          buffer = buffer.slice(separatorIdx + 2);
          handleRawFrame(frame);
          separatorIdx = buffer.indexOf('\n\n');
        }
      }

      buffer = (buffer + decoder.decode()).replace(/\r\n/g, '\n');
      if (buffer.trim()) {
        handleRawFrame(buffer);
      }

      if (!closed) {
        scheduleReconnect();
      }
    } catch {
      if (closed || controller.signal.aborted) {
        return;
      }
      scheduleReconnect();
    } finally {
      if (activeController === controller) {
        activeController = null;
      }
    }
  };

  void connect();

  return () => {
    closed = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    activeController?.abort();
    activeController = null;
    options.onStatusChange?.('closed');
  };
}

export function useSecuritySessionEvents(
  sessionId: string | null | undefined,
  options: {
    initialCursor?: number;
    onEvent: (event: SecuritySseEventDto) => void;
    onStatusChange?: (status: SseConnectionStatus) => void;
  },
): void {
  const onEventRef = useRef(options.onEvent);
  const onStatusRef = useRef(options.onStatusChange);
  const initialCursorRef = useRef(options.initialCursor);

  useEffect(() => {
    onEventRef.current = options.onEvent;
    onStatusRef.current = options.onStatusChange;
    initialCursorRef.current = options.initialCursor;
  });

  useEffect(() => {
    if (!sessionId) {
      onStatusRef.current?.('idle');
      return;
    }

    return subscribeSecuritySessionEvents(sessionId, {
      initialCursor: initialCursorRef.current,
      onEvent: (event) => onEventRef.current(event),
      onStatusChange: (status) => onStatusRef.current?.(status),
    });
  }, [sessionId]);
}
