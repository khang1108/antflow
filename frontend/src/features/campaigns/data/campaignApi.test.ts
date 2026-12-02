import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CampaignCandidateCard, CampaignStatusBadge, RedTeamCampaignDetail, WorkerAgentCatalog } from '../components/RedTeamCampaignDetail';
import { CampaignListTable } from '../components/CampaignsPage';
import { NAV_ITEMS } from '@/app/navigation';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { incidentStatusSchema } from '@contracts/index';
import { StatusPill } from '@/shared/ui/StatusPill';
import { getAllowedIncidentTransitions } from '@/domain/state-machines/transitions';
import { createRedTeamPreview } from './redTeamPreview';
import { CampaignPreview } from '../components/CampaignPreview';
import type { HttpClient } from '@/shared/api/httpClient';
import { createCampaignReadApi } from './campaignApi';
import { campaignDetailReadSchema, campaignReadSchema } from '../model/campaignReadModel';
import { campaignAgents, campaignCoverage, campaignPrincipals, parseAgentDigest } from '../model/redTeamView';

export const readCampaignFixture = {
  id: 'campaign-1', orgId: 'org-1', targetId: 'target-1', sessionId: 'session-1', kind: 'audit' as const,
  status: 'closed_inconclusive' as const, budgetStepsUsed: 25, budgetStepsMax: 400,
  createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:02:00.000Z', closedAt: '2026-11-30T10:02:00.000Z',
  playbookRuns: [{ playbookId: 'api1-bola', playbookVersion: 1, status: 'done' as const, cellsGenerated: 2, cellsRun: 1, cellResults: [{ cellId: 'c1', outcome: 'blocked' as const, agent: 'authz-prober', evidence: 'No authenticated principal available.', candidateId: null, recordedAt: '2026-11-30T10:01:00.000Z' }] }],
};
export const readDetailFixture = {
  campaign: readCampaignFixture,
  entries: [{ id: 'entry-1', campaignId: 'campaign-1', authorAgent: 'red-lead', kind: 'note' as const, body: 'Agent run: authz-prober (model-1) — 3 step(s), stopped: finished, tokens 123 in / 45 out.\nTool calls: read_file_slice×2.\nSummary: registered {{principal:test_user}}.', relatedPlaybookId: 'api1-bola', createdAt: '2026-11-30T10:01:00.000Z' }],
  candidates: [{ id: 'candidate-1', campaignId: 'campaign-1', playbookId: 'api1-bola', submittedByAgent: 'authz-prober', title: 'Cross-user access', vulnClass: 'BOLA', severity: 'HIGH' as const, confidence: 'lower' as const, status: 'submitted' as const, rejectionReason: null, incidentId: null, submittedAt: '2026-11-30T10:01:00.000Z', resolvedAt: null, controls: [{ id: 'owner', description: 'Use the legitimate owner', derivation: 'owner_principal' as const }] }],
};
function httpWith(get: HttpClient['get']): HttpClient {
  return { get, post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() };
}

describe('Red Team v2 screen contracts', () => {
  it('previews the new four-tab layout with isolated, explicitly synthetic outcomes', () => {
    const before = useWorkforceStore.getState().campaignNavIntent;
    const samples = createRedTeamPreview();
    expect(samples.map((sample) => sample.campaign.status)).toEqual(['closed_confirmed', 'closed_inconclusive', 'closed_clean']);
    expect(samples.every((sample) => sample.campaign.orgId === 'synthetic-preview-only')).toBe(true);
    const html = renderToStaticMarkup(createElement(CampaignPreview, { onClose: vi.fn() }));
    for (const label of ['Synthetic preview', 'not connected', 'rt-tab-summary', 'rt-tab-agents', 'rt-tab-coverage', 'rt-tab-evidence', 'Back to real campaigns']) expect(html).toContain(label);
    expect(html).not.toContain('Read-only · polled data');
    expect(useWorkforceStore.getState().campaignNavIntent).toBe(before);
  });
  it('places Campaigns immediately before Incidents in the main navigation', () => {
    expect(NAV_ITEMS.findIndex((item) => item.id === 'campaigns')).toBe(NAV_ITEMS.findIndex((item) => item.id === 'incidents') - 1);
  });
  it('accepts inconclusive incident results as amber terminal states, not resolved', () => {
    expect(incidentStatusSchema.parse('inconclusive')).toBe('inconclusive');
    expect(getAllowedIncidentTransitions('inconclusive')).toEqual([]);
    const html = renderToStaticMarkup(createElement(StatusPill, { status: 'inconclusive' }));
    expect(html).toContain('Inconclusive');
    expect(html).toContain('text-amber-300');
    expect(html).not.toContain('text-emerald-300');
  });
  it('never styles inconclusive as clean', () => {
    const inconclusive = renderToStaticMarkup(createElement(CampaignStatusBadge, { status: 'closed_inconclusive' }));
    const clean = renderToStaticMarkup(createElement(CampaignStatusBadge, { status: 'closed_clean' }));
    expect(inconclusive).toContain('data-tone="warning"');
    expect(inconclusive).not.toContain('data-tone="clean"');
    expect(clean).toContain('Clean within tested scope');
  });
  it('shows recorded/blocked coverage without implying a safety percentage', () => {
    const campaign = campaignReadSchema.parse(readCampaignFixture);
    const html = renderToStaticMarkup(createElement(CampaignListTable, { campaigns: [campaign], index: { targets: [{ targetId: 'target-1', displayName: 'Service One' }], campaigns: [campaign], unavailableTargets: [] }, onOpen: vi.fn() }));
    expect(html).toContain('Service One');
    expect(html).toContain('1 / 2');
    expect(html).toContain('1');
    expect(html).not.toContain('100%');
    expect(html).not.toContain('0 confirmed');
  });
  it('renders all four perspectives, placeholders and explicit runtime-data gaps', () => {
    const detail = campaignDetailReadSchema.parse(readDetailFixture);
    const html = renderToStaticMarkup(createElement(RedTeamCampaignDetail, {
      detail, targets: [], workers: [], fetchedAt: null, error: null, initialTab: 'agents',
      onBack: vi.fn(), onRefresh: vi.fn(), onWorker: vi.fn(), onIncident: vi.fn(), onTarget: vi.fn(), onSignals: vi.fn(),
    }));
    for (const label of ['Summary', 'Agents', 'Coverage', 'Findings &amp; Evidence', 'Activity &amp; Blackboard', 'authz-prober', 'Red Team Operator', 'not a live spawn tree', 'Last recorded run']) expect(html).toContain(label);
    expect(html).not.toContain('Running · authz-prober');
  });
  it('does not invent per-control passes from a confirmed candidate status', () => {
    const candidate = campaignDetailReadSchema.parse(readDetailFixture).candidates[0]!;
    const html = renderToStaticMarkup(createElement(CampaignCandidateCard, { candidate: { ...candidate, status: 'confirmed', incidentId: 'incident-1' }, onIncident: vi.fn() }));
    expect(html).toContain('Recorded confirmation');
    expect(html).toContain('Open Incident');
    expect(html).toContain('Not supplied');
    expect(html).not.toContain('PASS');
    expect(html).not.toContain('>200<');
    expect(html).not.toContain('HTTP 200');
  });
  it('keeps agent definitions and persistent worker IDs separate', () => {
    const html = renderToStaticMarkup(createElement(WorkerAgentCatalog, { role: 'Red Team Operator' }));
    expect(html).toContain('authz-prober');
    expect(html).toContain('not a list of active sessions');
    expect(html).not.toContain('patch-author');
    const previous = useWorkforceStore.getState().campaignNavIntent;
    useWorkforceStore.getState().openCampaign({ campaignId: 'campaign-1', targetId: 'target-1' });
    expect(useWorkforceStore.getState()).toMatchObject({ route: 'campaigns', campaignNavIntent: { campaignId: 'campaign-1', targetId: 'target-1' } });
    useWorkforceStore.setState({ campaignNavIntent: previous, route: 'office' });
  });
});

describe('Red Team v2 read contract', () => {
  it('strips execution secrets and scripts from the presentation model', () => {
    const parsed = campaignDetailReadSchema.parse({ ...readDetailFixture, candidates: readDetailFixture.candidates.map((candidate) => ({ ...candidate, exploit: { headers: { authorization: 'secret-value' } }, oracle: { script: 'private-source' } })) });
    expect(JSON.stringify(parsed)).not.toContain('secret-value');
    expect(JSON.stringify(parsed)).not.toContain('private-source');
  });
  it('rejects unknown lifecycle states and cross-campaign entries', () => {
    expect(() => campaignReadSchema.parse({ ...readCampaignFixture, status: 'completed' })).toThrow();
    expect(() => campaignDetailReadSchema.parse({ ...readDetailFixture, entries: [{ ...readDetailFixture.entries[0], campaignId: 'other' }] })).toThrow();
  });
  it('rejects a clean label paired with blocked/missing cells, and accepts a rejected-candidate outcome', () => {
    expect(() => campaignReadSchema.parse({ ...readCampaignFixture, status: 'closed_clean' })).toThrow('Clean result conflicts');
    const run = readCampaignFixture.playbookRuns[0]!;
    expect(() => campaignReadSchema.parse({ ...readCampaignFixture, status: 'closed_clean', playbookRuns: [{ ...run, cellsGenerated: 1, cellResults: [{ ...run.cellResults[0], outcome: 'candidate_submitted', candidateId: 'rejected-candidate' }] }] })).not.toThrow();
  });
  it('does not invent coverage from status or consumed budget', () => {
    const campaign = campaignReadSchema.parse(readCampaignFixture);
    expect(campaignCoverage(campaign)).toMatchObject({ recorded: 1, generated: 2, blocked: 1, negative: 0 });
    expect(campaignCoverage({ ...campaign, status: 'closed_clean', budgetStepsUsed: 400 })).toEqual(campaignCoverage(campaign));
  });
  it('attributes a completed run digest to its named agent without claiming runtime ownership', () => {
    const detail = campaignDetailReadSchema.parse(readDetailFixture);
    expect(parseAgentDigest(detail.entries[0]!)).toMatchObject({ agent: 'authz-prober', model: 'model-1', steps: 3, inputTokens: 123, outputTokens: 45 });
    const agent = campaignAgents(detail).find((item) => item.name === 'authz-prober');
    expect(agent?.definition?.owner).toBe('Red Team Operator');
    expect(agent?.digests).toHaveLength(1);
    expect(agent).not.toHaveProperty('workerId');
    expect(agent).not.toHaveProperty('running');
    expect(campaignPrincipals(detail.entries)).toEqual(['{{principal:test_user}}']);
  });
  it('fetches campaigns in a single list request and checks tenant scope', async () => {
    const get = vi.fn().mockImplementation(async (path: string) => {
      if (path === '/security/targets') return { targets: [{ targetId: 'target-1', displayName: 'One' }, { targetId: 'target-2', displayName: 'Two' }] };
      if (path === '/security/campaigns') return { campaigns: [readCampaignFixture] };
      throw new Error(`Unexpected path: ${path}`);
    });
    const api = createCampaignReadApi(httpWith(get));
    const index = await api.list('org-1');
    expect(index.campaigns).toHaveLength(1);
    expect(get).toHaveBeenCalledWith('/security/campaigns', { signal: undefined });
    const foreign = await api.list('another-org');
    expect(foreign.campaigns).toEqual([]);
    expect(get).not.toHaveBeenCalledWith(expect.stringContaining('/api/v1/api/v1'), expect.anything());
  });
  it('encodes IDs and rejects a detail returned for a different tenant or ID', async () => {
    const get = vi.fn().mockResolvedValue(readDetailFixture);
    const api = createCampaignReadApi(httpWith(get));
    await expect(api.detail('org-1', 'campaign-1')).resolves.toMatchObject({ campaign: { id: 'campaign-1' } });
    await expect(api.detail('other', 'campaign-1')).rejects.toThrow('scope mismatch');
    await expect(api.detail('org-1', '../other')).rejects.toThrow('scope mismatch');
    expect(get).toHaveBeenCalledWith('/security/campaigns/..%2Fother', { signal: undefined });
  });
  it('cancels before starting list requests when signal is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const get = vi.fn().mockResolvedValue({ targets: [], campaigns: [] });
    await expect(createCampaignReadApi(httpWith(get)).list('org-1', controller.signal)).rejects.toThrow('cancelled');
    expect(get).not.toHaveBeenCalled();
  });
  it('parses develop detail payloads containing human_hint, agentRuns, judgeSessions and stoppedAgents', () => {
    const parsed = campaignDetailReadSchema.parse({
      ...readDetailFixture,
      campaign: { ...readCampaignFixture, systemId: 'sys-1', control: 'paused', stoppedAgents: ['authz-prober'] },
      entries: [
        ...readDetailFixture.entries,
        { id: 'entry-hint', campaignId: 'campaign-1', authorAgent: 'human', kind: 'human_hint', body: 'Check /admin/export', relatedPlaybookId: null, createdAt: '2026-11-30T10:03:00.000Z' },
      ],
      agentRuns: [{ id: 'run-1', agent: 'red-lead', status: 'completed' }],
      judgeSessions: { 'cand-1': [{ session: { id: 'js-1', verdict: 'confirmed' }, citedRequests: [] }] },
      principals: [{ name: 'test_user' }],
      hypotheses: [{ id: 'hyp-1' }],
    });
    expect(parsed.campaign.stoppedAgents).toEqual(['authz-prober']);
    expect(parsed.entries.some((e) => e.kind === 'human_hint')).toBe(true);
    expect(parsed.agentRuns).toHaveLength(1);
    expect(parsed.judgeSessions?.['cand-1']).toHaveLength(1);
  });
});
