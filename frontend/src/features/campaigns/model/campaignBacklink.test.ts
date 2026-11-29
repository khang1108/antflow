import { describe, expect, it } from 'vitest';
import { resolveIncidentCampaign } from './campaignBacklink';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';

describe('exact authorized Incident back-link', () => {
  it('rejects missing/foreign/unretained references and never defaults to a sample', () => {
    const reference = { campaignId: 'campaign-a', incidentId: 'incident-a', orgId: 'org-a', targetId: 'target-a' };
    const context = { mode: 'connected' as const, orgId: 'org-a', targetIds: ['target-a'], incidents: [{ id: 'incident-a', orgId: 'org-a', targetId: 'target-a' }] };
    const record = { ...DEMO_CAMPAIGNS[0], id: 'campaign-a', scope: { orgId: 'org-a', targetId: 'target-a' }, links: { recordedAt: 0, incidentIds: ['incident-a'] } };
    expect(resolveIncidentCampaign(reference, [record], context).campaignId).toBe('campaign-a');
    expect(resolveIncidentCampaign({ ...reference, orgId: 'foreign' }, [record], context).campaignId).toBeNull();
    expect(resolveIncidentCampaign(reference, [], context).campaignId).toBeNull();
    expect(resolveIncidentCampaign(undefined, DEMO_CAMPAIGNS).campaignId).toBeNull();
    expect(resolveIncidentCampaign(reference, [record], { ...context, mode: 'demo' }).campaignId).toBeNull();
  });
});
