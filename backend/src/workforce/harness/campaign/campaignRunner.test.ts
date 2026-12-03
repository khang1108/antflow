import { afterEach, describe, expect, it } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { tool } from 'ai';
import { z } from 'zod';
import { createDatabaseClient, type DatabaseClient } from '../../../db/client';
import type { SecurityCodeGraph } from '../../../engine/code-graph/types';
import type { JudgeVerdict } from '../../../contracts/judge';
import { loadAllAgentDefinitions } from '../definitions/agents';
import { loadAllPlaybookDefinitions } from '../definitions/playbooks';
import { createCampaignBlackboardRepository } from './campaignBlackboard';
import { PrincipalRegistry, resolveTestPrincipals } from '../principals';
import { createCampaignRepository } from './campaign.repository';
import { createCampaignAgentRunRepository } from './campaignAgentRuns.repository';
import { runRedCampaign, type RunRedCampaignDeps } from './campaignRunner';

const NOW = new Date('2026-11-29T10:00:00.000Z');
const ORG = 'org_1';

function call(toolName: string, input: unknown, id: string): LanguageModelV3GenerateResult {
  return {
    content: [{ type: 'tool-call', toolCallId: id, toolName, input: JSON.stringify(input) }],
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    },
    warnings: [],
  };
}

const graph: SecurityCodeGraph = {
  artifact: {} as SecurityCodeGraph['artifact'],
  externalCalls: [],
  nodes: [
    {
      id: 'route_statement',
      label: 'GET /merchants/:merchantId/statements/:txId',
      kind: 'entry_http',
      sourceFile: 'src/routes/merchants.ts',
      line: 14,
      metadata: { routePath: '/merchants/:merchantId/statements/:txId', httpMethod: 'GET' },
    },
  ],
  edges: [{ source: 'route_statement', target: 'mw:requireAuth', relation: 'guarded_by', confidence: 'EXTRACTED' }],
};

const declaredPrincipals = resolveTestPrincipals(
  {
    testPrincipals: [
      { name: 'merchant_a', description: 'Merchant A', headersFromEnv: { Authorization: 'TOKEN_A' }, ownedObjects: ['tx-statement-a-1'] },
      { name: 'merchant_b', description: 'Merchant B', headersFromEnv: { Authorization: 'TOKEN_B' }, ownedObjects: ['tx-statement-b-1'] },
    ],
  },
  { TOKEN_A: 'Bearer a', TOKEN_B: 'Bearer b' },
);
const principals = new PrincipalRegistry(declaredPrincipals, {}, () => new Date('2026-01-01T00:00:00.000Z'));

const exploit = {
  id: 'bola-1',
  description: 'merchant_a reads merchant_b statement',
  requests: [{ method: 'GET', path: '/merchants/merchant-b/statements/tx-statement-b-1', headers: { Authorization: '{{principal:merchant_a}}' } }],
};
const impactCheck = {
  combinator: 'all',
  probes: [],
  responseProbes: [{ requestIndex: 0, jsonPath: '$.merchantId', op: 'eq', value: 'merchant-b' }],
};

/** Security tools whose sandbox answers every probed request with `probeStatus`. */
const stubSecurityTools = (probeStatus: number) => ({
  query_code_graph: tool({ description: 'stub', inputSchema: z.object({}).passthrough(), execute: async () => ({ ok: true }) }),
  read_file_slice: tool({ description: 'stub', inputSchema: z.object({}).passthrough(), execute: async () => ({ ok: true }) }),
  sandbox_http_probe: tool({
    description: 'stub',
    inputSchema: z.object({ requests: z.array(z.object({ method: z.string(), path: z.string() }).passthrough()) }).passthrough(),
    execute: async (input) => ({
      ok: true,
      healthAliveAfter: true,
      responses: input.requests.map((_r, index) => ({ index, status: probeStatus, bodyPreview: '' })),
    }),
  }),
});

const RECON_AGENTS = new Set(['red-lead', 'surface-mapper', 'threat-modeler']);

let client: DatabaseClient | undefined;
afterEach(() => client?.close());

function setup(options: {
  reconModel: MockLanguageModelV3;
  redModel: MockLanguageModelV3;
  verdict: () => JudgeVerdict;
  probeStatus?: number;
}) {
  client = createDatabaseClient(':memory:');
  client.raw.exec(`INSERT INTO organizations (id, name, created_at, updated_at) VALUES ('${ORG}', 'Org', '${NOW.toISOString()}', '${NOW.toISOString()}')`);
  const judged: string[] = [];
  const deps: RunRedCampaignDeps = {
    campaigns: createCampaignRepository(client),
    blackboard: createCampaignBlackboardRepository(client),
    agents: loadAllAgentDefinitions(),
    playbooks: loadAllPlaybookDefinitions(),
    clock: { now: () => NOW },
    // The planning agents run on the "recon" model; every hunter runs on the "red" model.
    resolveAgentModel: async (_orgId, agent) => ({
      model: RECON_AGENTS.has(agent.name) ? options.reconModel : options.redModel,
      providerConfigId: 'cfg_mock',
      provider: 'bedrock',
      modelId: 'mock',
      callSettings: {},
    }),
    securityToolsFor: () => stubSecurityTools(options.probeStatus ?? 200),
    judgeCandidate: async (candidate) => {
      judged.push(candidate.id);
      return { sessionId: `js_${candidate.id}`, verdict: options.verdict(), reasoning: 'stub' };
    },
  };
  const input = {
    ctx: { orgId: ORG, actorId: 'system', correlationId: 'corr' },
    targetId: 'finledger-pay',
    kind: 'audit' as const,
    accountableHumanId: 'human_1',
    sessionId: 'session_1',
    codeGraph: graph,
    principals,
    brief: 'test',
  };
  return { deps, input, judged };
}

/** A model that replays the same script on every agent run (the orchestrator may re-run a hunter). */
function scripted(steps: LanguageModelV3GenerateResult[]): MockLanguageModelV3 {
  let i = 0;
  return new MockLanguageModelV3({ doGenerate: async () => steps[i++ % steps.length]! });
}

/** red-lead finishes without spawning anything — it "skips" the applicable playbook. */
const skippingLead = () => new MockLanguageModelV3({ doGenerate: [call('finish_task', { summary: 'nothing to do' }, 'l1')] });
/** The hunter submits one candidate, then finishes. */
const submittingHunter = () =>
  scripted([
      call(
        'submit_candidate',
        { playbookId: 'api1-bola', title: 'Statement BOLA', vulnClass: 'bola', severity: 'HIGH', exploit, impactCheck, ownerPrincipal: 'merchant_b' },
        'h1',
      ),
      call('finish_task', { summary: 'submitted' }, 'h2'),
  ]);
/** api1-bola on one route expands to 3 principals x 2 objects. */
const BOLA_CELLS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'];
/** The hunter probes the route once, records every cell as `outcome`, then finishes. */
const recordingHunter = (outcome: string) =>
  scripted([
      // One request per cell context: anonymous, the owner, and a foreign principal (review F4).
      call(
        'sandbox_http_probe',
        {
          requests: [
            { method: 'GET', path: '/merchants/merchant-b/statements/tx-statement-b-1' },
            { method: 'GET', path: '/merchants/merchant-b/statements/tx-statement-b-1', headers: { Authorization: '{{principal:merchant_b}}' } },
            { method: 'GET', path: '/merchants/merchant-b/statements/tx-statement-b-1', headers: { Authorization: '{{principal:merchant_a}}' } },
          ],
        },
        'p1',
      ),
      ...BOLA_CELLS.map((cellId, i) =>
        call('record_cell_result', { playbookId: 'api1-bola', cellId, outcome, evidence: 'GET the foreign statement' }, `r${i}`),
      ),
      call('finish_task', { summary: 'covered' }, 'h9'),
  ]);
const rejectAll = (): JudgeVerdict => 'rejected';

describe('runRedCampaign — §3.1 mandatory coverage and Arbiter-only confirmation', () => {
  it('runs an applicable playbook red-lead skipped, and confirms only through the Arbiter', async () => {
    const { deps, input, judged } = setup({
      reconModel: skippingLead(),
      redModel: submittingHunter(),
      verdict: () => 'confirmed',
    });

    const result = await runRedCampaign(deps, input);

    expect(judged).toEqual(result.candidates.map((c) => c.id));
    expect(result.campaign.status).toBe('closed_confirmed');
    expect(result.confirmed[0]?.candidate.controls.map((c) => c.derivation)).toEqual(['owner_principal', 'anonymous_principal']);
    const entries = await deps.blackboard.listEntries(ORG, result.campaign.id);
    expect(entries.some((e) => e.kind === 'escalation' && /api1-bola is not fully covered/.test(e.body))).toBe(true);
  });

  it('closes clean only once every cell has a result backed by a request past authentication', async () => {
    const { deps, input } = setup({ reconModel: skippingLead(), redModel: recordingHunter('probed_negative'), verdict: rejectAll });

    const result = await runRedCampaign(deps, input);

    expect(result.campaign.status).toBe('closed_clean');
    expect(result.campaign.playbookRuns[0]).toEqual(expect.objectContaining({ status: 'done', cellsRun: 6 }));
  });

  it('is inconclusive, never clean, when the hunter finishes without recording its cells', async () => {
    const { deps, input } = setup({ reconModel: skippingLead(), redModel: submittingHunter(), verdict: rejectAll });

    const result = await runRedCampaign(deps, input);

    expect(result.candidates[0]?.status).toBe('rejected');
    expect(result.campaign.status).toBe('closed_inconclusive');
    expect(result.summary).toMatch(/api1-bola 0\/6/);
  });

  it('refuses probed_negative on a route whose every request was rejected by authentication', async () => {
    const { deps, input } = setup({ reconModel: skippingLead(), redModel: recordingHunter('probed_negative'), verdict: rejectAll, probeStatus: 401 });

    const result = await runRedCampaign(deps, input);

    expect(result.campaign.status).toBe('closed_inconclusive');
    expect(result.campaign.playbookRuns[0]?.cellResults).toEqual([]);
  });

  it('never closes clean on cells the attack could not get past authentication on', async () => {
    const blocked = setup({ reconModel: skippingLead(), redModel: recordingHunter('blocked'), verdict: rejectAll, probeStatus: 401 });
    const blockedResult = await runRedCampaign(blocked.deps, blocked.input);
    expect(blockedResult.campaign.playbookRuns[0]?.cellResults).toHaveLength(6);
    expect(blockedResult.campaign.status).toBe('closed_inconclusive');
    expect(blockedResult.summary).toMatch(/6 cell\(s\) were blocked/);

    const ruledOut = setup({ reconModel: skippingLead(), redModel: recordingHunter('not_applicable'), verdict: rejectAll, probeStatus: 401 });
    const ruledOutResult = await runRedCampaign(ruledOut.deps, ruledOut.input);
    expect(ruledOutResult.campaign.playbookRuns[0]?.cellResults).toEqual([]);
    expect(ruledOutResult.campaign.status).toBe('closed_inconclusive');
  });

  it('never closes clean while a candidate is unsettled by the judge (review F2)', async () => {
    const hunter = scripted([
      call(
        'submit_candidate',
        { playbookId: 'api1-bola', title: 'Statement BOLA', vulnClass: 'bola', severity: 'HIGH', exploit, impactCheck, ownerPrincipal: 'merchant_b' },
        's1',
      ),
      call(
        'sandbox_http_probe',
        {
          requests: [
            { method: 'GET', path: '/merchants/merchant-b/statements/tx-statement-b-1' },
            { method: 'GET', path: '/merchants/merchant-b/statements/tx-statement-b-1', headers: { Authorization: '{{principal:merchant_b}}' } },
            { method: 'GET', path: '/merchants/merchant-b/statements/tx-statement-b-1', headers: { Authorization: '{{principal:merchant_a}}' } },
          ],
        },
        'p1',
      ),
      ...BOLA_CELLS.map((cellId, i) =>
        call('record_cell_result', { playbookId: 'api1-bola', cellId, outcome: 'probed_negative', evidence: 'probed' }, `r${i}`),
      ),
      call('finish_task', { summary: 'covered' }, 'h9'),
    ]);
    const { deps, input } = setup({ reconModel: skippingLead(), redModel: hunter, verdict: () => 'needs_more_evidence' });

    const result = await runRedCampaign(deps, input);

    expect(result.campaign.playbookRuns[0]?.status).toBe('done');
    expect(result.candidates[0]?.status).toBe('needs_more_evidence');
    expect(result.campaign.status).toBe('closed_inconclusive');
    expect(result.summary).toMatch(/unresolved/);
  });

  it('fails instead of closing clean when the playbook hunter errors', async () => {
    const { deps, input } = setup({
      reconModel: skippingLead(),
      redModel: new MockLanguageModelV3({
        doGenerate: async () => {
          throw new Error('provider unavailable');
        },
      }),
      verdict: rejectAll,
    });

    const result = await runRedCampaign(deps, input);

    expect(result.campaign.status).toBe('failed');
    expect(result.summary).toMatch(/Hunter failed: authz-prober on api1-bola: provider unavailable/);
  });
});

/** Routes each agent run to its own script by the agent's system prompt (`You are <name>.`). */
function byAgent(scripts: Record<string, LanguageModelV3GenerateResult[]>, fallback: LanguageModelV3GenerateResult[]): MockLanguageModelV3 {
  const counters = new Map<string, number>();
  return new MockLanguageModelV3({
    doGenerate: async (options) => {
      const system = options.prompt.find((m) => m.role === 'system');
      const text = typeof system?.content === 'string' ? system.content : '';
      const name = Object.keys(scripts).find((agent) => text.startsWith(`You are ${agent}.`) || text.startsWith(`You are ${agent},`));
      const steps = name ? scripts[name]! : fallback;
      const key = name ?? '*';
      const i = counters.get(key) ?? 0;
      counters.set(key, i + 1);
      return steps[i % steps.length]!;
    },
  });
}

describe('runRedCampaign — one shared step budget (review F3)', () => {
  it('never lets a parent and its spawned children spend more than the campaign budget', async () => {
    const probeForever = () =>
      scripted([call('sandbox_http_probe', { requests: [{ method: 'GET', path: '/merchants/m/statements/t' }] }, 'p')]);
    const { deps, input } = setup({
      reconModel: byAgent(
        {
          'red-lead': [
            call('spawn_agent', { agent: 'authz-prober', task: 'cover api1-bola', playbookId: 'api1-bola' }, 's1'),
            call('spawn_agent', { agent: 'authz-prober', task: 'again', playbookId: 'api1-bola' }, 's2'),
            call('finish_task', { summary: 'done' }, 's3'),
          ],
        },
        [call('finish_task', { summary: 'nothing to do' }, 'l1')],
      ),
      redModel: probeForever(),
      verdict: rejectAll,
    });

    const result = await runRedCampaign(deps, { ...input, budgetStepsMax: 4 });

    expect(result.campaign.budgetStepsUsed).toBeLessThanOrEqual(4);
    expect(result.campaign.status).not.toBe('closed_clean');
  });
});

describe('runRedCampaign — open hunt (LLM-formed hypotheses)', () => {
  it('only accepts hypotheses on a route the code graph exposes, and never closes clean while one is unevidenced', async () => {
    const { deps, input } = setup({
      reconModel: byAgent(
        {
          'threat-modeler': [
            call('register_hypothesis', { route: 'POST /internal/debug', cwe: 'CWE-94', title: 'Eval sink', rationale: 'made up', files: [] }, 't1'),
            call(
              'register_hypothesis',
              { route: 'GET /merchants/m1/statements/t1', cwe: 'CWE-639', title: 'Statement owner check', rationale: 'txId not scoped to merchant', files: [] },
              't2',
            ),
            call('finish_task', { summary: 'one hypothesis' }, 't3'),
          ],
        },
        [call('finish_task', { summary: 'nothing to do' }, 'l1')],
      ),
      redModel: recordingHunter('probed_negative'),
      verdict: rejectAll,
    });

    const result = await runRedCampaign(deps, input);

    const openHunt = result.campaign.playbookRuns.find((r) => r.playbookId === 'open-hunt');
    expect(openHunt?.dynamicCells).toEqual([
      expect.objectContaining({ route: '/merchants/:merchantId/statements/:txId', cwe: 'CWE-639', by: 'threat-modeler' }),
    ]);
    // api1-bola is fully evidenced; the hypothesis no hunter evidenced keeps the campaign from closing clean.
    expect(result.campaign.playbookRuns.find((r) => r.playbookId === 'api1-bola')?.status).toBe('done');
    expect(result.campaign.status).toBe('closed_inconclusive');
    expect(result.scope).toBeDefined();
  });

  it('keeps every hypothesis a model registers in one step (parallel tool calls must not overwrite each other)', async () => {
    const hypothesis = (n: number) =>
      call(
        'register_hypothesis',
        { route: 'GET /merchants/m1/statements/t1', cwe: `CWE-${100 + n}`, title: `Hypothesis ${n}`, rationale: 'unchecked input', files: [] },
        `p${n}`,
      );
    const parallel: LanguageModelV3GenerateResult = {
      ...hypothesis(1),
      content: [1, 2, 3].flatMap((n) => hypothesis(n).content),
    };
    const { deps, input } = setup({
      reconModel: byAgent(
        { 'threat-modeler': [parallel, call('finish_task', { summary: 'three hypotheses' }, 'p9')] },
        [call('finish_task', { summary: 'nothing to do' }, 'l1')],
      ),
      redModel: recordingHunter('probed_negative'),
      verdict: rejectAll,
    });

    const result = await runRedCampaign(deps, input);

    const openHunt = result.campaign.playbookRuns.find((r) => r.playbookId === 'open-hunt');
    expect(openHunt?.dynamicCells?.map((c) => c.title)).toEqual(['Hypothesis 1', 'Hypothesis 2', 'Hypothesis 3']);
  });
});

describe('runRedCampaign — agent-run lineage (plan 2026-12-02 §3.4)', () => {
  /** Wires the real agent-run repository into the runner and returns it for assertions. */
  function withLedger(deps: RunRedCampaignDeps) {
    const runs = createCampaignAgentRunRepository(client!);
    deps.agentRunLedger = {
      open: async (run) => (await runs.open({ ...run, orgId: ORG })).id,
      close: async (runId, result) => void (await runs.close(ORG, runId, result)),
    };
    return runs;
  }

  it('opens a spawned sub-agent under the red-lead run', async () => {
    const { deps, input } = setup({
      reconModel: byAgent(
        {
          'red-lead': [
            call('spawn_agent', { agent: 'authz-prober', task: 'cover api1-bola', playbookId: 'api1-bola' }, 's1'),
            call('finish_task', { summary: 'done' }, 's2'),
          ],
        },
        [call('finish_task', { summary: 'nothing to do' }, 'l1')],
      ),
      redModel: recordingHunter('probed_negative'),
      verdict: rejectAll,
    });
    const runs = withLedger(deps);

    const result = await runRedCampaign(deps, input);

    const recorded = await runs.listByCampaign(ORG, result.campaign.id);
    const lead = recorded.find((r) => r.agent === 'red-lead');
    const spawned = recorded.find((r) => r.agent === 'authz-prober');
    expect(lead?.parentRunId).toBeNull();
    expect(spawned?.parentRunId).toBe(lead?.id);
    expect(recorded.every((r) => r.finishedAt !== null)).toBe(true);
  });

  it('hands every tool call to the tool-call ledger under its run, principal values masked', async () => {
    const { deps, input } = setup({
      reconModel: byAgent(
        {
          'red-lead': [
            call('spawn_agent', { agent: 'authz-prober', task: 'replay with Bearer a', playbookId: 'api1-bola' }, 's1'),
            call('finish_task', { summary: 'done' }, 's2'),
          ],
        },
        [call('finish_task', { summary: 'nothing to do' }, 'l1')],
      ),
      redModel: recordingHunter('probed_negative'),
      verdict: rejectAll,
    });
    const runs = withLedger(deps);
    const recordedCalls: Array<{ runId: string; step: number; toolName: string; input: unknown }> = [];
    deps.toolCallLedger = {
      record: async (event) => {
        for (const c of event.calls) recordedCalls.push({ runId: event.runId, step: event.step, toolName: c.toolName, input: c.input });
      },
    };

    const result = await runRedCampaign(deps, input);

    const lead = (await runs.listByCampaign(ORG, result.campaign.id)).find((r) => r.agent === 'red-lead');
    const leadCalls = recordedCalls.filter((c) => c.runId === lead?.id);
    expect(leadCalls.map((c) => [c.step, c.toolName])).toEqual([[1, 'spawn_agent'], [2, 'finish_task']]);
    expect(JSON.stringify(leadCalls[0]!.input)).toContain('{{principal:merchant_a}}');
    expect(JSON.stringify(recordedCalls)).not.toContain('with Bearer a');
  });

  it('gives an orchestrator fallback hunter no parent', async () => {
    const { deps, input } = setup({ reconModel: skippingLead(), redModel: recordingHunter('probed_negative'), verdict: rejectAll });
    const runs = withLedger(deps);

    const result = await runRedCampaign(deps, input);

    const hunter = (await runs.listByCampaign(ORG, result.campaign.id)).find((r) => r.agent === 'authz-prober');
    expect(hunter).toBeDefined();
    expect(hunter?.parentRunId).toBeNull();
  });

  it('closes the run of an agent that fails mid-way', async () => {
    const { deps, input } = setup({
      reconModel: skippingLead(),
      redModel: new MockLanguageModelV3({
        doGenerate: async () => {
          throw new Error('provider unavailable');
        },
      }),
      verdict: rejectAll,
    });
    const runs = withLedger(deps);

    const result = await runRedCampaign(deps, input);

    const hunters = (await runs.listByCampaign(ORG, result.campaign.id)).filter((r) => r.agent === 'authz-prober');
    expect(hunters.length).toBeGreaterThan(0);
    expect(hunters.every((r) => r.finishedAt !== null && r.stopReason === 'error')).toBe(true);
  });
});
