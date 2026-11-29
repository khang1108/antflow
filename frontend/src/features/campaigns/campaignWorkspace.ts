import type { AttemptRecord, CandidateRecord, CoverageRecord, EvidenceRef, InvestigationTask, ObservationRecord, VerifierRecord } from './campaignModels';

// Source-neutral presentation models. These are not backend API contracts.
export type CampaignView = 'swarm' | 'execution' | 'evidence' | 'replay';
export type OfficeView = 'campus' | 'campaign' | 'history';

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
}

export interface CampaignRecord {
  id: string;
  title: string;
  target: string;
  source: 'Audit' | 'Advisory' | 'Runtime';
  status: 'Running' | 'Completed' | 'Failed';
  outcome: string;
  sessions: readonly CampaignSession[];
  events: readonly CampaignEvent[];
  candidate?: { id: string; title: string; discoveredAt: number; confirmedAt: number };
  tier?: 'T1' | 'T2' | 'T3';
  coverage?: readonly CoverageRecord[];
  tasks?: readonly InvestigationTask[];
  observations?: readonly ObservationRecord[];
  candidates?: readonly CandidateRecord[];
  attempts?: readonly AttemptRecord[];
  verifiers?: readonly VerifierRecord[];
  evidence?: readonly EvidenceRef[];
  findingIds?: readonly string[];
  incidentIds?: readonly string[];
}

export interface CampaignWorkspaceState {
  officeView: OfficeView;
  demoEnabled: boolean;
  campaignId: string;
  view: CampaignView;
  cursor: number | null;
  focusedSessionId: string | null;
  selections: Readonly<Record<string, {
    view: CampaignView;
    cursor: number | null;
    focusedSessionId: string | null;
  }>>;
}

export const INITIAL_CAMPAIGN_WORKSPACE: CampaignWorkspaceState = {
  officeView: 'campus',
  demoEnabled: false,
  campaignId: '',
  view: 'swarm',
  cursor: null,
  focusedSessionId: null,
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
  | { type: 'focus-session'; sessionId: string | null };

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
        selections: {
          ...state.selections,
          [state.campaignId]: {
            view: state.view,
            cursor: state.cursor,
            focusedSessionId: state.focusedSessionId,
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
        focusedSessionId: null,
      };
    case 'back-to-live':
      return { ...state, cursor: null, focusedSessionId: null };
    case 'focus-session':
      return { ...state, focusedSessionId: action.sessionId };
  }
}

export function projectCampaign(campaign: CampaignRecord, cursor: number | null) {
  const sequence =
    cursor === null || campaign.events.length === 0
      ? campaign.events.length - 1
      : Math.max(0, Math.min(cursor, campaign.events.length - 1));
  const sessions = campaign.sessions
    .filter((session) => session.startedAt <= sequence)
    .map((session) => session.finishedAt !== undefined && session.finishedAt > sequence
      ? { ...session, finishedAt: undefined }
      : session);
  const activeSessions = sessions.filter(
    (session) =>
      session.finishedAt === undefined || session.finishedAt > sequence,
  );
  const candidate =
    campaign.candidate && campaign.candidate.discoveredAt <= sequence
      ? campaign.candidate
      : null;
  return {
    sequence,
    sessions,
    activeSessions,
    candidate,
    confirmed: Boolean(candidate && candidate.confirmedAt <= sequence),
    events: campaign.events.slice(0, sequence + 1),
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
