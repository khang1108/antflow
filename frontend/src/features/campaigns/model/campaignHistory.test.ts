import { describe, expect, it } from 'vitest';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createAdvisorySample } from '../data/campaignAdvisoryDemo';
import { filterCampaignHistory } from './campaignHistory';
import { resolveCampaignLinks } from './campaignNavigation';
import { campaignWorkspaceReducer as reduce, INITIAL_CAMPAIGN_WORKSPACE as initial } from './campaignWorkspace';

describe('History filtering and scoped destinations', () => {
  it('filters source/classification/lifecycle locally without changing source or replay selection', () => {
    const cancelled = createAdvisorySample(DEMO_CAMPAIGNS[0], 'cancelled', 'demo-cancelled');
    const records = [...DEMO_CAMPAIGNS, cancelled];
    const before = JSON.stringify(records);
    expect(filterCampaignHistory(records, { source: 'Advisory', outcome: 'present_not_reachable' }).map((record) => record.id)).toEqual(['demo-vex']);
    expect(filterCampaignHistory(records, { source: 'Advisory', outcome: 'Cancelled' }).map((record) => record.id)).toEqual(['demo-cancelled']);
    const state = { ...initial, campaignId: 'demo-audit', cursor: 2 };
    expect(reduce(state, { type: 'filter-history', filter: { source: 'Advisory' } })).toMatchObject({ campaignId: 'demo-audit', cursor: 2, historyFilter: { source: 'Advisory', outcome: 'All' } });
    expect(JSON.stringify(records)).toBe(before);
  });

  it('never enables a guessed/foreign/demo destination or reveals future Incident links', () => {
    const record = { ...DEMO_CAMPAIGNS[0], scope: { orgId: 'test-org', targetId: 'test-target' }, links: { recordedAt: 6, incidentIds: ['test-incident', 'foreign-incident'] } };
    const context = { mode: 'connected' as const, orgId: 'test-org', targetIds: ['test-target'], incidents: [{ id: 'test-incident', orgId: 'test-org', targetId: 'test-target' }, { id: 'foreign-incident', orgId: 'foreign-org', targetId: 'test-target' }] };
    expect(resolveCampaignLinks(record, 5, context).incidentIds).toEqual([]);
    expect(resolveCampaignLinks(record, 6, context).incidentIds).toEqual(['test-incident']);
    expect(resolveCampaignLinks(record, 6, { ...context, mode: 'demo' }).targetId).toBeNull();
    expect(resolveCampaignLinks(record, 6, { ...context, orgId: 'foreign-org' }).targetId).toBeNull();
    expect(resolveCampaignLinks(record, 6, { ...context, targetIds: [] }).targetId).toBeNull();
  });
});
