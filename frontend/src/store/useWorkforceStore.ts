import { create } from 'zustand';
import {
  transitionApprovalState,
  type DigitalWorker,
  type HumanPrincipal,
  type Organization,
} from '@domain/index';
import {
  approvalDecisionInputSchema,
  type AuthSession,
  type OAuthProviderId,
  type SignInInput,
  type SignUpInput,
} from '@contracts/index';
import { authClient } from '@/shared/auth/authClient';
import { workersApi } from '@/shared/api/workersApi';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import type {
  AdvisoryReviewDto,
  ApprovalDecisionResponseDto,
  CodeGraphDto,
  DualOracleDto,
  FindingApprovalDto,
  PatchDto,
  RegisteredTargetDto,
  SecurityHealthDto,
  SecuritySessionDetailDto,
  SecuritySseEventDto,
  SkillPackDto,
  SseConnectionStatus,
  ThreatModelDto,
  VerificationDto,
} from '@/shared/api/securityApi';
import {
  DEFAULT_ORGANIZATION,
  DEFAULT_PRINCIPAL,
  EMPTY_DATASET,
  type WorkspaceDataset,
} from './seed';

import type { SecurityGraphLens } from '@/shared/api/fleetGraphApi';

export type AppRoute =
  | 'office'
  | 'overview'
  | 'fleet-graph'
  | 'repositories'
  | 'incidents'
  | 'incident-command'
  | 'watchdog'
  | 'response-team'
  | 'profile'
  | 'approvals'
  | 'policies'
  | 'settings';

export interface KnowledgeGraphNavIntent {
  level: 'fleet' | 'service';
  targetId: string | null;
  lens?: SecurityGraphLens;
  incidentId?: string | null;
  cvePackage?: string;
  cveSymbol?: string;
}

const STORAGE_KEY = 'antflow-workspace-v1';

interface StoredWorkspace extends WorkspaceDataset {
  organization: Organization;
  principal: HumanPrincipal;
}

function loadInitialDataset(): StoredWorkspace {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        organization: structuredClone(DEFAULT_ORGANIZATION),
        principal: structuredClone(DEFAULT_PRINCIPAL),
        ...structuredClone(EMPTY_DATASET),
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredWorkspace>;
    return {
      organization: parsed.organization?.id
        ? parsed.organization
        : structuredClone(DEFAULT_ORGANIZATION),
      principal: parsed.principal?.id
        ? parsed.principal
        : structuredClone(DEFAULT_PRINCIPAL),
      workers: Array.isArray(parsed.workers) ? parsed.workers : [],
      jobDescriptions: Array.isArray(parsed.jobDescriptions) ? parsed.jobDescriptions : [],
      approvals: Array.isArray(parsed.approvals) ? parsed.approvals : [],
    };
  } catch {
    // Fall back to empty local workspace
  }
  return {
    organization: structuredClone(DEFAULT_ORGANIZATION),
    principal: structuredClone(DEFAULT_PRINCIPAL),
    ...structuredClone(EMPTY_DATASET),
  };
}

function persistDataset(workspace: StoredWorkspace): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // Ignore storage quota errors in preview
  }
}

interface WorkforceState extends StoredWorkspace {
  route: AppRoute;
  graphNavIntent: KnowledgeGraphNavIntent | null;
  selectedWorkerId: string;
  workerFilter: string;
  workerSearch: string;
  commandPaletteOpen: boolean;
  toastMessage: string | null;
  authSession: AuthSession | null;
  authInitialized: boolean;
  hasAccounts: boolean;

  initAuth: () => Promise<void>;
  signUp: (input: SignUpInput) => Promise<void>;
  signIn: (input: SignInInput) => Promise<void>;
  signInWithOAuth: (provider: OAuthProviderId) => Promise<void>;
  signOut: () => Promise<void>;

  setRoute: (route: AppRoute) => void;
  openKnowledgeGraph: (intent: KnowledgeGraphNavIntent) => void;
  clearGraphNavIntent: () => void;
  selectWorker: (workerId: string) => void;
  setWorkerFilter: (filter: string) => void;
  setWorkerSearch: (search: string) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  showToast: (message: string) => void;

  updateWorkspaceProfile: (input: {
    orgName: string;
    principalName: string;
  }) => void;

  /** Pulls the org's workers from the backend (source of truth) into the local roster. */
  syncBackendWorkers: () => Promise<void>;
  updateWorkerRuntimeBinding: (
    workerId: string,
    runtimeBindingRef: string | null,
  ) => void;
  decideApproval: (approvalId: string, decision: 'approved' | 'rejected') => void;
  clearWorkspaceData: () => void;

  // AntFlow Security Engine Slice (U01)
  security: SecuritySliceState;
  setSecurityHealth: (health: SecurityHealthDto | null) => void;
  setSecurityTargets: (
    targets: RegisteredTargetDto[],
    skillPacks: SkillPackDto[],
  ) => void;
  hydrateSecuritySession: (detail: SecuritySessionDetailDto) => void;
  applyApprovalDecisionResult: (
    res: ApprovalDecisionResponseDto,
    rejectionReason?: string,
  ) => void;
  setSecuritySseStatus: (status: SseConnectionStatus) => void;
  ingestSecurityEvent: (event: SecuritySseEventDto) => void;
  resetSecuritySessionState: () => void;
}

export type DagNodeExecutionStatus =
  | 'idle'
  | 'running'
  | 'completed'
  | 'skipped'
  | 'error';

export interface SecuritySliceState {
  health: SecurityHealthDto | null;
  targets: RegisteredTargetDto[];
  skillPacks: SkillPackDto[];
  activeSessionId: string | null;
  sessionStatus: SecuritySessionDetailDto['session']['status'] | null;
  queuePosition?: number;
  codeGraph: CodeGraphDto | null;
  threatModel: ThreatModelDto | null;
  verifications: VerificationDto[];
  patches: PatchDto[];
  dualOracles: DualOracleDto[];
  advisoryReviews: AdvisoryReviewDto[];
  findingApprovals: FindingApprovalDto[];
  events: SecuritySseEventDto[];
  lastEventCursor: number;
  dagNodeStatuses: Record<string, DagNodeExecutionStatus>;
  workerLiveStatuses: Record<string, string>;
  sseStatus: SseConnectionStatus;
}

const ACTIVE_SECURITY_SESSION_KEY = 'antflow-active-security-session-v1';

function readStoredActiveSecuritySessionId(): string | null {
  try {
    return typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(ACTIVE_SECURITY_SESSION_KEY)
      : null;
  } catch {
    return null;
  }
}

function persistActiveSecuritySessionId(sessionId: string | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (sessionId) {
      sessionStorage.setItem(ACTIVE_SECURITY_SESSION_KEY, sessionId);
    } else {
      sessionStorage.removeItem(ACTIVE_SECURITY_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors in non-browser/test environments
  }
}

const INITIAL_SECURITY_STATE: SecuritySliceState = {
  health: null,
  targets: [],
  skillPacks: [],
  activeSessionId: readStoredActiveSecuritySessionId(),
  sessionStatus: null,
  queuePosition: undefined,
  codeGraph: null,
  threatModel: null,
  verifications: [],
  patches: [],
  dualOracles: [],
  advisoryReviews: [],
  findingApprovals: [],
  events: [],
  lastEventCursor: 0,
  dagNodeStatuses: {},
  workerLiveStatuses: {},
  sseStatus: 'idle',
};

const initial = loadInitialDataset();
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useWorkforceStore = create<WorkforceState>((set, get) => ({
  ...initial,
  route: 'office',
  graphNavIntent: null,
  selectedWorkerId: initial.workers[1]?.id ?? initial.workers[0]?.id ?? '',
  workerFilter: 'all',
  workerSearch: '',
  commandPaletteOpen: false,
  toastMessage: null,
  authSession: null,
  authInitialized: false,
  hasAccounts: false,

  initAuth: async () => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const ticket = params.get('oauth_ticket');
        if (ticket) {
          params.delete('oauth_ticket');
          const nextSearch = params.toString();
          const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);

          const session = await authClient.completeWebOAuth(ticket);
          set({
            authSession: session,
            hasAccounts: true,
            authInitialized: true,
            organization: session.organization,
            principal: session.principal,
            route: 'office',
          });
          return;
        }
      }

      const state = await authClient.getSession();
      if (state.session) {
        set({
          authSession: state.session,
          hasAccounts: state.hasAccounts,
          authInitialized: true,
          organization: state.session.organization,
          principal: state.session.principal,
        });
      } else {
        set({
          authSession: null,
          hasAccounts: state.hasAccounts,
          authInitialized: true,
        });
      }
    } catch {
      set({
        authSession: null,
        authInitialized: true,
      });
    }
  },

  signUp: async (input) => {
    const session = await authClient.signUp(input);
    set({
      authSession: session,
      hasAccounts: true,
      authInitialized: true,
      organization: session.organization,
      principal: session.principal,
      route: 'office',
    });
    get().showToast(`Signed in as ${session.principal.displayName}`);
  },

  signIn: async (input) => {
    const session = await authClient.signIn(input);
    set({
      authSession: session,
      hasAccounts: true,
      authInitialized: true,
      organization: session.organization,
      principal: session.principal,
      route: 'office',
    });
    get().showToast(`Welcome back, ${session.principal.displayName}`);
  },

  signInWithOAuth: async (provider) => {
    // Redirects to the provider; the session is completed by initAuth via ?oauth_ticket.
    await authClient.signInWithOAuth(provider);
  },


  signOut: async () => {
    await authClient.signOut();
    set({
      authSession: null,
      authInitialized: true,
    });
    get().showToast('Signed out');
  },

  setRoute: (route) => set({ route }),
  openKnowledgeGraph: (intent) => set({ graphNavIntent: intent, route: 'fleet-graph' }),
  clearGraphNavIntent: () => set({ graphNavIntent: null }),
  selectWorker: (workerId) => set({ selectedWorkerId: workerId, route: 'profile' }),
  setWorkerFilter: (workerFilter) => set({ workerFilter }),
  setWorkerSearch: (workerSearch) => set({ workerSearch }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

  showToast: (message) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: message });
    toastTimer = setTimeout(() => set({ toastMessage: null }), 3600);
  },

  updateWorkspaceProfile: ({ orgName, principalName }) => {
    set((state) => {
      const trimmedOrg = orgName.trim() || state.organization.name;
      const trimmedName = principalName.trim() || state.principal.displayName;
      const words = trimmedName.split(/\s+/).filter(Boolean);
      const initials =
        words.length >= 2
          ? `${words[0]?.[0] ?? ''}${words[words.length - 1]?.[0] ?? ''}`.toUpperCase()
          : trimmedName.slice(0, 2).toUpperCase();

      const organization: Organization = {
        ...state.organization,
        name: trimmedOrg,
        slug: trimmedOrg.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'workspace',
      };
      const principal: HumanPrincipal = {
        ...state.principal,
        displayName: trimmedName,
        initials,
      };
      persistDataset({
        organization,
        principal,
        workers: state.workers,
        jobDescriptions: state.jobDescriptions,
        approvals: state.approvals,
      });
      return { organization, principal };
    });
    get().showToast('Workspace profile saved.');
  },

  syncBackendWorkers: async () => {
    const [{ workers: backendWorkers }, { principals }] = await Promise.all([
      workersApi.listWorkers(),
      workersApi.listPrincipals(),
    ]);
    const humanNames = new Map(principals.map((p) => [p.id, p.displayName]));
    set((state) => {
      const localById = new Map(state.workers.map((w) => [w.id, w]));
      const backendIds = new Set(backendWorkers.map((bw) => bw.id));
      // The backend is the source of truth for every worker it knows (incl. the core security
      // workers it provisions); local display-only fields (avatar, metrics) are kept.
      // Retired workers are history: a re-seeded core role replaces them, so they are not shown.
      const synced = backendWorkers
        .filter((bw) => bw.lifecycleState !== 'retired')
        .map((bw): DigitalWorker => {
        const local = localById.get(bw.id);
        return {
          id: bw.id,
          orgId: bw.orgId,
          name: bw.displayName,
          role: bw.roleTitle,
          department: bw.department || 'General',
          accountableHumanId: bw.accountableHumanId,
          accountableHumanName:
            humanNames.get(bw.accountableHumanId) ?? local?.accountableHumanName ?? 'Unassigned',
          lifecycle: bw.lifecycleState,
          activeJobDescriptionVersion: local?.activeJobDescriptionVersion ?? 1,
          runtimeBindingRef: bw.runtimeBindingRef ?? 'not_configured',
          accentColor: bw.accentColor,
          avatarUrl: local?.avatarUrl ?? avatarSrcForRole(bw.roleTitle),
          initials: bw.displayName.slice(0, 2).toUpperCase(),
          summary: bw.summary || local?.summary || bw.roleTitle,
          demoMetrics: local?.demoMetrics ?? { successRate: 0 },
          createdAt: bw.createdAt,
          updatedAt: bw.updatedAt,
        };
      });
      // Keep local-only workers of the current org; drop ones left over from another org.
      const localOnly = state.workers.filter(
        (w) => !backendIds.has(w.id) && w.orgId === state.organization.id,
      );
      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers: [...synced, ...localOnly],
        jobDescriptions: state.jobDescriptions,
        approvals: state.approvals,
      };
      persistDataset(next);
      return next;
    });
  },

  updateWorkerRuntimeBinding: (workerId, runtimeBindingRef) => {
    set((state) => {
      const now = new Date().toISOString();
      const workers = state.workers.map((w) =>
        w.id === workerId
          ? {
              ...w,
              runtimeBindingRef: runtimeBindingRef ?? 'not_configured',
              updatedAt: now,
            }
          : w,
      );
      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers,
        jobDescriptions: state.jobDescriptions,
        approvals: state.approvals,
      };
      persistDataset(next);
      return next;
    });
  },

  decideApproval: (approvalId, decision) => {
    const parsed = approvalDecisionInputSchema.parse({ approvalId, decision });
    const now = new Date().toISOString();

    set((state) => {
      const approvals = state.approvals.map((a) => {
        if (a.id !== parsed.approvalId) return a;
        const nextState = transitionApprovalState(a.state, parsed.decision);
        return {
          ...a,
          state: nextState,
          decidedByHumanId: state.principal.id,
          decidedAt: now,
        };
      });

      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers: state.workers,
        jobDescriptions: state.jobDescriptions,
        approvals,
      };
      persistDataset(next);
      return next;
    });

    get().showToast(`Approval request marked ${parsed.decision}.`);
  },

  clearWorkspaceData: () => {
    const empty: StoredWorkspace = {
      organization: get().organization,
      principal: get().principal,
      ...structuredClone(EMPTY_DATASET),
    };
    persistDataset(empty);
    set({
      ...empty,
      selectedWorkerId: '',
    });
    get().showToast(`Cleared local workspace data for ${empty.organization.name}.`);
  },

  security: structuredClone(INITIAL_SECURITY_STATE),

  setSecurityHealth: (health) =>
    set((state) => ({
      security: { ...state.security, health },
    })),

  setSecurityTargets: (targets, skillPacks) =>
    set((state) => ({
      security: { ...state.security, targets, skillPacks },
    })),

  hydrateSecuritySession: (detail) => {
    persistActiveSecuritySessionId(detail.session.id);
    set((state) => ({
      security: {
        ...state.security,
        activeSessionId: detail.session.id,
        sessionStatus: detail.session.status,
        queuePosition: detail.session.queuePosition,
        codeGraph: detail.codeGraph ?? null,
        threatModel: detail.threatModel ?? null,
        verifications: detail.verifications ?? [],
        patches: detail.patches ?? [],
        dualOracles: detail.dualOracles ?? [],
        advisoryReviews: detail.advisoryReviews ?? [],
        findingApprovals: detail.approvals ?? [],
      },
    }));
  },

  applyApprovalDecisionResult: (res, rejectionReason) =>
    set((state) => ({
      security: {
        ...state.security,
        findingApprovals: state.security.findingApprovals.map((apr) =>
          apr.id === res.approvalId
            ? {
                ...apr,
                status: res.status,
                prMode: res.prMode,
                prUrl: res.prUrl ?? apr.prUrl,
                prNumber: res.prNumber ?? apr.prNumber,
                branchName: res.branchName ?? apr.branchName,
                patchDownloadUrl: res.patchDownloadUrl ?? apr.patchDownloadUrl,
                rejectionReason: rejectionReason ?? apr.rejectionReason,
              }
            : apr,
        ),
      },
    })),

  setSecuritySseStatus: (sseStatus) =>
    set((state) => ({
      security: { ...state.security, sseStatus },
    })),

  ingestSecurityEvent: (event) =>
    set((state) => {
      const prev = state.security;
      const isNewSession =
        prev.activeSessionId !== null && prev.activeSessionId !== event.sessionId;

      // Deduplicate by sequenceNumber for idempotent cursor replay
      if (
        !isNewSession &&
        prev.activeSessionId === event.sessionId &&
        event.sequenceNumber <= prev.lastEventCursor &&
        prev.events.some((e) => e.sequenceNumber === event.sequenceNumber)
      ) {
        return state;
      }

      persistActiveSecuritySessionId(event.sessionId);

      const base: SecuritySliceState = isNewSession
        ? {
            ...structuredClone(INITIAL_SECURITY_STATE),
            health: prev.health,
            targets: prev.targets,
            skillPacks: prev.skillPacks,
            sseStatus: prev.sseStatus,
          }
        : prev;

      const next: SecuritySliceState = {
        ...base,
        activeSessionId: event.sessionId,
        lastEventCursor: Math.max(base.lastEventCursor, event.sequenceNumber),
        events: [...base.events, event],
        dagNodeStatuses: { ...base.dagNodeStatuses },
        workerLiveStatuses: { ...base.workerLiveStatuses },
      };

      const payload = event.payload;

      switch (event.eventType) {
        case 'AUDIT_QUEUED':
          next.sessionStatus = 'queued';
          if (typeof payload.queuePosition === 'number') {
            next.queuePosition = payload.queuePosition;
          }
          break;
        case 'AUDIT_STARTED':
          next.sessionStatus = 'running';
          next.queuePosition = undefined;
          break;
        case 'CODE_GRAPH_BUILT':
          if (payload.codeGraph && typeof payload.codeGraph === 'object') {
            next.codeGraph = payload.codeGraph as CodeGraphDto;
          }
          break;
        case 'NODE_STARTED':
          if (typeof payload.nodeId === 'string') {
            next.dagNodeStatuses[payload.nodeId] = 'running';
          }
          break;
        case 'NODE_COMPLETED':
          if (typeof payload.nodeId === 'string') {
            next.dagNodeStatuses[payload.nodeId] = 'completed';
          }
          break;
        case 'NODE_SKIPPED':
          if (typeof payload.nodeId === 'string') {
            next.dagNodeStatuses[payload.nodeId] = 'skipped';
          }
          break;
        case 'WORKER_STATUS_CHANGED':
          if (event.workerId && typeof payload.status === 'string') {
            next.workerLiveStatuses[event.workerId] = payload.status;
          }
          break;
        case 'THREAT_MODEL_READY':
          if (payload.threatModel && typeof payload.threatModel === 'object') {
            next.threatModel = payload.threatModel as ThreatModelDto;
          }
          break;
        case 'HYPOTHESIS_VERIFIED':
          if (payload.verification && typeof payload.verification === 'object') {
            const v = payload.verification as VerificationDto;
            next.verifications = [
              ...next.verifications.filter((item) => item.hypothesisId !== v.hypothesisId),
              v,
            ];
          }
          break;
        case 'PATCH_GENERATED':
          if (payload.patch && typeof payload.patch === 'object') {
            const p = payload.patch as PatchDto;
            next.patches = [
              ...next.patches.filter((item) => item.findingId !== p.findingId),
              p,
            ];
          }
          break;
        case 'DUAL_ORACLE_RESULT':
          if (payload.dualOracle && typeof payload.dualOracle === 'object') {
            const o = payload.dualOracle as DualOracleDto;
            next.dualOracles = [
              ...next.dualOracles.filter((item) => item.findingId !== o.findingId),
              o,
            ];
          }
          break;
        case 'ADVISORY_REVIEW_READY':
          if (payload.advisoryReview && typeof payload.advisoryReview === 'object') {
            next.advisoryReviews = [
              ...next.advisoryReviews,
              payload.advisoryReview as AdvisoryReviewDto,
            ];
          }
          break;
        case 'APPROVAL_REQUIRED':
          next.sessionStatus = 'awaiting_approval';
          if (payload.approval && typeof payload.approval === 'object') {
            const apr = payload.approval as FindingApprovalDto;
            next.findingApprovals = [
              ...next.findingApprovals.filter((item) => item.id !== apr.id),
              apr,
            ];
          }
          break;
        case 'DRAFT_PR_CREATED':
          if (typeof payload.approvalId === 'string') {
            next.findingApprovals = next.findingApprovals.map((apr) =>
              apr.id === payload.approvalId
                ? {
                    ...apr,
                    status: 'consumed',
                    prUrl:
                      typeof payload.prUrl === 'string' ? payload.prUrl : apr.prUrl,
                    prNumber:
                      typeof payload.prNumber === 'number'
                        ? payload.prNumber
                        : apr.prNumber,
                  }
                : apr,
            );
          }
          break;
        case 'AUDIT_COMPLETED':
          next.sessionStatus = 'completed';
          break;
        case 'AUDIT_FAILED':
          next.sessionStatus = 'failed';
          break;
        default:
          break;
      }

      return { security: next };
    }),

  resetSecuritySessionState: () => {
    persistActiveSecuritySessionId(null);
    set((state) => ({
      security: {
        ...structuredClone(INITIAL_SECURITY_STATE),
        activeSessionId: null,
        health: state.security.health,
        targets: state.security.targets,
        skillPacks: state.security.skillPacks,
      },
    }));
  },
}));
