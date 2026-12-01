import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../../../core/context';
import { ConflictError, ValidationError } from '../../../core/errors';
import { targetManifestSchema } from '../../../contracts/types';
import type { FindingCandidate } from '../../../contracts/campaign';
import type { SecurityCodeGraph } from '../../../engine/code-graph/types';
import { hypothesisFromCandidate } from '../../campaign/targetCampaign';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import type { AuditRunsRepository } from './audits.repository';
import { gitRefSchema, type AuditRunRecord } from './audits.schemas';
import { createAuditService, type AuditServiceDeps } from './audits.service';
import { dueAudit } from './auditScheduler.job';

function candidate(paths: Array<{ method: 'GET' | 'POST'; path: string }>): FindingCandidate {
  return {
    id: 'cand_1',
    campaignId: 'camp_1',
    playbookId: 'api1-bola',
    submittedByAgent: 'authz-prober',
    title: 'Statement BOLA',
    vulnClass: 'bola',
    severity: 'HIGH',
    exploit: { id: 'x', description: 'merchant_a reads merchant_b statement', requests: paths },
    oracle: { combinator: 'all', probes: [] },
    controls: [{ id: 'owner-control', description: 'owner', derivation: 'owner_principal' }],
    ownerPrincipal: 'merchant_b',
    status: 'confirmed',
  } as unknown as FindingCandidate;
}

const graph = {
  artifact: {},
  externalCalls: [],
  edges: [],
  nodes: [
    {
      id: 'r1',
      label: 'GET /merchants/:merchantId/statements/:txId',
      kind: 'entry_http',
      sourceFile: 'src/routes/merchants.ts',
      line: 14,
      metadata: { routePath: '/merchants/:merchantId/statements/:txId', httpMethod: 'GET' },
    },
  ],
} as unknown as SecurityCodeGraph;

describe('I-10 — a confirmed campaign candidate becomes a hypothesis grounded in the code graph', () => {
  it('names only routes and handler files the graph knows', () => {
    const hypothesis = hypothesisFromCandidate(
      candidate([{ method: 'GET', path: '/merchants/merchant-b/statements/tx-statement-b-1?x=1' }]),
      graph,
    );
    expect(hypothesis.origin).toBe('campaign');
    expect(hypothesis.cweId).toBe('CWE-639');
    expect(hypothesis.affectedFiles).toEqual(['src/routes/merchants.ts']);
    expect(hypothesis.entrypoints).toEqual([
      { kind: 'http_route', methodOrAction: 'GET /merchants/:merchantId/statements/:txId', location: 'src/routes/merchants.ts' },
    ]);
  });

  it('refuses a candidate whose requests hit no known route', () => {
    expect(() => hypothesisFromCandidate(candidate([{ method: 'POST', path: '/merchants/a/statements/b' }]), graph)).toThrow(ValidationError);
  });

  it('rejects base refs that could be read as git options or ranges', () => {
    for (const ref of ['main', 'release/2026.11', 'v1.2.3', 'a1b2c3d']) expect(gitRefSchema.safeParse(ref).success).toBe(true);
    for (const ref of ['--upload-pack=x', '-b', 'main..evil', 'a b', 'main;rm', 'x.lock', '']) {
      expect(gitRefSchema.safeParse(ref).success).toBe(false);
    }
  });
});

describe('I-11 — audit runs: one per target, honest unsupported runtime', () => {
  const ctx: RequestContext = { orgId: 'org_1', actorId: 'usr_1', correlationId: 'c_1' };

  function setup(language: 'node_ts' | 'other', baseImage?: string) {
    const rows = new Map<string, AuditRunRecord>();
    const repo = {
      failInterrupted: vi.fn(async () => undefined),
      findRunning: vi.fn(async (_orgId: string, targetId: string) =>
        [...rows.values()].find((r) => r.targetId === targetId && r.status === 'running') ?? null),
      findRunningBySystem: vi.fn(async (_orgId: string, systemId: string) =>
        [...rows.values()].find((r) => r.systemId === systemId && r.status === 'running') ?? null),
      create: vi.fn(async (input: Parameters<AuditRunsRepository['create']>[0]) => {
        const run: AuditRunRecord = {
          id: `audit_${rows.size + 1}`, ...input, systemId: input.systemId ?? null, campaignId: null, trigger: 'manual', headCommit: null, status: 'running', hypotheses: [],
          incidentIds: [], error: null, completedAt: null, modelId: null, inputTokens: 0, outputTokens: 0, estimatedUsd: null,
        };
        rows.set(run.id, run);
        return run;
      }),
      finish: vi.fn(async (_orgId: string, id: string, input: Parameters<AuditRunsRepository['finish']>[2]) => {
        rows.set(id, { ...rows.get(id)!, ...input });
      }),
      setHeadCommit: vi.fn(async () => undefined),
      setCampaign: vi.fn(async () => undefined),
      get: vi.fn(async (_orgId: string, id: string) => rows.get(id) ?? null),
      list: vi.fn(async () => [...rows.values()]),
    };
    const manifest = targetManifestSchema.parse({
      targetId: 'finledger-pay',
      displayName: 'FinLedger Pay',
      repoRef: 'backend/fixtures/targets/finledger-pay',
      runtime: { language, startCommand: 'npm start', testCommand: 'npm test' },
      ...(baseImage ? { sandboxBuild: { baseImage } } : {}),
    });
    const target = { targetId: 'finledger-pay', ownerPrincipalId: 'usr_1', manifest } as unknown as SecurityTargetRecord;
    const resolveWorkerModel = vi.fn(async () => {
      throw new Error('model resolution must not happen in this test');
    });
    const runCampaign = vi.fn(async () => {
      throw new Error('the campaign must not run in this test');
    });
    // Keeps the first run in flight until the test releases it.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const workers = { listWorkers: vi.fn(async () => { await gate; return []; }) };
    const service = createAuditService({
      repo: repo as unknown as AuditRunsRepository,
      targets: { getByTargetId: vi.fn(async () => target) },
      workers,
      resolveWorkerModel,
      runCampaign,
      sandbox: {},
      clock: { now: () => new Date('2026-11-25T00:00:00Z') },
      targetsRoot: '/nonexistent',
      worktreesRoot: '/nonexistent',
    } as unknown as AuditServiceDeps);
    return { service, rows, resolveWorkerModel, runCampaign, release };
  }

  it('an unsupported runtime finishes at once with zero tokens and never calls a model', async () => {
    const { service, rows, resolveWorkerModel, runCampaign } = setup('other');
    const result = await service.start(ctx, { targetId: 'finledger-pay', auditScope: 'full_service' });
    await service.idle();
    expect(result.status).toBe('unsupported_runtime');
    const run = rows.get(result.auditRunId)!;
    expect(run.status).toBe('unsupported_runtime');
    expect(run.inputTokens + run.outputTokens).toBe(0);
    expect(run.incidentIds).toEqual([]);
    expect(resolveWorkerModel).not.toHaveBeenCalled();
    expect(runCampaign).not.toHaveBeenCalled();
  });

  it('tier T2: a language the graph cannot parse runs when the manifest names a container image', async () => {
    const { service, release } = setup('other', 'ghcr.io/example/app-runtime:1');
    const result = await service.start(ctx, { targetId: 'finledger-pay', auditScope: 'full_service' });
    expect(result.status).toBe('running');
    release();
    await service.idle();
  });

  it('a second audit of the same target while one is running is a 409', async () => {
    const { service, release } = setup('node_ts');
    const [first, second] = await Promise.allSettled([
      service.start(ctx, { targetId: 'finledger-pay', auditScope: 'full_service' }),
      service.start(ctx, { targetId: 'finledger-pay', auditScope: 'full_service' }),
    ]);
    expect(first.status).toBe('fulfilled');
    expect(second.status === 'rejected' && second.reason instanceof ConflictError).toBe(true);
    await expect(service.start(ctx, { targetId: 'finledger-pay', auditScope: 'full_service' })).rejects.toBeInstanceOf(ConflictError);
    release();
    await service.idle();
  });
});

describe('I-11 — scheduled audits: opt-in, once per window, never over an active run', () => {
  // Local-time constructors: the schedule is defined in server-local time.
  const sunday2am = new Date(2026, 10, 29, 2, 15);
  const monday2am = new Date(2026, 10, 30, 2, 15);
  const monday3am = new Date(2026, 10, 30, 3, 15);
  type RunView = Pick<AuditRunRecord, 'status' | 'trigger' | 'startedAt' | 'headCommit'>;
  const run = (over: Partial<RunView>): RunView => ({
    status: 'completed', trigger: 'manual', startedAt: new Date(2026, 10, 20).toISOString(), headCommit: null, ...over,
  });

  it('off never runs; nothing runs outside the 02:00 hour', () => {
    expect(dueAudit('off', monday2am, [])).toBeNull();
    expect(dueAudit('nightly_diff', monday3am, [])).toBeNull();
  });

  it('nightly_diff diffs against the last audited commit, once per night', () => {
    expect(dueAudit('nightly_diff', monday2am, [])).toEqual({ auditScope: 'full_service' });
    expect(dueAudit('nightly_diff', monday2am, [run({ headCommit: 'abc1234' })])).toEqual({ auditScope: 'diff_scoped', baseRef: 'abc1234' });
    const ranTonight = run({ trigger: 'scheduled', startedAt: new Date(2026, 10, 30, 2, 0).toISOString(), headCommit: 'def5678' });
    expect(dueAudit('nightly_diff', monday2am, [ranTonight])).toBeNull();
  });

  it('weekly_full runs on Sundays only, at most once a week', () => {
    expect(dueAudit('weekly_full', monday2am, [])).toBeNull();
    expect(dueAudit('weekly_full', sunday2am, [])).toEqual({ auditScope: 'full_service' });
    const lastWeek = run({ trigger: 'scheduled', startedAt: new Date(2026, 10, 22, 2, 0).toISOString() });
    expect(dueAudit('weekly_full', sunday2am, [lastWeek])).toEqual({ auditScope: 'full_service' });
    const thisWeek = run({ trigger: 'scheduled', startedAt: new Date(2026, 10, 25, 2, 0).toISOString() });
    expect(dueAudit('weekly_full', sunday2am, [thisWeek])).toBeNull();
  });

  it('skips a target with an active audit, whatever the schedule', () => {
    for (const schedule of ['nightly_diff', 'weekly_full'] as const) {
      expect(dueAudit(schedule, sunday2am, [run({ status: 'running' })])).toBeNull();
    }
  });
});

describe('re-judging an inconclusive audit run (judging step only)', () => {
  const ctx: RequestContext = { orgId: 'org_1', actorId: 'usr_1', correlationId: 'c_1' };

  function setup(status: AuditRunRecord['status'], verdict: string) {
    const run: AuditRunRecord = {
      id: 'audit_1', orgId: 'org_1', targetId: 'svc-a', systemId: 'sys-abc', auditScope: 'full_service', baseRef: null,
      requestedBy: 'usr_1', startedAt: '2026-12-01T00:00:00Z', campaignId: 'camp_1', trigger: 'manual', headCommit: 'aaa111',
      status, hypotheses: [], incidentIds: [], error: 'judge failed', completedAt: '2026-12-01T01:00:00Z', modelId: null,
      inputTokens: 100, outputTokens: 10, estimatedUsd: 1,
    } as AuditRunRecord;
    const rows = new Map([[run.id, run]]);
    const repo = {
      failInterrupted: vi.fn(async () => undefined),
      get: vi.fn(async (_o: string, id: string) => rows.get(id) ?? null),
      finish: vi.fn(async (_o: string, id: string, input: Parameters<AuditRunsRepository['finish']>[2]) => {
        rows.set(id, { ...rows.get(id)!, ...input });
      }),
    };
    const manifest = (targetId: string) =>
      targetManifestSchema.parse({ targetId, displayName: targetId, repoRef: `https://example.invalid/${targetId}`, runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' } });
    const targets = new Map(['svc-a', 'svc-b'].map((id) => [id, { targetId: id, displayName: id, ownerPrincipalId: 'usr_1', manifest: manifest(id) } as unknown as SecurityTargetRecord]));
    const campaigns = {
      get: vi.fn(async () => ({
        id: 'camp_1',
        status: 'closed_inconclusive',
        members: [
          { targetId: 'svc-a', displayName: 'svc-a', exposure: 'public', commitSha: 'aaa111' },
          { targetId: 'svc-b', displayName: 'svc-b', exposure: 'internal', commitSha: 'bbb222' },
        ],
      })),
    };
    const prepareWorkspace = vi.fn((input: { baseRef: string; auditRunId: string }) => ({
      appRoot: `/scratch/${input.auditRunId}`,
      headCommit: input.baseRef,
      cleanup: () => undefined,
    }));
    const rejudgeCampaign = vi.fn(async () => ({
      campaign: { id: 'camp_1' },
      confirmed: [],
      ruled: [{ candidateId: 'cand_1', verdict }],
      codeGraph: graph,
      memberGraphs: new Map(),
    }));
    const incidents = { open: vi.fn() };
    const targetsRoot = mkdtempSync(path.join(tmpdir(), 'antflow-rejudge-'));
    for (const id of targets.keys()) mkdirSync(path.join(targetsRoot, id));
    const service = createAuditService({
      repo: repo as unknown as AuditRunsRepository,
      targets: { getByTargetId: vi.fn(async (_o: string, id: string) => targets.get(id) ?? null) },
      campaigns,
      incidents,
      prepareWorkspace,
      rejudgeCampaign,
      runCampaign: vi.fn(async () => {
        throw new Error('exploration must not run again on a re-judge');
      }),
      sandbox: {},
      clock: { now: () => new Date('2026-12-01T02:00:00Z') },
      targetsRoot,
      worktreesRoot: '/scratch',
    } as unknown as AuditServiceDeps);
    return { service, rows, prepareWorkspace, rejudgeCampaign, incidents };
  }

  it('refuses a run that is not inconclusive, without judging anything', async () => {
    const { service, rejudgeCampaign } = setup('completed', 'confirmed');
    await expect(service.rejudge(ctx, 'audit_1')).rejects.toBeInstanceOf(ValidationError);
    expect(rejudgeCampaign).not.toHaveBeenCalled();
  });

  it("judges on the campaign's frozen commits and opens no incident when nothing is confirmed", async () => {
    const { service, rows, prepareWorkspace, rejudgeCampaign, incidents } = setup('inconclusive', 'needs_more_evidence');
    const result = await service.rejudge(ctx, 'audit_1');
    await service.idle();
    expect(result.status).toBe('running');
    expect(rejudgeCampaign).toHaveBeenCalledTimes(1);
    expect(prepareWorkspace.mock.calls.map(([input]) => input.baseRef)).toEqual(['aaa111', 'bbb222']);
    expect(incidents.open).not.toHaveBeenCalled();
    expect(rows.get('audit_1')?.status).toBe('inconclusive');
    expect(rows.get('audit_1')?.incidentIds).toEqual([]);
  });
});
