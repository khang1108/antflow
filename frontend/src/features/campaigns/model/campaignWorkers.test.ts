import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createRemediationSample } from '../data/campaignRemediationDemo';
import { campaignWorkerActivity } from './campaignWorkers';

describe('persistent worker/session UI-only join', () => {
  it('joins exact ownerWorkerId, never a role/model/session label, and scopes session destinations', () => {
    const record = createRemediationSample(DEMO_CAMPAIGNS[0], 'demo-worker-case');
    const activity = campaignWorkerActivity([record], [{ id: 'demo-worker-blue', label: 'Demo Blue' }, { id: 'red-lead', label: 'Not an owner identity' }]);
    expect(activity.workers).toHaveLength(1);
    expect(activity.workers[0]?.sessions).toHaveLength(6);
    expect(activity.workers[0]?.sessions.every((session) => session.campaignId === record.id && !session.active)).toBe(true);
    expect(activity.unmappedCount).toBe(record.sessions.length - 6);
    const continuing = { ...record, sessions: record.sessions.map((session) => session.id === 'demo-blue-regression-a' ? { ...session, finishedAt: undefined } : session) };
    expect(campaignWorkerActivity([continuing], [{ id: 'demo-worker-blue', label: 'Demo Blue' }]).workers[0]?.sessions.filter((session) => session.active)).toHaveLength(1);
    expect(campaignWorkerActivity([record], []).workers).toEqual([]);
    expect(DEMO_CAMPAIGNS[0].sessions.every((session) => !session.ownerWorkerId)).toBe(true);
  });
});
