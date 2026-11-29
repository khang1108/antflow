import { describe, expect, it, vi } from 'vitest';
import { createDemoCampaignSource } from './campaignSource';
import { projectCampaign } from '../model/campaignWorkspace';

describe('replaceable campaign source', () => {
  it('starts disconnected without fixtures and only publishes after explicit opt-in', () => {
    const source = createDemoCampaignSource();
    const listener = vi.fn();
    const unsubscribe = source.subscribe(listener);
    expect(source.getSnapshot()).toMatchObject({ status: 'disconnected', campaigns: [] });
    expect(source.getSnapshot()).toBe(source.getSnapshot());
    source.enable();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot().campaigns).toHaveLength(3);
    unsubscribe();
    source.reset();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(source.getSnapshot().campaigns).toEqual([]);
  });

  it('provides loading, empty, unavailable and cached stale/disconnected states', () => {
    const source = createDemoCampaignSource();
    source.enable();
    const campaigns = source.getSnapshot().campaigns;
    for (const status of ['loading', 'empty', 'unavailable'] as const) {
      source.setScenario(status);
      expect(source.getSnapshot()).toMatchObject({ status, campaigns: [] });
    }
    for (const status of ['stale', 'disconnected'] as const) {
      source.setScenario(status);
      expect(source.getSnapshot()).toMatchObject({ status, campaigns });
    }
    source.setScenario('ready');
    expect(source.getSnapshot().status).toBe('ready');
  });

  it('keeps independent source instances and immutable prior snapshots', () => {
    const a = createDemoCampaignSource();
    const b = createDemoCampaignSource();
    a.enable();
    const before = a.getSnapshot();
    const campaign = before.campaigns[0]!;
    a.appendRecord(campaign.id);
    expect(before.campaigns[0]?.events).toHaveLength(7);
    expect(a.getSnapshot().campaigns[0]?.events).toHaveLength(8);
    expect(b.getSnapshot().campaigns).toEqual([]);
    expect(a.getSnapshot().campaigns[1]).toBe(before.campaigns[1]);
  });

  it('does not advance a replay projection when newer records arrive', () => {
    const source = createDemoCampaignSource();
    source.enable();
    const campaign = source.getSnapshot().campaigns[0]!;
    const replay = projectCampaign(campaign, 1);
    source.appendRecord(campaign.id);
    const latest = source.getSnapshot().campaigns[0]!;
    expect(projectCampaign(latest, 1)).toEqual(replay);
    expect(projectCampaign(latest, null).events).toHaveLength(8);
    expect(new Set(latest.events.map((event) => event.id)).size).toBe(8);
  });

  it('records completion at a new cursor, preserving earlier replay and failed outcomes', () => {
    const source = createDemoCampaignSource();
    source.enable();
    const campaign = source.getSnapshot().campaigns[0]!;
    const earlier = projectCampaign(campaign, 6);
    source.completeCampaign(campaign.id);
    const completed = source.getSnapshot().campaigns[0]!;
    expect(completed.status).toBe('Completed');
    expect(projectCampaign(completed, 6)).toEqual(earlier);
    expect(projectCampaign(completed, null).activeSessions).toHaveLength(0);
    source.completeCampaign('demo-unavailable');
    expect(source.getSnapshot().campaigns[2]?.status).toBe('Failed');
  });

  it('can complete all runs, add a concurrent run and represent empty event history', () => {
    const source = createDemoCampaignSource();
    source.enable();
    for (const campaign of source.getSnapshot().campaigns) source.completeCampaign(campaign.id);
    expect(source.getSnapshot().campaigns.some((item) => item.status === 'Running')).toBe(false);
    source.addCampaign();
    const added = source.getSnapshot().campaigns.at(-1)!;
    expect(added.status).toBe('Running');
    expect(projectCampaign(added, null)).toMatchObject({ sequence: -1, events: [], sessions: [], confirmedCandidates: [] });
    source.appendRecord(added.id);
    expect(source.getSnapshot().campaigns.at(-1)?.events).toHaveLength(1);
  });

  it('ignores simulator operations outside ready mode or after exit', () => {
    const source = createDemoCampaignSource();
    source.addCampaign();
    expect(source.getSnapshot().campaigns).toEqual([]);
    source.enable();
    source.setScenario('stale');
    const snapshot = source.getSnapshot();
    source.appendRecord('demo-audit');
    source.completeCampaign('demo-audit');
    source.addCampaign();
    expect(source.getSnapshot()).toBe(snapshot);
    source.reset();
    source.setScenario('ready');
    expect(source.getSnapshot().campaigns).toEqual([]);
  });
});
