// Presentation models for the opt-in demo. These are not backend API contracts.
export type CampaignView = 'swarm' | 'execution' | 'evidence' | 'replay';
export type OfficeView = 'campus' | 'campaign' | 'history';

export interface CampaignSession {
  id: string;
  role: string;
  owner: string;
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
}

export interface DemoCampaign {
  id: string;
  title: string;
  target: string;
  source: 'Audit' | 'Advisory' | 'Runtime';
  status: 'Running' | 'Completed' | 'Failed';
  outcome: string;
  sessions: readonly CampaignSession[];
  events: readonly [CampaignEvent, ...CampaignEvent[]];
  candidate?: { title: string; discoveredAt: number; confirmedAt: number };
}

export interface CampaignWorkspaceState {
  officeView: OfficeView;
  demoEnabled: boolean;
  campaignId: string;
  view: CampaignView;
  cursor: number | null;
  focusedSessionId: string | null;
}

export const INITIAL_CAMPAIGN_WORKSPACE: CampaignWorkspaceState = {
  officeView: 'campus',
  demoEnabled: false,
  campaignId: '',
  view: 'swarm',
  cursor: null,
  focusedSessionId: null,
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
    case 'select-campaign':
      return {
        ...state,
        campaignId: action.campaignId,
        officeView: 'campaign',
        cursor: null,
        focusedSessionId: null,
      };
    case 'select-view':
      return { ...state, view: action.view };
    case 'seek':
      return {
        ...state,
        cursor: Math.max(
          0,
          Math.min(
            Math.trunc(action.cursor),
            Math.max(0, action.eventCount - 1),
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

export function projectCampaign(campaign: DemoCampaign, cursor: number | null) {
  const sequence =
    cursor === null
      ? campaign.events.length - 1
      : Math.max(0, Math.min(cursor, campaign.events.length - 1));
  const sessions = campaign.sessions.filter(
    (session) => session.startedAt <= sequence,
  );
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
  campaigns: readonly DemoCampaign[],
) {
  return (
    state.demoEnabled &&
    (state.officeView === 'campaign' ||
      campaigns.some((campaign) => campaign.status === 'Running'))
  );
}
