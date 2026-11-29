import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createRemediationSample } from '../data/campaignRemediationDemo';
import { recordedThread } from './campaignThreads';
import { INITIAL_CAMPAIGN_WORKSPACE, campaignWorkspaceReducer as reduce, projectCampaign } from './campaignWorkspace';

describe('recorded handoff threads and stable disclosures', () => {
  it('groups only explicit thread IDs and only cursor-visible artifact handoffs', () => {
    const record = createRemediationSample(DEMO_CAMPAIGNS[0], 'demo-thread-case');
    const eventId = record.events[8]!.id;
    const early = recordedThread(projectCampaign(record, 8), eventId)!;
    expect(early.events).toHaveLength(1);
    expect(early.artifactIds).toEqual(['demo-diff-a']);
    const live = recordedThread(projectCampaign(record, null), eventId)!;
    expect(live.events.map((event) => event.id)).toEqual([eventId, record.events[10]!.id]);
    expect(live.artifactIds).toEqual(['demo-diff-a', 'demo-trust-a']);
    expect(recordedThread(projectCampaign(record, 7), eventId)).toBeNull();
    expect(recordedThread(projectCampaign(record, null), 'foreign-record')).toBeNull();
  });
  it('keeps per-campaign lineage/attempt disclosure and focus stable across record arrival and return', () => {
    let state = reduce(INITIAL_CAMPAIGN_WORKSPACE, { type: 'open-demo', campaignId: 'a' });
    state = reduce(state, { type: 'toggle-group', groupId: 'lineage:branch-a' });
    state = reduce(state, { type: 'toggle-group', groupId: 'attempts:candidate-a' });
    state = reduce(state, { type: 'focus-candidate', candidateId: 'candidate-a' });
    state = reduce(state, { type: 'observe-record', campaignId: 'a', recordId: 'new', focus: null });
    state = reduce(state, { type: 'select-campaign', campaignId: 'b' });
    state = reduce(state, { type: 'select-campaign', campaignId: 'a' });
    expect(state.focusedCandidateId).toBe('candidate-a');
    expect(state.expandedGroups).toEqual(['lineage:branch-a', 'attempts:candidate-a']);
  });
});
