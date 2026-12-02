import type { AttemptRecord, CandidateRecord, CoverageRecord, EvidenceRef, InvestigationTask, ObservationRecord } from './campaignModels';
import { projectInvestigation } from './campaignProjection';
import type { RecordedActivityFocus } from './campaignActivityFocus';

// Presentation models for the Swarm view; `campaignRealAdapter.ts` builds them from the campaign detail.
export type CampaignView = 'swarm' | 'evidence';
export type CampaignGroup = 'completed-agents' | `attempts:${string}`;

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
  /** How the run ended (`stopReason`), shown once the run is finished. */
  outcome?: string;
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
  incidentIds?: readonly string[];
  phase?: 'discovery' | 'remediation';
  threadId?: string;
}

export interface CampaignRecord {
  id: string;
  title: string;
  target: string;
  source: 'Audit' | 'Advisory' | 'Runtime';
  status: 'Running' | 'Completed' | 'Failed' | 'Cancelled';
  outcome: string;
  sessions: readonly CampaignSession[];
  events: readonly CampaignEvent[];
  coverage?: readonly CoverageRecord[];
  tasks?: readonly InvestigationTask[];
  observations?: readonly ObservationRecord[];
  candidates?: readonly CandidateRecord[];
  attempts?: readonly AttemptRecord[];
  evidence?: readonly EvidenceRef[];
  incidentIds?: readonly string[];
  links?: { recordedAt: number; incidentIds: readonly string[] };
}

export interface CampaignWorkspaceState {
  campaignId: string;
  view: CampaignView;
  cursor: number | null;
  followLive: boolean;
  latestRecordId: string | null;
  followedRecordId: string | null;
  focusLockRecordId: string | null;
  focusedSessionId: string | null;
  focusedCandidateId: string | null;
  focusedObservationId: string | null;
  focusedTaskId: string | null;
  focusedEvidenceId: string | null;
  inspector: 'communication' | 'blackboard' | 'coverage';
  expandedGroups: readonly CampaignGroup[];
}

const EMPTY_ENTITY_FOCUS = {
  focusedSessionId: null,
  focusedCandidateId: null,
  focusedObservationId: null,
  focusedTaskId: null,
  focusedEvidenceId: null,
};

export const INITIAL_CAMPAIGN_WORKSPACE: CampaignWorkspaceState = {
  campaignId: '',
  view: 'swarm',
  cursor: null,
  followLive: false,
  latestRecordId: null,
  followedRecordId: null,
  focusLockRecordId: null,
  ...EMPTY_ENTITY_FOCUS,
  inspector: 'communication',
  expandedGroups: [],
};

export type CampaignWorkspaceAction =
  | { type: 'select-view'; view: CampaignView }
  | { type: 'seek'; cursor: number; eventCount: number }
  | { type: 'back-to-live' }
  | { type: 'focus-session'; sessionId: string | null }
  | { type: 'focus-candidate'; candidateId: string | null }
  | { type: 'focus-observation'; observationId: string | null }
  | { type: 'inspect-coverage'; open: boolean }
  | { type: 'select-inspector'; inspector: 'communication' | 'blackboard' | 'coverage' }
  | { type: 'toggle-group'; groupId: CampaignGroup }
  | { type: 'focus-task'; taskId: string | null }
  | { type: 'focus-evidence'; evidenceId: string | null }
  | { type: 'follow-live'; enabled: boolean }
  | { type: 'observe-record'; campaignId: string; recordId: string; focus: RecordedActivityFocus | null };

function manualFocus(state: CampaignWorkspaceState) {
  return { followLive: false, focusLockRecordId: state.latestRecordId, followedRecordId: null };
}

export function campaignWorkspaceReducer(
  state: CampaignWorkspaceState,
  action: CampaignWorkspaceAction,
): CampaignWorkspaceState {
  switch (action.type) {
    case 'select-view':
      return { ...state, ...manualFocus(state), view: action.view };
    case 'seek':
      return {
        ...state, ...manualFocus(state),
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
      return { ...state, ...manualFocus(state), ...EMPTY_ENTITY_FOCUS, focusedSessionId: action.sessionId, inspector: 'communication' };
    case 'focus-candidate':
      return { ...state, ...manualFocus(state), ...EMPTY_ENTITY_FOCUS, focusedCandidateId: action.candidateId, inspector: 'communication' };
    case 'focus-observation':
      return { ...state, ...manualFocus(state), ...EMPTY_ENTITY_FOCUS, focusedObservationId: action.observationId, inspector: 'communication' };
    case 'focus-task':
      return { ...state, ...manualFocus(state), ...EMPTY_ENTITY_FOCUS, focusedTaskId: action.taskId, inspector: 'communication' };
    case 'focus-evidence':
      return { ...state, ...manualFocus(state), ...EMPTY_ENTITY_FOCUS, focusedEvidenceId: action.evidenceId, inspector: 'communication' };
    case 'inspect-coverage':
      return { ...state, ...manualFocus(state), inspector: action.open ? 'coverage' : 'communication', focusedObservationId: null };
    case 'select-inspector':
      return { ...state, ...manualFocus(state), inspector: action.inspector, focusedObservationId: null };
    case 'follow-live':
      return { ...state, followLive: action.enabled, ...(action.enabled ? { cursor: null, focusLockRecordId: null, followedRecordId: null } : manualFocus(state)) };
    case 'observe-record': {
      if (action.campaignId !== state.campaignId) return state;
      if (state.latestRecordId === action.recordId && (!state.followLive || state.cursor !== null || state.followedRecordId === action.recordId)) return state;
      const latest = { ...state, latestRecordId: action.recordId };
      if (!state.followLive || state.cursor !== null) return latest;
      const focus = action.focus;
      if (!focus) return { ...latest, followedRecordId: action.recordId };
      return { ...latest, ...EMPTY_ENTITY_FOCUS, followedRecordId: action.recordId,
        ...(focus.kind === 'session' ? { focusedSessionId: focus.id } : focus.kind === 'candidate' ? { focusedCandidateId: focus.id } : focus.kind === 'task' ? { focusedTaskId: focus.id } : focus.kind === 'observation' ? { focusedObservationId: focus.id } : { focusedEvidenceId: focus.id }),
        inspector: 'communication',
      };
    }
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
