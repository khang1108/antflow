import { useEffect, useRef } from 'react';
import { z } from 'zod';
import { apiConfig } from '@/shared/config/apiConfig';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import { httpClient } from '@/shared/bridge/authClient';
import type { HttpClient } from './httpClient';
import type {
  CapabilityGrantInputDto,
  CreateWorkerApiPayload,
  WorkerAccentColorDto,
} from './workersApi';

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
    fast: string;
    strong: string;
    fallback: string;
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
export type AuditScope = 'full_service' | 'diff_scoped';

export interface TargetRuntimeConfigDto {
  language: TargetLanguage;
  startCommand: string;
  healthUrl?: string;
  testCommand: string;
  envFile?: string;
}

export interface RegisteredTargetDto {
  targetId: string;
  displayName: string;
  language: TargetLanguage;
  repoRef: string;
  githubSandboxRepo?: string;
  baseBranch: string;
  defaultSkillPacks: string[];
  bugCount?: number;
  decoyCount?: number;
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
  githubSandboxRepo?: string;
  baseBranch: string;
  runtime: TargetRuntimeConfigDto;
  defaultSkillPacks: string[];
}

export interface WorkerTemplateDto {
  id: string;
  displayName: string;
  roleTitle: string;
  accentColor: WorkerAccentColorDto;
  runtimeBindingRef: string;
  initialJd: CreateWorkerApiPayload['initialJd'];
  initialGrants: CapabilityGrantInputDto[];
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
  skillPacks: string[];
  useCanvasDag: boolean;
}

export interface CreateAuditResponseDto {
  sessionId: string;
  assignmentId: string;
  status: 'queued' | 'running';
  queuePosition?: number;
}

export interface SecurityCanvasPayloadDto {
  nodes: unknown[];
  edges: unknown[];
  version?: number;
  expectedVersion?: number;
}

export type ValidateCanvasResponseDto =
  | { valid: true; executionOrder: string[] }
  | { valid: false; error: string; invalidNodeIds: string[] };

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

    registerTarget: (input: RegisterTargetInputDto) =>
      client.post<{ target: RegisteredTargetDto }>(
        API_ENDPOINTS.security.targets,
        input,
      ),

    getWorkerTemplates: () =>
      client.get<{ templates: WorkerTemplateDto[] }>(
        API_ENDPOINTS.workers.templates,
      ),

    getCanvas: () =>
      client.get<
        Required<Pick<SecurityCanvasPayloadDto, 'nodes' | 'edges' | 'version'>>
      >(API_ENDPOINTS.security.canvas),

    saveCanvas: (payload: SecurityCanvasPayloadDto) =>
      client.put<
        Required<Pick<SecurityCanvasPayloadDto, 'nodes' | 'edges' | 'version'>>
      >(API_ENDPOINTS.security.canvas, payload),

    validateCanvas: (
      payload: Pick<SecurityCanvasPayloadDto, 'nodes' | 'edges'>,
    ) =>
      client.post<ValidateCanvasResponseDto>(
        API_ENDPOINTS.security.validateCanvas,
        payload,
      ),

    resetCanvas: () =>
      client.post<
        Required<Pick<SecurityCanvasPayloadDto, 'nodes' | 'edges' | 'version'>>
      >(API_ENDPOINTS.security.resetCanvas),

    createAudit: (input: CreateAuditInputDto) =>
      client.post<CreateAuditResponseDto>(API_ENDPOINTS.security.audits, input),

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
      ),
  };
}

export const securityApi = createSecurityApi(httpClient);

// ---------------------------------------------------------------------------
// SSE Subscription with Cursor-Based Auto-Reconnect
// ---------------------------------------------------------------------------

export interface SecuritySseSubscribeOptions {
  initialCursor?: number;
  baseUrl?: string;
  reconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  onEvent: (event: SecuritySseEventDto) => void;
  onStatusChange?: (status: SseConnectionStatus) => void;
}

export function subscribeSecuritySessionEvents(
  sessionId: string,
  options: SecuritySseSubscribeOptions,
): () => void {
  let cursor = Math.max(0, options.initialCursor ?? 0);
  let closed = false;
  let source: EventSource | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const baseUrl = (options.baseUrl ?? apiConfig.baseUrl).replace(/\/+$/, '');
  const baseDelay = options.reconnectDelayMs ?? 1_500;
  const maxDelay = options.maxReconnectDelayMs ?? 15_000;

  const connect = () => {
    if (closed) {
      return;
    }

    options.onStatusChange?.(attempt === 0 ? 'connecting' : 'reconnecting');
    const url = `${baseUrl}${API_ENDPOINTS.security.sessionEvents(sessionId, cursor)}`;
    source = new EventSource(url, { withCredentials: true });

    source.onopen = () => {
      attempt = 0;
      options.onStatusChange?.('open');
    };

    source.onmessage = (message) => {
      try {
        const raw = JSON.parse(message.data) as unknown;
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

    source.onerror = () => {
      source?.close();
      source = null;
      if (closed) {
        return;
      }
      options.onStatusChange?.('reconnecting');
      const delay = Math.min(baseDelay * 2 ** attempt, maxDelay);
      attempt += 1;
      retryTimer = setTimeout(connect, delay);
    };
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    source?.close();
    source = null;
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
  onEventRef.current = options.onEvent;
  onStatusRef.current = options.onStatusChange;
  initialCursorRef.current = options.initialCursor;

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
