import { create } from 'zustand';
import type { HumanPrincipal, Organization } from '@domain/index';
import type {
  AuthSession,
  OAuthProviderId,
  SignInInput,
  SignUpInput,
} from '@contracts/index';
import { authClient } from '@/shared/auth/authClient';
import type { SecurityGraphLens } from '@/shared/api/fleetGraphApi';
import type {
  RegisteredTargetDto,
  SkillPackDto,
} from '@/shared/api/securityApi';
import {
  DEFAULT_ORGANIZATION,
  DEFAULT_PRINCIPAL,
} from './seed';
import { useIncidentsStore } from './useIncidentsStore';

export type AppRoute =
  | 'office'
  | 'overview'
  | 'fleet-graph'
  | 'repositories'
  | 'repository-detail'
  | 'campaigns'
  | 'incidents'
  | 'incident-command'
  | 'playbooks'
  | 'watchdog'
  | 'approvals'
  | 'policies'
  | 'target-brief'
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

interface StoredWorkspace {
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
    };
  } catch {
    // Fall back to empty local workspace
  }
  return {
    organization: structuredClone(DEFAULT_ORGANIZATION),
    principal: structuredClone(DEFAULT_PRINCIPAL),
  };
}

function persistDataset(workspace: StoredWorkspace): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
  } catch {
    // Ignore storage quota errors in preview
  }
}

export interface SecuritySliceState {
  targets: RegisteredTargetDto[];
  skillPacks: SkillPackDto[];
}

const INITIAL_SECURITY_STATE: SecuritySliceState = {
  targets: [],
  skillPacks: [],
};

/** Where the Campaigns page should open: a campaign (optionally its Swarm view) or a target filter. */
export interface CampaignNavIntent {
  campaignId?: string;
  targetId?: string;
  view?: 'details' | 'swarm';
}

interface AppState extends StoredWorkspace {
  route: AppRoute;
  graphNavIntent: KnowledgeGraphNavIntent | null;
  campaignNavIntent: CampaignNavIntent | null;
  repositoryNavIntent: { targetId: string } | null;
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
  openCampaign: (intent: CampaignNavIntent) => void;
  openRepository: (intent: { targetId: string }) => void;
  openKnowledgeGraph: (intent: KnowledgeGraphNavIntent) => void;
  clearGraphNavIntent: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  showToast: (message: string) => void;

  updateWorkspaceProfile: (input: {
    orgName: string;
    principalName: string;
  }) => Promise<void>;

  clearWorkspaceData: () => void;

  security: SecuritySliceState;
  setSecurityTargets: (
    targets: RegisteredTargetDto[],
    skillPacks: SkillPackDto[],
  ) => void;
}

const initial = loadInitialDataset();
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useAppStore = create<AppState>((set, get) => ({
  ...initial,
  route: 'office',
  graphNavIntent: null,
  campaignNavIntent: null,
  repositoryNavIntent: null,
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
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors in non-browser/test environments
    }
    useIncidentsStore.setState({
      incidents: [],
      byId: {},
      selectedIncidentId: null,
      error: null,
    });
    set((state) => ({
      authSession: null,
      authInitialized: true,
      organization: structuredClone(DEFAULT_ORGANIZATION),
      principal: structuredClone(DEFAULT_PRINCIPAL),
      campaignNavIntent: null,
      repositoryNavIntent: null,
      security: {
        ...state.security,
        targets: [],
      },
    }));
    get().showToast('Signed out');
  },

  // A plain navigation drops any pending campaign selection so the page opens on its list.
  setRoute: (route) => set({ route, campaignNavIntent: null }),
  openCampaign: (intent) => set({ campaignNavIntent: intent, route: 'campaigns' }),
  openRepository: (intent) => set({ repositoryNavIntent: intent, route: 'repository-detail' }),
  openKnowledgeGraph: (intent) => set({ graphNavIntent: intent, route: 'fleet-graph' }),
  clearGraphNavIntent: () => set({ graphNavIntent: null }),
  setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),

  showToast: (message) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toastMessage: message });
    toastTimer = setTimeout(() => set({ toastMessage: null }), 3600);
  },

  updateWorkspaceProfile: async ({ orgName, principalName }) => {
    const state = get();
    const roles = state.authSession?.principal.roles ?? [];
    const isOrgAdmin = roles.includes('org_admin');
    const trimmedDisplayName = principalName.trim();
    const trimmedOrgName = orgName.trim();

    const payload: { displayName?: string; orgName?: string } = {
      displayName: trimmedDisplayName,
    };
    if (isOrgAdmin && trimmedOrgName !== state.organization.name) {
      payload.orgName = trimmedOrgName;
    }

    const session = await authClient.updateProfile(payload);
    persistDataset({
      organization: session.organization,
      principal: session.principal,
    });
    set({
      authSession: session,
      organization: session.organization,
      principal: session.principal,
    });
    get().showToast('Workspace profile saved.');
  },

  clearWorkspaceData: () => {
    const empty: StoredWorkspace = {
      organization: get().organization,
      principal: get().principal,
    };
    persistDataset(empty);
    set({
      ...empty,
      campaignNavIntent: null,
      repositoryNavIntent: null,
      graphNavIntent: null,
    });
    get().showToast(`Cleared local workspace data for ${empty.organization.name}.`);
  },

  security: structuredClone(INITIAL_SECURITY_STATE),

  setSecurityTargets: (targets, skillPacks) =>
    set((state) => ({
      security: { ...state.security, targets, skillPacks },
    })),
}));
