import { describe, expect, it } from 'vitest';
import type { ToolSet } from 'ai';
import type { AgentDefinition } from '../../../contracts/playbook';
import type { JudgeRequestRecord, JudgeSessionRecord } from '../../../contracts/judge';
import type { JudgeEvidenceRepository } from './judgeEvidence.repository';
import { enforceVerdictBoundary } from './verdictBoundary';
import { buildJudgeTask, JUDGE_TOOL_NAMES, runJudgeSession, type RunJudgeSessionInput } from './judge';

function memoryEvidence() {
  const requests: Array<JudgeRequestRecord & { orgId: string }> = [];
  const sessions = new Map<string, Partial<JudgeSessionRecord>>();
  let n = 0;
  const repo: JudgeEvidenceRepository = {
    startSession: async () => {
      const id = `js_${++n}`;
      sessions.set(id, {});
      return id;
    },
    recordRequest: async (input) => void requests.push({ ...input, seq: requests.length + 1 }),
    finishSession: async (_org, id, input) => void sessions.set(id, { ...input, citedRequestIds: [...input.citedRequestIds] }),
    getSession: async () => null,
    listRequests: async (_org, id) => requests.filter((r) => r.sessionId === id),
    listSessionsByCandidate: async () => [],
    listSessionsByIncident: async () => [],
  };
  return { repo, requests, sessions };
}

type Exec = (input: unknown) => Promise<unknown>;
const exec = (tools: ToolSet, name: string): Exec => (input) =>
  (tools[name]!.execute as (i: unknown, o: unknown) => Promise<unknown>)(input, { toolCallId: 't', messages: [] });

function baseInput(evidence: JudgeEvidenceRepository, script: (tools: ToolSet) => Promise<void>): RunJudgeSessionInput & { seenTools: string[]; seenTask: string[] } {
  const seenTools: string[] = [];
  const seenTask: string[] = [];
  return {
    seenTools,
    seenTask,
    orgId: 'org_1',
    purpose: 'candidate',
    systemId: 'sys-000000000001',
    members: [{ targetId: 'edge', exposure: 'public' }],
    candidateId: 'cand_1',
    claim: {
      title: 'Wallet BOLA',
      vulnClass: 'bola',
      entryService: 'edge',
      exploit: { id: 'x', description: 'read B wallet', requests: [{ method: 'GET', path: '/wallets/b', headers: { Authorization: '{{principal:a}}' } }] },
      claimedEffect: { probes: [], combinator: 'all' },
      ownerPrincipal: 'b',
    },
    criteria: { playbook: 'owner and anonymous controls', invariants: ['a user only reads their own wallet'] },
    principalsPrompt: 'principals a, b',
    openInstance: async () => ({
      probe: async (_service, requests) => ({ responses: requests.map((_r, index) => ({ index, status: 200, bodyPreview: '{}' })) }),
      close: async () => undefined,
    }),
    readTools: {},
    agent: { frontmatter: { name: 'arbiter-judge' }, systemPrompt: '' } as unknown as AgentDefinition,
    model: {} as never,
    modelId: 'mock',
    evidence,
    redactObject: (v) => v,
    mask: (v) => v,
    clock: { now: () => new Date('2026-12-01T00:00:00Z') },
    authorizeTool: async () => undefined,
    runAgentFn: (async (options: { tools: ToolSet; task: string }) => {
      seenTools.push(...Object.keys(options.tools));
      seenTask.push(options.task);
      await script(options.tools);
      return {} as never;
    }) as unknown as RunJudgeSessionInput['runAgentFn'],
  };
}

describe('§14.7 arbiter-judge boundary', () => {
  it('holds only judge tools, and its task is built from the claim alone (no Red transcript or notes)', async () => {
    const { repo } = memoryEvidence();
    const input = baseInput(repo, async () => undefined);
    await runJudgeSession(input);
    expect(input.seenTools.every((name) => (JUDGE_TOOL_NAMES as readonly string[]).includes(name))).toBe(true);
    expect(input.seenTools).not.toContain('blackboard_read');
    expect(input.seenTask[0]).toBe(buildJudgeTask(input));
  });

  it('downgrades a confirmed verdict that lacks a control citation, and stores the rest as cited', async () => {
    const { repo, sessions } = memoryEvidence();
    const outcome = await runJudgeSession(
      baseInput(repo, async (tools) => {
        const poc = (await exec(tools, 'sandbox_http_probe')({ purpose: 'poc_replay', requests: [{ method: 'GET', path: '/wallets/b' }] })) as {
          responses: Array<{ requestId: string }>;
        };
        await exec(tools, 'submit_verdict')({ verdict: 'confirmed', reasoning: 'B data returned', evidence: [poc.responses[0]!.requestId] });
      }),
    );
    expect(outcome.verdict).toBe('needs_more_evidence');
    expect(outcome.downgraded).toBe(true);
    expect(sessions.get(outcome.sessionId)?.verdict).toBe('needs_more_evidence');
  });

  it('accepts confirmed with a recorded PoC replay and a recorded control from this session', async () => {
    const { repo } = memoryEvidence();
    const outcome = await runJudgeSession(
      baseInput(repo, async (tools) => {
        const probe = exec(tools, 'sandbox_http_probe');
        const poc = (await probe({ purpose: 'poc_replay', requests: [{ method: 'GET', path: '/wallets/b' }] })) as { responses: Array<{ requestId: string }> };
        const ctl = (await probe({ purpose: 'control', requests: [{ method: 'GET', path: '/wallets/b' }] })) as { responses: Array<{ requestId: string }> };
        await exec(tools, 'submit_verdict')({
          verdict: 'confirmed',
          reasoning: 'ok',
          evidence: [poc.responses[0]!.requestId, ctl.responses[0]!.requestId],
        });
      }),
    );
    expect(outcome.verdict).toBe('confirmed');
  });

  it('IAM-gates every judge tool call: a denied probe never reaches the instance, a denied verdict is never stored (review F7)', async () => {
    const { repo, requests } = memoryEvidence();
    let opened = false;
    const gated: string[] = [];
    const input = baseInput(repo, async (tools) => {
      await expect(exec(tools, 'sandbox_http_probe')({ purpose: 'poc_replay', requests: [{ method: 'GET', path: '/wallets/b' }] })).rejects.toThrow(/denied/);
      await expect(exec(tools, 'submit_verdict')({ verdict: 'confirmed', reasoning: 'x', evidence: [] })).rejects.toThrow(/denied/);
    });
    const outcome = await runJudgeSession({
      ...input,
      openInstance: async () => {
        opened = true;
        return input.openInstance();
      },
      authorizeTool: async (tool) => {
        gated.push(tool);
        throw new Error(`${tool} denied`);
      },
    });
    expect(gated).toEqual(['sandbox_http_probe', 'submit_verdict']);
    expect(opened).toBe(false);
    expect(requests).toHaveLength(0);
    expect(outcome.verdict).toBe('needs_more_evidence');
  });

  it('parallel probes in one step share one instance, and that instance is closed (no leaked sandbox slot)', async () => {
    const { repo } = memoryEvidence();
    let opened = 0;
    let closed = 0;
    const input = baseInput(repo, async (tools) => {
      const probe = exec(tools, 'sandbox_http_probe');
      await Promise.all([
        probe({ purpose: 'poc_replay', requests: [{ method: 'GET', path: '/wallets/b' }] }),
        probe({ purpose: 'control', requests: [{ method: 'GET', path: '/wallets/b' }] }),
      ]);
    });
    await runJudgeSession({
      ...input,
      openInstance: async () => {
        opened += 1;
        await new Promise((resolve) => setTimeout(resolve, 5));
        const instance = await input.openInstance();
        return { ...instance, close: async () => void (closed += 1) };
      },
    });
    expect(opened).toBe(1);
    expect(closed).toBe(1);
  });

  it('rejects citations of request ids this session never recorded (another session, invented)', () => {
    const recorded = [
      { id: 'jr_aaaaaaaaaaaaaaaa', purpose: 'poc_replay' as const },
      { id: 'jr_bbbbbbbbbbbbbbbb', purpose: 'control' as const },
    ];
    const foreign = enforceVerdictBoundary('confirmed', ['jr_aaaaaaaaaaaaaaaa', 'jr_cccccccccccccccc'], recorded);
    expect(foreign).toMatchObject({ verdict: 'needs_more_evidence', downgraded: true });
    expect(enforceVerdictBoundary('fixed', ['jr_aaaaaaaaaaaaaaaa', 'jr_bbbbbbbbbbbbbbbb'], recorded).verdict).toBe('fixed');
    expect(enforceVerdictBoundary('rejected', [], recorded).verdict).toBe('rejected');
  });
});
