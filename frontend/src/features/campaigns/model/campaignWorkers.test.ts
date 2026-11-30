import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { campaignWorkerActivity } from './campaignWorkers';

describe('persistent worker/session UI-only join', () => {
  it('joins exact ownerWorkerId, never a role/model/session label, and scopes session destinations', () => {
    const base = DEMO_CAMPAIGNS[0];
    const record = {
      ...base,
      id: 'demo-worker-case',
      sessions: base.sessions.map((session, idx) =>
        idx < 2 ? { ...session, ownerWorkerId: 'demo-worker-blue', finishedAt: idx === 0 ? 1 : undefined } : session,
      ),
    };
    const activity = campaignWorkerActivity([record], [{ id: 'demo-worker-blue', label: 'Demo Blue' }, { id: 'red-lead', label: 'Not an owner identity' }]);
    expect(activity.workers).toHaveLength(1);
    expect(activity.workers[0]?.sessions).toHaveLength(2);
    expect(activity.workers[0]?.sessions.filter((session) => session.active)).toHaveLength(1);
    expect(activity.unmappedCount).toBe(record.sessions.length - 2);
    expect(campaignWorkerActivity([record], []).workers).toEqual([]);
    expect(DEMO_CAMPAIGNS[0].sessions.every((session) => !session.ownerWorkerId)).toBe(true);
  });
});
