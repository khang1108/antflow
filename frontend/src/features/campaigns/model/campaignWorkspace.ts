import type { AdvisoryAssessment, ImpactAssessment, AttemptRecord, CandidateRecord, CoverageRecord, EvidenceRef, ExecutionContext, InvestigationTask, ObservationRecord, VerifierRecord } from './campaignModels';
import { projectInvestigation } from './campaignProjection';
import type { CampaignHistoryFilter } from './campaignHistory';
import type { RemediationBranch } from './campaignRemediation';

// Source-neutral presentation models. These are not backend API contracts.
export type CampaignView = 'swarm' | 'execution' | 'evidence' | 'replay';
export type OfficeView = 'campus' | 'campaign' | 'history';
export type CampaignGroup = 'completed-agents' | 'execution-scope' | `attempts:${string}`;

export interface CampaignSession {
  id: string;
  role: string;
  owner: string;
  ownerWorkerId?: string;
  taskIds?: readonly string[];
  parentId?: string;
  task: string;
  startedAt: number;
  finishedAt?: number;
}

export interface CampaignEvent {
  id: string;
  time: string;
  actor: string;
  title: string;
  detail: string;
  sessionId?: string;
  taskIds?: readonly string[];
  observationIds?: readonly string[];
  candidateIds?: readonly string[];
  findingIds?: readonly string[];
  incidentIds?: readonly string[];
  phase?: 'discovery' | 'remediation';
  branchId?: string;
  artifactIds?: readonly string[];
}

export interface CampaignRecord {
  id: string;
  title: string;
  target: string;
  demoTargetId?: string;
  source: 'Audit' | 'Advisory' | 'Runtime';
  status: 'Running' | 'Completed' | 'Failed' | 'Cancelled';
  outcome: string;
  sessions: readonly CampaignSession[];
  events: readonly CampaignEvent[];
  tier?: 'T1' | 'T2' | 'T3';
  coverage?: readonly CoverageRecord[];
  tasks?: readonly InvestigationTask[];
  observations?: readonly ObservationRecord[];
  candidates?: readonly CandidateRecord[];
  attempts?: readonly AttemptRecord[];
  verifiers?: readonly VerifierRecord[];
  evidence?: readonly EvidenceRef[];
  execution?: ExecutionContext;
  advisory?: AdvisoryAssessment;
  impact?: ImpactAssessment;
  remediation?: readonly RemediationBranch[];
  findingIds?: readonly string[];
  incidentIds?: readonly string[];
  scope?: { orgId: string; targetId: string };
  links?: { recordedAt: number; incidentIds: readonly string[] };
}

export interface CampaignWorkspaceState {
  officeView: OfficeView;
  demoEnabled: boolean;
  campaignId: string;
  view: CampaignView;
  cursor: number | null;
  focusedSessionId: string | null;
  focusedCandidateId: string | null;
  focusedObservationId: string | null;
  focusedTaskId: string | null;
  focusedEvidenceId: string | null;
  focusedArtifactId: string | null;
  inspector: 'communication' | 'coverage' | 'steering' | 'artifact';
  expandedGroups: readonly CampaignGroup[];
  historyFilter: CampaignHistoryFilter;
  selections: Readonly<Record<string, {
    view: CampaignView;
    cursor: number | null;
    focusedSessionId: string | null;
    focusedCandidateId: string | null;
    focusedObservationId: string | null;
    focusedTaskId: string | null;
    focusedEvidenceId: string | null;
    focusedArtifactId: string | null;
    inspector: 'communication' | 'coverage' | 'steering' | 'artifact';
    expandedGroups: readonly CampaignGroup[];
  }>>;
}

const EMPTY_ENTITY_FOCUS = {
  focusedSessionId: null,
  focusedCandidateId: null,
  focusedObservationId: null,
  focusedTaskId: null,
  focusedEvidenceId: null,
  focusedArtifactId: null,
};

export const INITIAL_CAMPAIGN_WORKSPACE: CampaignWorkspaceState = {
  officeView: 'campus',
  demoEnabled: false,
  campaignId: '',
  view: 'swarm',
  cursor: null,
  ...EMPTY_ENTITY_FOCUS,
  inspector: 'communication',
  expandedGroups: [],
  historyFilter: { source: 'All', outcome: 'All' },
  selections: {},
};

export type CampaignWorkspaceAction =
  | { type: 'open-demo'; campaignId: string }
  | { type: 'leave-demo' }
  | { type: 'navigate'; view: OfficeView }
  | { type: 'select-campaign'; campaignId: string }
  | { type: 'select-view'; view: CampaignView }
  | { type: 'seek'; cursor: number; eventCount: number }
  | { type: 'back-to-live' }
  | { type: 'focus-session'; sessionId: string | null }
  | { type: 'focus-candidate'; candidateId: string | null }
  | { type: 'focus-observation'; observationId: string | null }
  | { type: 'inspect-coverage'; open: boolean }
  | { type: 'toggle-group'; groupId: CampaignGroup }
  | { type: 'focus-task'; taskId: string | null }
  | { type: 'focus-evidence'; evidenceId: string | null }
  | { type: 'filter-history'; filter: Partial<CampaignHistoryFilter> }
  | { type: 'inspect-steering'; open: boolean }
  | { type: 'focus-artifact'; artifactId: string | null };

export function campaignWorkspaceReducer(
  state: CampaignWorkspaceState,
  action: CampaignWorkspaceAction,
): CampaignWorkspaceState {
  switch (action.type) {
    case 'open-demo':
      return {
        ...INITIAL_CAMPAIGN_WORKSPACE,
        demoEnabled: true,
        officeView: 'campaign',
        campaignId: action.campaignId,
      };
    case 'leave-demo':
      return { ...INITIAL_CAMPAIGN_WORKSPACE };
    case 'navigate':
      // A completed selection stays available while viewing; History can reopen it.
      return {
        ...state,
        officeView:
          action.view === 'campaign' && !state.demoEnabled
            ? 'campus'
            : action.view,
      };
    case 'select-campaign': {
      if (!state.demoEnabled) return state;
      if (action.campaignId === state.campaignId) return { ...state, officeView: 'campaign' };
      const saved = state.selections[action.campaignId];
      return {
        ...state,
        campaignId: action.campaignId,
        officeView: 'campaign',
        view: saved?.view ?? 'swarm',
        cursor: saved?.cursor ?? null,
        focusedSessionId: saved?.focusedSessionId ?? null,
        focusedCandidateId: saved?.focusedCandidateId ?? null,
        focusedObservationId: saved?.focusedObservationId ?? null,
        focusedTaskId: saved?.focusedTaskId ?? null,
        focusedEvidenceId: saved?.focusedEvidenceId ?? null,
        focusedArtifactId: saved?.focusedArtifactId ?? null,
        inspector: saved?.inspector ?? 'communication',
        expandedGroups: saved?.expandedGroups ?? [],
        selections: {
          ...state.selections,
          [state.campaignId]: {
            view: state.view,
            cursor: state.cursor,
            focusedSessionId: state.focusedSessionId,
            focusedCandidateId: state.focusedCandidateId,
            focusedObservationId: state.focusedObservationId,
            focusedTaskId: state.focusedTaskId,
            focusedEvidenceId: state.focusedEvidenceId,
            focusedArtifactId: state.focusedArtifactId,
            inspector: state.inspector,
            expandedGroups: state.expandedGroups,
          },
        },
      };
    }
    case 'select-view':
      return { ...state, view: action.view };
    case 'seek':
      return {
        ...state,
        cursor: action.eventCount === 0 ? null : Math.max(
          0,
          Math.min(
            Math.trunc(action.cursor),
            action.eventCount - 1,
          ),
        ),
      };
    case 'back-to-live':
      return { ...state, cursor: null, focusedSessionId: null };
    case 'focus-session':
      return { ...state, ...EMPTY_ENTITY_FOCUS, focusedSessionId: action.sessionId, inspector: 'communication' };
    case 'focus-candidate':
      return { ...state, ...EMPTY_ENTITY_FOCUS, focusedCandidateId: action.candidateId, inspector: 'communication' };
    case 'focus-observation':
      return { ...state, ...EMPTY_ENTITY_FOCUS, focusedObservationId: action.observationId, inspector: 'communication' };
    case 'focus-task':
      return { ...state, ...EMPTY_ENTITY_FOCUS, focusedTaskId: action.taskId, inspector: 'communication' };
    case 'focus-evidence':
      return { ...state, ...EMPTY_ENTITY_FOCUS, focusedEvidenceId: action.evidenceId, inspector: 'communication' };
    case 'inspect-coverage':
      return { ...state, inspector: action.open ? 'coverage' : 'communication', focusedObservationId: null };
    case 'inspect-steering':
      return { ...state, inspector: action.open ? 'steering' : 'communication' };
    case 'focus-artifact':
      return { ...state, ...EMPTY_ENTITY_FOCUS, focusedArtifactId: action.artifactId, inspector: action.artifactId ? 'artifact' : 'communication' };
    case 'filter-history':
      return { ...state, historyFilter: { ...state.historyFilter, ...action.filter } };
    case 'toggle-group':
      return { ...state, expandedGroups: state.expandedGroups.includes(action.groupId)
        ? state.expandedGroups.filter((id) => id !== action.groupId)
        : [...state.expandedGroups, action.groupId] };
  }
}

export function projectCampaign(campaign: CampaignRecord, cursor: number | null) {
  const sequence =
    cursor === null || campaign.events.length === 0
      ? campaign.events.length - 1
      : Math.max(0, Math.min(cursor, campaign.events.length - 1));
  const investigation = projectInvestigation(campaign, sequence);
  return {
    ...investigation,
    sequence,
    activeSessions: investigation.sessions.filter((session) => session.finishedAt === undefined),
  };
}

export function shouldShowCampaignTab(
  state: CampaignWorkspaceState,
  campaigns: readonly CampaignRecord[],
) {
  return (
    state.demoEnabled &&
    (state.officeView === 'campaign' ||
      campaigns.some((campaign) => campaign.status === 'Running'))
  );
}
