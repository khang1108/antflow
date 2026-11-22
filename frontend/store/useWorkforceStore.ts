import { create } from 'zustand';
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  type Connection,
  type EdgeChange,
  type NodeChange,
} from '@xyflow/react';
import {
  transitionApprovalState,
  type Assignment,
  type DigitalWorker,
  type HumanPrincipal,
  type JobDescriptionVersion,
  type Organization,
  type WorkSession,
} from '@domain/index';
import {
  approvalDecisionInputSchema,
  createAssignmentInputSchema,
  createSessionInputSchema,
  createWorkerInputSchema,
  sendSessionMessageInputSchema,
  type AuthSession,
  type OAuthProviderId,
  type CreateAssignmentInput,
  type CreateSessionInput,
  type CreateWorkerInput,
  type SignInInput,
  type SignUpInput,
} from '@contracts/index';
import { authClient } from '@/shared/bridge/authClient';
import { workersApi, type CreateWorkerApiResponse } from '@/shared/api/workersApi';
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
import { createId } from '@/shared/lib/format';
import { EMPTY_CANVAS_EDGES, EMPTY_CANVAS_NODES } from '../features/canvas/graphSeed';
import type {
  WorkforceEdge,
  WorkforceNode,
  WorkforceNodeData,
} from '../features/canvas/types';
import {
  DEFAULT_ORGANIZATION,
  DEFAULT_PRINCIPAL,
  EMPTY_DATASET,
  type WorkspaceDataset,
} from './seed';

export type AppRoute =
  | 'canvas'
  | 'overview'
  | 'incidents'
  | 'incident-command'
  | 'watchdog'
  | 'workforce'
  | 'profile'
  | 'assignments'
  | 'sessions'
  | 'approvals'
  | 'policies'
  | 'deliverables'
  | 'settings';

const STORAGE_KEY = 'antflow-workspace-v1';
const CANVAS_STORAGE_KEY = 'antflow-canvas-v1';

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
      assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      approvals: Array.isArray(parsed.approvals) ? parsed.approvals : [],
      pullRequests: Array.isArray(parsed.pullRequests) ? parsed.pullRequests : [],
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

function loadInitialCanvas(): { nodes: WorkforceNode[]; edges: WorkforceEdge[] } {
  try {
    const raw = localStorage.getItem(CANVAS_STORAGE_KEY);
    if (!raw) {
      return {
        nodes: structuredClone(EMPTY_CANVAS_NODES),
        edges: structuredClone(EMPTY_CANVAS_EDGES),
      };
    }
    const parsed = JSON.parse(raw) as {
      nodes?: WorkforceNode[];
      edges?: WorkforceEdge[];
    };
    if (Array.isArray(parsed.nodes) && Array.isArray(parsed.edges)) {
      return { nodes: parsed.nodes, edges: parsed.edges };
    }
  } catch {
    // Fall back to empty canvas
  }
  return {
    nodes: structuredClone(EMPTY_CANVAS_NODES),
    edges: structuredClone(EMPTY_CANVAS_EDGES),
  };
}

function persistCanvas(nodes: WorkforceNode[], edges: WorkforceEdge[]): void {
  try {
    localStorage.setItem(CANVAS_STORAGE_KEY, JSON.stringify({ nodes, edges }));
  } catch {
    // Ignore storage quota errors in preview
  }
}

interface WorkforceState extends StoredWorkspace {
  route: AppRoute;
  selectedWorkerId: string;
  selectedSessionId: string;
  workerFilter: string;
  workerSearch: string;
  commandPaletteOpen: boolean;
  toastMessage: string | null;
  canvasNodes: WorkforceNode[];
  canvasEdges: WorkforceEdge[];
  authSession: AuthSession | null;
  authInitialized: boolean;
  hasAccounts: boolean;

  initAuth: () => Promise<void>;
  signUp: (input: SignUpInput) => Promise<void>;
  signIn: (input: SignInInput) => Promise<void>;
  signInWithOAuth: (provider: OAuthProviderId) => Promise<void>;
  signOut: () => Promise<void>;

  setRoute: (route: AppRoute) => void;
  selectWorker: (workerId: string) => void;
  selectSession: (sessionId: string) => void;
  setWorkerFilter: (filter: string) => void;
  setWorkerSearch: (search: string) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  showToast: (message: string) => void;

  updateWorkspaceProfile: (input: {
    orgName: string;
    principalName: string;
  }) => void;

  onNodesChange: (changes: NodeChange<WorkforceNode>[]) => void;
  onEdgesChange: (changes: EdgeChange<WorkforceEdge>[]) => void;
  onConnect: (connection: Connection) => void;
  addCanvasNode: (node: WorkforceNode) => void;
  updateCanvasNodeData: (nodeId: string, patch: Partial<WorkforceNodeData>) => void;
  deleteCanvasNode: (nodeId: string) => void;
  setCanvasGraph: (nodes: WorkforceNode[], edges: WorkforceEdge[]) => void;
  resetCanvasGraph: () => void;

  createWorker: (input: CreateWorkerInput) => DigitalWorker;
  registerBackendWorker: (
    result: CreateWorkerApiResponse,
    accountableHumanName: string,
    avatarUrl?: string,
  ) => DigitalWorker;
  /** Pulls the org's workers from the backend (source of truth) into the local roster. */
  syncBackendWorkers: () => Promise<void>;
  updateWorkerRuntimeBinding: (
    workerId: string,
    runtimeBindingRef: string | null,
  ) => void;
  removeWorker: (workerId: string) => void;
  teams: WorkforceTeam[];
  createTeam: (input: {
    name: string;
    mission: string;
    purpose: string;
    bu?: string;
    fsu?: string;
    workerIds: string[];
  }) => WorkforceTeam;
  createAssignment: (
    input: CreateAssignmentInput,
    options?: { navigate?: boolean },
  ) => Assignment;
  createSession: (input: CreateSessionInput) => WorkSession;
  sendSessionMessage: (sessionId: string, body: string) => void;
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

const TEAMS_STORAGE_KEY = 'antflow-teams-v1';

export interface WorkforceTeam {
  id: string;
  orgId: string;
  name: string;
  mission: string;
  purpose: string;
  bu: string;
  fsu: string;
  workerIds: string[];
  createdAt: string;
}

function loadInitialTeams(): WorkforceTeam[] {
  try {
    const raw = localStorage.getItem(TEAMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as WorkforceTeam[]) : [];
  } catch {
    return [];
  }
}

function persistTeams(teams: WorkforceTeam[]): void {
  try {
    localStorage.setItem(TEAMS_STORAGE_KEY, JSON.stringify(teams));
  } catch {
    // Ignore storage quota errors
  }
}

const initial = loadInitialDataset();
const initialCanvas = loadInitialCanvas();
const initialTeams = loadInitialTeams();
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useWorkforceStore = create<WorkforceState>((set, get) => ({
  ...initial,
  teams: initialTeams,
  route: 'canvas',
  selectedWorkerId: initial.workers[1]?.id ?? initial.workers[0]?.id ?? '',
  selectedSessionId: initial.sessions[0]?.id ?? '',
  workerFilter: 'all',
  workerSearch: '',
  commandPaletteOpen: false,
  toastMessage: null,
  canvasNodes: initialCanvas.nodes,
  canvasEdges: initialCanvas.edges,
  authSession: null,
  authInitialized: false,
  hasAccounts: false,

  initAuth: async () => {
    try {
      if (typeof window !== 'undefined' && !window.desktopBridge?.auth) {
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
            route: 'canvas',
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
      route: 'canvas',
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
      route: 'canvas',
    });
    get().showToast(`Welcome back, ${session.principal.displayName}`);
  },

  signInWithOAuth: async (provider) => {
    const session = await authClient.signInWithOAuth(provider);
    if (session) {
      set({
        authSession: session,
        hasAccounts: true,
        authInitialized: true,
        organization: session.organization,
        principal: session.principal,
        route: 'canvas',
      });
      get().showToast(`Signed in as ${session.principal.displayName}`);
    }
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
  selectWorker: (workerId) => set({ selectedWorkerId: workerId, route: 'profile' }),
  selectSession: (sessionId) => set({ selectedSessionId: sessionId, route: 'sessions' }),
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
        assignments: state.assignments,
        sessions: state.sessions,
        approvals: state.approvals,
        pullRequests: state.pullRequests,
      });
      return { organization, principal };
    });
    get().showToast('Workspace profile saved.');
  },

  onNodesChange: (changes) =>
    set((state) => {
      const canvasNodes = applyNodeChanges(changes, state.canvasNodes);
      persistCanvas(canvasNodes, state.canvasEdges);
      return { canvasNodes };
    }),

  onEdgesChange: (changes) =>
    set((state) => {
      const canvasEdges = applyEdgeChanges(changes, state.canvasEdges);
      persistCanvas(state.canvasNodes, canvasEdges);
      return { canvasEdges };
    }),

  onConnect: (connection) =>
    set((state) => {
      const targetNode = state.canvasNodes.find((n) => n.id === connection.target);
      const label = targetNode?.data.title ?? 'Delegate';
      const canvasEdges = addEdge(
        {
          ...connection,
          type: 'smoothstep',
          label,
          labelStyle: { fill: '#e4e4e7', fontSize: 10, fontWeight: 500 },
          labelBgStyle: { fill: '#18181b', fillOpacity: 0.92 },
          labelBgPadding: [6, 3],
          labelBgBorderRadius: 6,
          style: { stroke: '#52525b', strokeWidth: 1.5, strokeDasharray: '5 4' },
        },
        state.canvasEdges
      );
      persistCanvas(state.canvasNodes, canvasEdges);
      return { canvasEdges };
    }),

  addCanvasNode: (node) =>
    set((state) => {
      const canvasNodes = [...state.canvasNodes, node];
      persistCanvas(canvasNodes, state.canvasEdges);
      return { canvasNodes };
    }),

  updateCanvasNodeData: (nodeId, patch) =>
    set((state) => {
      const canvasNodes = state.canvasNodes.map((n) =>
        n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n
      );
      persistCanvas(canvasNodes, state.canvasEdges);
      return { canvasNodes };
    }),

  deleteCanvasNode: (nodeId) =>
    set((state) => {
      const canvasNodes = state.canvasNodes.filter((n) => n.id !== nodeId);
      const canvasEdges = state.canvasEdges.filter(
        (e) => e.source !== nodeId && e.target !== nodeId
      );
      persistCanvas(canvasNodes, canvasEdges);
      return { canvasNodes, canvasEdges };
    }),

  setCanvasGraph: (nodes, edges) => {
    persistCanvas(nodes, edges);
    set({ canvasNodes: nodes, canvasEdges: edges });
  },

  resetCanvasGraph: () => {
    const canvasNodes = structuredClone(EMPTY_CANVAS_NODES);
    const canvasEdges = structuredClone(EMPTY_CANVAS_EDGES);
    persistCanvas(canvasNodes, canvasEdges);
    set({ canvasNodes, canvasEdges });
  },

  createWorker: (rawInput) => {
    const input = createWorkerInputSchema.parse(rawInput);
    const now = new Date().toISOString();
    const workerId = createId('dw');

    const worker: DigitalWorker = {
      id: workerId,
      orgId: input.orgId,
      name: input.name,
      role: input.role,
      department: input.department,
      accountableHumanId: createId('human'),
      accountableHumanName: input.accountableHumanName,
      lifecycle: 'draft',
      activeJobDescriptionVersion: 1,
      runtimeBindingRef: 'not_configured',
      accentColor: 'purple',
      initials: input.name.slice(0, 2).toUpperCase(),
      summary: input.purpose,
      demoMetrics: { successRate: 0, assignmentCount: 0 },
      createdAt: now,
      updatedAt: now,
    };

    const jd: JobDescriptionVersion = {
      id: createId('jd'),
      orgId: input.orgId,
      workerId,
      version: 1,
      title: `${input.role} — JD v1`,
      mission: input.purpose,
      responsibilities: ['Define role responsibilities during qualification'],
      permittedOutcomes: ['Draft deliverables for human review'],
      capabilityRequirements: [],
      delegatedAuthoritySummary: 'No external actions granted; approvals required.',
      escalationRules: ['Escalate all external mutations to accountable human'],
      kpiTargets: ['Define role-specific business KPI'],
      policyRefs: [],
      createdBy: get().principal.id,
      createdAt: now,
    };

    set((state) => {
      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers: [...state.workers, worker],
        jobDescriptions: [...state.jobDescriptions, jd],
        assignments: state.assignments,
        sessions: state.sessions,
        approvals: state.approvals,
        pullRequests: state.pullRequests,
      };
      persistDataset(next);
      return { ...next, selectedWorkerId: worker.id, route: 'profile' };
    });

    get().showToast('Digital worker created in draft state.');
    return worker;
  },

  registerBackendWorker: (result, accountableHumanName, avatarUrl) => {
    const bw = result.worker;
    const bjd = result.jdVersion;

    const worker: DigitalWorker = {
      id: bw.id,
      orgId: bw.orgId,
      name: bw.displayName,
      role: bw.roleTitle,
      department: bw.department || 'General',
      accountableHumanId: bw.accountableHumanId,
      accountableHumanName,
      lifecycle: bw.lifecycleState,
      activeJobDescriptionVersion: bjd.versionNumber,
      runtimeBindingRef: bw.runtimeBindingRef ?? 'not_configured',
      accentColor: bw.accentColor,
      avatarUrl,
      initials: bw.displayName.slice(0, 2).toUpperCase(),
      summary: bw.summary || bjd.mission,
      demoMetrics: { successRate: 0, assignmentCount: 0 },
      createdAt: bw.createdAt,
      updatedAt: bw.updatedAt,
    };

    const jd: JobDescriptionVersion = {
      id: bjd.id,
      orgId: bjd.orgId,
      workerId: bw.id,
      version: bjd.versionNumber,
      title: `${bw.roleTitle} — JD v${bjd.versionNumber}`,
      mission: bjd.mission,
      responsibilities: bjd.responsibilities,
      permittedOutcomes: bjd.permittedOutcomes,
      capabilityRequirements: bjd.capabilities,
      delegatedAuthoritySummary:
        result.grants.length > 0
          ? `${result.grants.length} IAM grant(s) configured`
          : 'No IAM grants configured yet (deny-by-default).',
      escalationRules: [bjd.escalationPolicy],
      kpiTargets: bjd.kpis,
      policyRefs: bjd.policyRefs,
      createdBy: bjd.createdBy,
      createdAt: bjd.createdAt,
    };

    set((state) => {
      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers: [...state.workers, worker],
        jobDescriptions: [...state.jobDescriptions, jd],
        assignments: state.assignments,
        sessions: state.sessions,
        approvals: state.approvals,
        pullRequests: state.pullRequests,
      };
      persistDataset(next);
      return { ...next, selectedWorkerId: worker.id, route: 'profile' };
    });

    get().showToast(`Created worker ${worker.name} (${bw.lifecycleState})`);
    return worker;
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
      const synced = backendWorkers.map((bw): DigitalWorker => {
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
          avatarUrl: local?.avatarUrl,
          initials: bw.displayName.slice(0, 2).toUpperCase(),
          summary: bw.summary || local?.summary || bw.roleTitle,
          demoMetrics: local?.demoMetrics ?? { successRate: 0, assignmentCount: 0 },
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
        assignments: state.assignments,
        sessions: state.sessions,
        approvals: state.approvals,
        pullRequests: state.pullRequests,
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
        assignments: state.assignments,
        sessions: state.sessions,
        approvals: state.approvals,
        pullRequests: state.pullRequests,
      };
      persistDataset(next);
      return next;
    });
  },

  removeWorker: (workerId) => {
    const target = get().workers.find((w) => w.id === workerId);
    set((state) => {
      const workers = state.workers.filter((w) => w.id !== workerId);
      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers,
        jobDescriptions: state.jobDescriptions.filter((jd) => jd.workerId !== workerId),
        assignments: state.assignments.filter((a) => a.workerId !== workerId),
        sessions: state.sessions.filter((s) => s.workerId !== workerId),
        approvals: state.approvals.filter((a) => a.workerId !== workerId),
        pullRequests: state.pullRequests.filter((pr) => pr.workerId !== workerId),
      };
      persistDataset(next);

      const nextTeams = state.teams.map((team) => ({
        ...team,
        workerIds: team.workerIds.filter((id) => id !== workerId),
      }));
      persistTeams(nextTeams);

      const selectedWorkerId =
        state.selectedWorkerId === workerId ? workers[0]?.id : state.selectedWorkerId;
      const route =
        state.selectedWorkerId === workerId && state.route === 'profile'
          ? 'workforce'
          : state.route;

      return { ...next, teams: nextTeams, selectedWorkerId, route };
    });

    if (target) {
      get().showToast(`Deleted worker ${target.name}.`);
    }
  },

  createTeam: (raw) => {
    const name = raw.name.trim();
    const mission = raw.mission.trim();
    if (!name) throw new Error('Team name is required.');
    if (!mission) throw new Error('Team mission is required.');

    const team: WorkforceTeam = {
      id: createId('team'),
      orgId: get().organization.id,
      name,
      mission,
      purpose: raw.purpose.trim(),
      bu: (raw.bu ?? '').trim(),
      fsu: (raw.fsu ?? '').trim(),
      workerIds: Array.from(new Set(raw.workerIds)),
      createdAt: new Date().toISOString(),
    };

    set((state) => {
      const nextTeams = [...state.teams, team];
      persistTeams(nextTeams);
      return { teams: nextTeams };
    });

    get().showToast(
      `Created team ${team.name} (${team.workerIds.length} digital worker${team.workerIds.length === 1 ? '' : 's'})`,
    );
    return team;
  },

  createAssignment: (rawInput, options) => {
    const input = createAssignmentInputSchema.parse(rawInput);
    const now = new Date().toISOString();
    const assignment: Assignment = {
      id: createId('as'),
      orgId: input.orgId,
      workerId: input.workerId,
      requestedByHumanId: get().principal.id,
      title: input.title,
      businessGoal: input.businessGoal,
      project: input.project,
      acceptanceCriteria: ['Human review completed'],
      priority: input.priority,
      state: 'backlog',
      createdAt: now,
      updatedAt: now,
    };

    set((state) => {
      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers: state.workers.map((w) =>
          w.id === input.workerId
            ? {
                ...w,
                demoMetrics: {
                  ...w.demoMetrics,
                  assignmentCount: w.demoMetrics.assignmentCount + 1,
                },
              }
            : w,
        ),
        jobDescriptions: state.jobDescriptions,
        assignments: [assignment, ...state.assignments],
        sessions: state.sessions,
        approvals: state.approvals,
        pullRequests: state.pullRequests,
      };
      persistDataset(next);
      return {
        ...next,
        route: options?.navigate === false ? state.route : 'assignments',
      };
    });

    get().showToast('Assignment created in backlog.');
    return assignment;
  },

  createSession: (rawInput) => {
    const input = createSessionInputSchema.parse(rawInput);
    const now = new Date().toISOString();
    const session: WorkSession = {
      id: createId('sess'),
      orgId: input.orgId,
      workerId: input.workerId,
      assignmentId: input.assignmentId,
      title: input.title,
      project: input.project,
      providerAdapter: 'not_connected',
      environmentId: 'local-unconnected',
      status: 'queued',
      messages: [
        {
          id: createId('msg'),
          sender: 'system',
          authorName: 'Control Plane',
          body: 'Session queued. Connect a runtime adapter (Codex) to start execution.',
          createdAt: now,
        },
      ],
      artifactIds: [],
      startedAt: now,
      updatedAt: now,
    };

    set((state) => {
      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers: state.workers,
        jobDescriptions: state.jobDescriptions,
        assignments: state.assignments,
        sessions: [session, ...state.sessions],
        approvals: state.approvals,
        pullRequests: state.pullRequests,
      };
      persistDataset(next);
      return { ...next, selectedSessionId: session.id, route: 'sessions' };
    });

    get().showToast('Session created. Runtime adapter is not connected yet.');
    return session;
  },

  sendSessionMessage: (sessionId, body) => {
    const parsed = sendSessionMessageInputSchema.parse({ sessionId, body });
    const now = new Date().toISOString();

    set((state) => {
      const sessions = state.sessions.map((s) => {
        if (s.id !== parsed.sessionId) return s;
        return {
          ...s,
          updatedAt: now,
          messages: [
            ...s.messages,
            {
              id: createId('msg'),
              sender: 'human' as const,
              authorName: state.principal.displayName,
              body: parsed.body,
              createdAt: now,
            },
          ],
        };
      });

      const next: StoredWorkspace = {
        organization: state.organization,
        principal: state.principal,
        workers: state.workers,
        jobDescriptions: state.jobDescriptions,
        assignments: state.assignments,
        sessions,
        approvals: state.approvals,
        pullRequests: state.pullRequests,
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
        assignments: state.assignments,
        sessions: state.sessions,
        approvals,
        pullRequests: state.pullRequests,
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
    const emptyNodes = structuredClone(EMPTY_CANVAS_NODES);
    const emptyEdges = structuredClone(EMPTY_CANVAS_EDGES);
    persistDataset(empty);
    persistCanvas(emptyNodes, emptyEdges);
    set({
      ...empty,
      canvasNodes: emptyNodes,
      canvasEdges: emptyEdges,
      selectedWorkerId: '',
      selectedSessionId: '',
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
