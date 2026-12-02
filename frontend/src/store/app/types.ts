import type { AuthSession, OAuthProviderId, SignInInput, SignUpInput } from '@contracts/index';
import type { SecurityGraphLens } from '@/shared/api/fleetGraphApi';
import type { RegisteredTargetDto, SkillPackDto } from '@/shared/api/securityApi';
import type { StoredWorkspace } from './workspaceStorage';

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

export interface SecuritySliceState {
  targets: RegisteredTargetDto[];
  skillPacks: SkillPackDto[];
}

export const INITIAL_SECURITY_STATE: SecuritySliceState = {
  targets: [],
  skillPacks: [],
};

/** Where the Campaigns page should open: a campaign (optionally its Swarm view) or a target filter. */
export interface CampaignNavIntent {
  campaignId?: string;
  targetId?: string;
  view?: 'details' | 'swarm';
}

export interface AppState extends StoredWorkspace {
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
