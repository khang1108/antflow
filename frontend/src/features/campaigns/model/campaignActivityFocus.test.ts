import { describe, expect, it } from 'vitest';
import { campaignWorkspaceReducer as reduce, INITIAL_CAMPAIGN_WORKSPACE, projectCampaign } from './campaignWorkspace';
import { latestRecordedActivityFocus } from './campaignActivityFocus';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';

describe('explicit Follow Live focus', () => {
  it('highlights activity without stealing manual focus/view and only follows after opt-in', () => {
    let state = reduce(INITIAL_CAMPAIGN_WORKSPACE, { type: 'open-demo', campaignId: 'demo-audit' });
    const focus = { kind: 'candidate' as const, id: 'demo-candidate-object-access' };
    state = reduce(state, { type: 'observe-record', campaignId: state.campaignId, recordId: 'r1', focus });
    expect(state.focusedCandidateId).toBeNull();
    state = reduce(state, { type: 'follow-live', enabled: true });
    state = reduce(state, { type: 'observe-record', campaignId: state.campaignId, recordId: 'r1', focus });
    expect(state.focusedCandidateId).toBe(focus.id);
    state = reduce(state, { type: 'focus-session', sessionId: 'authz' });
    state = reduce(state, { type: 'select-view', view: 'execution' });
    state = reduce(state, { type: 'observe-record', campaignId: state.campaignId, recordId: 'r2', focus });
    expect(state.focusedSessionId).toBe('authz');
    expect(state.followLive).toBe(false);
    expect(state.focusLockRecordId).toBe('r1');
    expect(state.view).toBe('execution');
    expect(reduce(state, { type: 'observe-record', campaignId: 'foreign', recordId: 'r3', focus })).toBe(state);
    state = reduce(state, { type: 'follow-live', enabled: true });
    state = reduce(state, { type: 'observe-record', campaignId: state.campaignId, recordId: 'r2', focus });
    expect(state.focusedCandidateId).toBe(focus.id);
    expect(state.view).toBe('execution');
  });
  it('does not guess a recipient from actor/role text or execute an action', () => {
    const record = { ...DEMO_CAMPAIGNS[0], events: [{ id: 'unmapped', actor: 'red-lead', time: '00:00', title: 'Unmapped source record', detail: '' }] };
    expect(latestRecordedActivityFocus(projectCampaign(record, null))).toBeNull();
  });
});
