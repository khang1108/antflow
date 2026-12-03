import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../../../db/client';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { createCampaignAgentRunRepository } from './campaignAgentRuns.repository';
import { createCampaignToolCallRepository, MAX_TOOL_EXCERPT_CHARS, type CampaignToolCallRepository } from './campaignToolCalls.repository';

const T0 = '2026-12-02T10:00:00.000Z';
const SECRET = 'sk-live-0123456789abcdef';

let client: DatabaseClient;
let calls: CampaignToolCallRepository;
let runId: string;

beforeEach(async () => {
  client = createDatabaseClient(':memory:');
  for (const org of ['org_a', 'org_b']) {
    client.raw.exec(`INSERT INTO organizations (id, name, created_at, updated_at) VALUES ('${org}', '${org}', '${T0}', '${T0}')`);
  }
  calls = createCampaignToolCallRepository(client);
  const run = await createCampaignAgentRunRepository(client).open({
    orgId: 'org_a', campaignId: 'camp_1', parentRunId: null, agent: 'idor-hunter', team: 'red', modelId: 'mock', effort: null, playbookId: null, startedAt: T0,
  });
  runId = run.id;
});
afterEach(() => client.close());

const redactor = createSecretRedactor([SECRET]);
const sanitize = <T,>(value: T): T => redactor.redactObject(value);

describe('campaign tool calls — stored trace', () => {
  it('stores only sanitized excerpts: a secret in the input, the output or an error never reaches the table', async () => {
    await calls.append({
      orgId: 'org_a', campaignId: 'camp_1', runId, step: 1, recordedAt: T0, sanitize,
      calls: [
        { toolName: 'probe_http', input: { headers: { authorization: `Bearer ${SECRET}` } }, output: { body: `token=${SECRET}` }, isError: false },
        { toolName: 'probe_http', input: {}, output: new Error(`refused with ${SECRET}`), isError: true },
      ],
    });
    const raw = client.raw.prepare('SELECT input_excerpt, output_excerpt FROM campaign_tool_calls').all() as Array<Record<string, string>>;
    expect(raw).toHaveLength(2);
    for (const row of raw) expect(JSON.stringify(row)).not.toContain(SECRET);
    const listed = await calls.listByRun('org_a', 'camp_1', runId);
    expect(listed.map((call) => [call.step, call.seq, call.isError])).toEqual([[1, 0, false], [1, 1, true]]);
    expect(listed[1]!.outputExcerpt).toContain('refused with');
  });

  it('truncates a large output to the excerpt cap', async () => {
    await calls.append({
      orgId: 'org_a', campaignId: 'camp_1', runId, step: 2, recordedAt: T0, sanitize,
      calls: [{ toolName: 'read_file', input: { path: 'a' }, output: 'x'.repeat(50_000), isError: false }],
    });
    const [call] = await calls.listByRun('org_a', 'camp_1', runId);
    expect(call!.outputExcerpt.length).toBeLessThanOrEqual(MAX_TOOL_EXCERPT_CHARS);
    expect(call!.outputExcerpt).toMatch(/truncated\)$/);
  });

  it('never lists a run through another organization or another campaign', async () => {
    await calls.append({
      orgId: 'org_a', campaignId: 'camp_1', runId, step: 1, recordedAt: T0, sanitize,
      calls: [{ toolName: 'probe_http', input: {}, output: {}, isError: false }],
    });
    expect(await calls.listByRun('org_b', 'camp_1', runId)).toEqual([]);
    expect(await calls.listByRun('org_a', 'camp_2', runId)).toEqual([]);
    expect(await calls.listByRun('org_a', 'camp_1', runId)).toHaveLength(1);
  });
});
