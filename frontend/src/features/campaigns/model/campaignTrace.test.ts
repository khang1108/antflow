import { describe, expect, it } from 'vitest';
import type { CampaignAgentRunDto, CampaignDetailDto } from '@/shared/api/campaignsApi';
import { buildCampaignTrace, candidateNodeId, judgeNodeId, nodeAttention, runNodeId, waterfallBar, type TraceRunNode } from './campaignTrace';


const run = (overrides: Partial<CampaignAgentRunDto> & Pick<CampaignAgentRunDto, 'id' | 'agent' | 'startedAt'>): CampaignAgentRunDto => ({
  parentRunId: null,
  team: 'red',
  modelId: 'model-x',
  effort: 'medium',
  playbookId: null,
  steps: 3,
  inputTokens: 100,
  outputTokens: 20,
  estimatedUsd: null,
  stopReason: 'finished',
  summary: null,
  finishedAt: null,
  ...overrides,
});

/** Shaped like a running `GET /security/campaigns/:id` response from the backend. */
function detail(): CampaignDetailDto {
  return {
    campaign: {
      id: 'camp_1',
      targetId: 't_api',
      systemId: null,
      members: [],
      kind: 'audit',
      status: 'running',
      accountableHumanId: 'human_1',
      playbookRuns: [
        { playbookId: 'api1-bola', playbookVersion: 1, status: 'done', cellsGenerated: 6, cellsRun: 6, startedAt: '2026-12-02T10:00:02.000Z', completedAt: '2026-12-02T10:00:09.000Z' },
      ],
      budgetStepsUsed: 10,
      budgetStepsMax: 400,
      control: 'run',
      stoppedAgents: [],
      createdAt: '2026-12-02T10:00:00.000Z',
      updatedAt: '2026-12-02T10:00:10.000Z',
      closedAt: null,
    },
    agentRuns: [
      run({ id: 'r_lead', agent: 'red-lead', team: 'red', startedAt: '2026-12-02T10:00:01.000Z' }),
      run({ id: 'r_prober', agent: 'authz-prober', parentRunId: 'r_lead', playbookId: 'api1-bola', startedAt: '2026-12-02T10:00:02.000Z', finishedAt: '2026-12-02T10:00:09.000Z', stopReason: 'finished', summary: 'covered' }),
      run({ id: 'r_fallback', agent: 'state-race-hunter', startedAt: '2026-12-02T10:00:03.000Z', finishedAt: '2026-12-02T10:00:04.000Z', stopReason: 'error' }),
      run({ id: 'r_judge', agent: 'arbiter-judge', team: 'arbiter', startedAt: '2026-12-02T10:00:10.000Z' }),
    ],
    entries: [
      { id: 'e_hint', authorAgent: 'human:usr_1', kind: 'human_hint', body: 'Check /admin/export', relatedPlaybookId: null, createdAt: '2026-12-02T10:00:05.000Z' },
      { id: 'e_probe', authorAgent: 'authz-prober', kind: 'probe_result', body: 'GET foreign statement → 200', relatedPlaybookId: 'api1-bola', createdAt: '2026-12-02T10:00:06.000Z' },
    ],
    candidates: [
      { id: 'c_1', playbookId: 'api1-bola', submittedByAgent: 'authz-prober', title: 'Statement BOLA', vulnClass: 'bola', severity: 'HIGH', status: 'confirmed', rejectionReason: null, incidentId: 'inc_1', entryService: null, confidence: 'standard', submittedAt: '2026-12-02T10:00:07.000Z' },
    ],
    principals: [],
    hypotheses: [],
    judgeSessions: {
      c_1: [
        {
          session: { id: 'js_1', candidateId: 'c_1', purpose: 'candidate', systemId: 'sys', verdict: 'confirmed', verdictDowngraded: false, reasoning: 'Replay #3 shows the foreign record.', citedRequestIds: ['req_3'], modelId: 'model-x', startedAt: '2026-12-02T10:00:08.000Z', finishedAt: '2026-12-02T10:00:08.500Z' },
          citedRequests: [],
        },
      ],
    },
  };
}

const NOW = Date.parse('2026-12-02T10:00:20.000Z');
const ids = (nodes: readonly { id: string }[]) => nodes.map((node) => node.id);

describe('buildCampaignTrace', () => {
  it('nests runs by parentRunId, candidates under their author run and judge sessions under their candidate', () => {
    const trace = buildCampaignTrace(detail(), null, NOW);
    expect(ids(trace.roots)).toEqual([runNodeId('r_lead'), runNodeId('r_fallback'), runNodeId('r_judge')]);
    const lead = trace.roots[0] as TraceRunNode;
    expect(ids(lead.children)).toEqual([runNodeId('r_prober')]);
    const prober = lead.children[0]!;
    expect(ids(prober.children)).toEqual([candidateNodeId('c_1')]);
    expect(ids(prober.children[0]!.children)).toEqual([judgeNodeId('js_1')]);
    expect(trace.entriesByRun.get(runNodeId('r_prober'))?.map((entry) => entry.id)).toEqual(['e_probe']);
    expect(trace.entries.map((entry) => entry.id)).toEqual(['e_hint', 'e_probe']);
  });

  it('puts a run whose parent is missing and an unattributed candidate at the root', () => {
    const base = detail();
    const trace = buildCampaignTrace(
      {
        ...base,
        agentRuns: [...base.agentRuns, run({ id: 'r_orphan', agent: 'ssrf-hunter', parentRunId: 'r_gone', startedAt: '2026-12-02T10:00:05.000Z' })],
        candidates: [...base.candidates, { ...base.candidates[0]!, id: 'c_2', submittedByAgent: 'nobody', submittedAt: '2026-12-02T10:00:06.000Z' }],
      },
      null,
      NOW,
    );
    expect(ids(trace.roots)).toContain(runNodeId('r_orphan'));
    expect(ids(trace.roots)).toContain(candidateNodeId('c_2'));
  });

  it('replays the campaign as it stood at a past time without leaking later records', () => {
    const at = '2026-12-02T10:00:07.500Z';
    const trace = buildCampaignTrace(detail(), at, NOW);
    expect(trace.byId.has(runNodeId('r_judge'))).toBe(false);
    expect(trace.byId.get(runNodeId('r_prober'))?.end).toBeNull();
    expect(trace.byId.has(judgeNodeId('js_1'))).toBe(false);
    expect(trace.span.end).toBe(Date.parse(at));

    const judging = buildCampaignTrace(detail(), '2026-12-02T10:00:08.200Z', NOW).byId.get(judgeNodeId('js_1'));
    expect(judging?.kind === 'judge' && judging.session.verdict).toBeNull();
    expect(judging && nodeAttention(judging)).toEqual({ label: 'judging', tone: 'muted' });
  });

  it('shows status only when it needs attention', () => {
    const trace = buildCampaignTrace(detail(), null, NOW);
    expect(nodeAttention(trace.byId.get(runNodeId('r_prober'))!)).toBeNull();
    expect(nodeAttention(trace.byId.get(runNodeId('r_lead'))!)).toEqual({ label: 'running', tone: 'muted' });
    expect(nodeAttention(trace.byId.get(runNodeId('r_fallback'))!)).toEqual({ label: 'error', tone: 'bad' });
    expect(nodeAttention(trace.byId.get(judgeNodeId('js_1'))!)).toEqual({ label: 'confirmed', tone: 'good' });
  });

  it('places waterfall bars inside the span, open runs running to now', () => {
    const trace = buildCampaignTrace(detail(), null, NOW);
    expect(trace.span).toEqual({ start: Date.parse('2026-12-02T10:00:01.000Z'), end: NOW });
    const lead = waterfallBar(trace.byId.get(runNodeId('r_lead'))!, trace);
    expect(lead.left).toBe(0);
    expect(lead.width).toBeCloseTo(1);
    const prober = waterfallBar(trace.byId.get(runNodeId('r_prober'))!, trace);
    expect(prober.left + prober.width).toBeLessThanOrEqual(1);
    expect(prober.width).toBeCloseTo(7 / 19);
  });
});
