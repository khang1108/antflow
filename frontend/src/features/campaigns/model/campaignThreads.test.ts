import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { recordedThread } from './campaignThreads';
import { INITIAL_CAMPAIGN_WORKSPACE, campaignWorkspaceReducer as reduce, projectCampaign } from './campaignWorkspace';

describe('recorded handoff threads and stable disclosures', () => {
  it('groups only explicit thread IDs', () => {
    const base = DEMO_CAMPAIGNS[0];
    const record = {
      ...base,
      events: base.events.map((event, idx) =>
        idx === 1 || idx === 3 ? { ...event, threadId: 'thread-1' } : event,
      ),
    };
    const eventId = record.events[1]!.id;
    const early = recordedThread(projectCampaign(record, 1), eventId)!;
    expect(early.events).toHaveLength(1);
    const live = recordedThread(projectCampaign(record, null), eventId)!;
    expect(live.events.map((event) => event.id)).toEqual([eventId, record.events[3]!.id]);
    expect(recordedThread(projectCampaign(record, 0), eventId)).toBeNull();
    expect(recordedThread(projectCampaign(record, null), 'foreign-record')).toBeNull();
  });

  it('keeps per-campaign attempt disclosure and focus stable across record arrival and return', () => {
    let state = reduce(INITIAL_CAMPAIGN_WORKSPACE, { type: 'open-demo', campaignId: 'a' });
    state = reduce(state, { type: 'toggle-group', groupId: 'attempts:candidate-a' });
    state = reduce(state, { type: 'focus-candidate', candidateId: 'candidate-a' });
    state = reduce(state, { type: 'observe-record', campaignId: 'a', recordId: 'new', focus: null });
    state = reduce(state, { type: 'select-campaign', campaignId: 'b' });
    state = reduce(state, { type: 'select-campaign', campaignId: 'a' });
    expect(state.focusedCandidateId).toBe('candidate-a');
    expect(state.expandedGroups).toEqual(['attempts:candidate-a']);
  });
});
