import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../../../db/client';
import { createCampaignRepository } from './campaign.repository';
import { createCampaignAgentRunRepository, type CampaignAgentRunRepository, type OpenCampaignAgentRun } from './campaignAgentRuns.repository';

const T0 = '2026-12-02T10:00:00.000Z';
const T1 = '2026-12-02T10:05:00.000Z';

let client: DatabaseClient;
let runs: CampaignAgentRunRepository;

beforeEach(() => {
  client = createDatabaseClient(':memory:');
  for (const org of ['org_a', 'org_b']) {
    client.raw.exec(`INSERT INTO organizations (id, name, created_at, updated_at) VALUES ('${org}', '${org}', '${T0}', '${T0}')`);
  }
  runs = createCampaignAgentRunRepository(client);
});
afterEach(() => client.close());

const base = (overrides: Partial<OpenCampaignAgentRun> = {}): OpenCampaignAgentRun => ({
  orgId: 'org_a',
  campaignId: 'camp_1',
  parentRunId: null,
  agent: 'red-lead',
  workerId: 'w_1',
  modelId: 'mock',
  effort: null,
  playbookId: null,
  startedAt: T0,
  ...overrides,
});

const result = { steps: 2, inputTokens: 10, outputTokens: 5, estimatedUsd: null, stopReason: 'finished', summary: 'ok', finishedAt: T1 };

describe('campaign agent runs — open/close ledger', () => {
  it('never overwrites a run that is already closed', async () => {
    const run = await runs.open(base());
    await runs.close('org_a', run.id, result);

    await expect(runs.close('org_a', run.id, { ...result, stopReason: 'error' })).rejects.toThrow(/not open/);
    expect((await runs.listByCampaign('org_a', 'camp_1'))[0]?.stopReason).toBe('finished');
  });

  it('never closes a run of another organization', async () => {
    const run = await runs.open(base());

    await expect(runs.close('org_b', run.id, result)).rejects.toThrow(/not open/);
    expect((await runs.listByCampaign('org_a', 'camp_1'))[0]?.finishedAt).toBeNull();
  });

  it('sweeps only open runs of the given campaign and org as interrupted', async () => {
    const closed = await runs.open(base());
    await runs.close('org_a', closed.id, result);
    await runs.open(base({ agent: 'authz-prober', parentRunId: closed.id }));
    await runs.open(base({ campaignId: 'camp_2' }));
    await runs.open(base({ orgId: 'org_b' }));

    expect(await runs.closeOpenForCampaign('org_a', 'camp_1', T1)).toBe(1);

    const camp1 = await runs.listByCampaign('org_a', 'camp_1');
    expect(camp1.find((r) => r.id === closed.id)?.stopReason).toBe('finished');
    expect(camp1.find((r) => r.agent === 'authz-prober')).toMatchObject({ stopReason: 'interrupted', finishedAt: T1 });
    expect((await runs.listByCampaign('org_a', 'camp_2'))[0]?.finishedAt).toBeNull();
    expect((await runs.listByCampaign('org_b', 'camp_1'))[0]?.finishedAt).toBeNull();
  });

  it('startup sweep leaves no open run in any org', async () => {
    await runs.open(base());
    await runs.open(base({ orgId: 'org_b' }));

    expect(await runs.closeAllOpen(T1)).toBe(2);
    expect(await runs.closeAllOpen(T1)).toBe(0);
  });

  it('does not count open runs in agent cost totals', async () => {
    const run = await runs.open(base());
    expect(await runs.costsByAgent('org_a')).toEqual([]);

    await runs.close('org_a', run.id, result);
    expect(await runs.costsByAgent('org_a')).toEqual([expect.objectContaining({ runs: 1, inputTokens: 10, outputTokens: 5 })]);
  });

  it('closes every open run when the campaign reaches a terminal status', async () => {
    const campaigns = createCampaignRepository(client);
    const campaign = await campaigns.create({
      orgId: 'org_a',
      targetId: 't_1',
      kind: 'audit',
      accountableHumanId: 'human_1',
      sessionId: 'session_1',
      applicablePlaybooks: [],
      nowIso: T0,
    });
    await runs.open(base({ campaignId: campaign.id }));

    await campaigns.update('org_a', campaign.id, { status: 'running' }, T0);
    expect((await runs.listByCampaign('org_a', campaign.id))[0]?.finishedAt).toBeNull();

    await campaigns.update('org_a', campaign.id, { status: 'failed', closedAt: T1 }, T1);
    expect((await runs.listByCampaign('org_a', campaign.id))[0]).toMatchObject({ stopReason: 'interrupted', finishedAt: T1 });
  });
});
