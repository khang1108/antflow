import { describe, expect, it } from 'vitest';
import type { CampaignAgentRunDto, CampaignDetailDto } from '@/shared/api/campaignsApi';
import { adaptCampaignDetail, ORCHESTRATOR_SESSION_ID } from './campaignRealAdapter';
import { projectCampaign } from './campaignWorkspace';

const run = (overrides: Partial<CampaignAgentRunDto> & Pick<CampaignAgentRunDto, 'id' | 'agent' | 'startedAt'>): CampaignAgentRunDto => ({
  parentRunId: null,
  workerId: 'w_red',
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
      run({ id: 'r_lead', agent: 'red-lead', workerId: 'w_recon', startedAt: '2026-12-02T10:00:01.000Z' }),
      run({ id: 'r_prober', agent: 'authz-prober', parentRunId: 'r_lead', playbookId: 'api1-bola', startedAt: '2026-12-02T10:00:02.000Z', finishedAt: '2026-12-02T10:00:09.000Z', stopReason: 'finished', summary: 'covered' }),
      run({ id: 'r_fallback', agent: 'state-race-hunter', startedAt: '2026-12-02T10:00:03.000Z', finishedAt: '2026-12-02T10:00:04.000Z', stopReason: 'error' }),
      run({ id: 'r_judge', agent: 'arbiter-judge', workerId: 'w_arbiter', startedAt: '2026-12-02T10:00:10.000Z' }),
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

describe('adaptCampaignDetail', () => {
  const workerRoles = new Map([['w_red', 'Red Team Operator'], ['w_recon', 'Recon & Threat Modeler'], ['w_arbiter', 'Arbiter']]);

  it('builds the delegation tree from parentRunId, with root-level runs under the orchestrator', () => {
    const record = adaptCampaignDetail(detail(), { workerRoles });
    const parentOf = (id: string) => record.sessions.find((s) => s.id === id)?.parentId;

    expect(parentOf('r_prober')).toBe('r_lead');
    expect(parentOf('r_lead')).toBe(ORCHESTRATOR_SESSION_ID);
    expect(parentOf('r_fallback')).toBe(ORCHESTRATOR_SESSION_ID);
    expect(parentOf('r_judge')).toBe(ORCHESTRATOR_SESSION_ID);
  });

  it('keeps open runs open and gives finished runs their recorded stop reason', () => {
    const snapshot = projectCampaign(adaptCampaignDetail(detail(), { workerRoles }), null);
    const session = (id: string) => snapshot.sessions.find((s) => s.id === id);

    expect(snapshot.activeSessions.map((s) => s.id).sort()).toEqual([ORCHESTRATOR_SESSION_ID, 'r_judge', 'r_lead'].sort());
    expect(session('r_fallback')).toMatchObject({ outcome: 'error' });
    expect(session('r_prober')?.finishedAt).toBeDefined();
  });

  it('orders events by recorded time and attributes owners from the catalog, then the worker', () => {
    const record = adaptCampaignDetail(detail(), {
      workerRoles,
      catalog: [{ name: 'authz-prober', team: 'red', ownerWorker: 'Red Team Operator', effort: 'medium', stage: 'hunt', requestedTools: [], skills: [], playbooks: [], maxSteps: 10, output: null, systemPrompt: '' }],
    });

    expect(record.events.map((e) => e.id)).toEqual([
      'run-start:r_lead',
      'run-start:r_prober',
      'run-start:r_fallback',
      'run-end:r_fallback',
      'entry:e_hint',
      'entry:e_probe',
      'candidate:c_1',
      'judge:js_1',
      'run-end:r_prober',
      'run-start:r_judge',
    ]);
    expect(record.sessions.find((s) => s.id === 'r_prober')?.owner).toBe('Red Team Operator');
    expect(record.sessions.find((s) => s.id === 'r_judge')?.owner).toBe('Arbiter');
  });

  it('puts engineer hints on the board and confirms a candidate only through its judge verdict', () => {
    const record = adaptCampaignDetail(detail(), { workerRoles });
    const beforeVerdict = projectCampaign(record, record.events.findIndex((e) => e.id === 'candidate:c_1'));
    const latest = projectCampaign(record, null);

    expect(latest.observations.map((o) => o.id)).toEqual(['e_hint', 'e_probe']);
    expect(beforeVerdict.confirmedCandidates).toEqual([]);
    expect(latest.confirmedCandidates.map((c) => c.id)).toEqual(['c_1']);
  });
});
