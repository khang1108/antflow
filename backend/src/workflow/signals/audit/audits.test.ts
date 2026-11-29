import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../../../core/context';
import { ConflictError } from '../../../core/errors';
import { targetManifestSchema, type ThreatModelArtifact } from '../../../contracts/types';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import type { AuditRunsRepository } from './audits.repository';
import { gitRefSchema, type AuditRunRecord } from './audits.schemas';
import { createAuditService, toAuditHypotheses, type AuditServiceDeps } from './audits.service';
import { dueAudit } from './auditScheduler.job';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function appTree(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'antflow-audit-'));
  tempDirs.push(root);
  mkdirSync(path.join(root, 'src', 'routes'), { recursive: true });
  writeFileSync(path.join(root, 'src', 'routes', 'transfer.ts'), 'export {};');
  writeFileSync(path.join(root, 'src', 'ledger.ts'), 'export {};');
  writeFileSync(path.join(root, '.env'), 'SECRET=1');
  return root;
}

function hypothesis(
  id: string,
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM',
  affectedFiles: string[],
): ThreatModelArtifact['hypotheses'][number] {
  return {
    id,
    title: `Hypothesis ${id}`,
    cweId: 'CWE-362',
    severity,
    affectedFiles,
    attackVector: 'Concurrent transfers',
    whyStaticScannerMisses: 'Needs timing',
  };
}

function threatModel(hypotheses: ThreatModelArtifact['hypotheses']): ThreatModelArtifact {
  return {
    artifactVersion: '1.0',
    targetId: 'finledger-pay',
    detectedStack: { language: 'node_ts', framework: 'express', runtimeSupport: 'supported', hasPackageTests: true },
    entrypoints: [
      { kind: 'http_route', methodOrAction: 'POST /transfers', location: 'src/routes/transfer.ts:14' },
      { kind: 'http_route', methodOrAction: 'GET /health', location: 'src/routes/health.ts:3' },
    ],
    trustBoundaries: ['public HTTP'],
    hypotheses,
  };
}

describe('I-10 — Recon threat model to audit hypotheses', () => {
  it('keeps only real files inside the tree, matches entry points by file, and sorts most severe first', () => {
    const root = appTree();
    const mapped = toAuditHypotheses(
      threatModel([
        hypothesis('H-med', 'MEDIUM', ['src/ledger.ts']),
        hypothesis('H-crit', 'CRITICAL', ['./src/routes/transfer.ts:14', '../../etc/passwd', '/etc/passwd', '.env']),
        hypothesis('H-gone', 'HIGH', ['src/missing.ts', '../outside.ts']),
        hypothesis('H-high', 'HIGH', ['src/ledger.ts#L3', 'src/ledger.ts']),
      ]),
      root,
    );

    expect(mapped.map((h) => h.id)).toEqual(['H-crit', 'H-high', 'H-med']);
    const [crit, high] = mapped;
    expect(crit!.origin).toBe('recon');
    expect(crit!.affectedFiles).toEqual(['src/routes/transfer.ts']);
    expect(crit!.entrypoints.map((e) => e.methodOrAction)).toEqual(['POST /transfers']);
    expect(high!.affectedFiles).toEqual(['src/ledger.ts']);
    expect(high!.entrypoints).toEqual([]);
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

  function setup(language: 'node_ts' | 'other') {
    const rows = new Map<string, AuditRunRecord>();
    const repo = {
      failInterrupted: vi.fn(async () => undefined),
      findRunning: vi.fn(async (_orgId: string, targetId: string) =>
        [...rows.values()].find((r) => r.targetId === targetId && r.status === 'running') ?? null),
      create: vi.fn(async (input: Parameters<AuditRunsRepository['create']>[0]) => {
        const run: AuditRunRecord = {
          id: `audit_${rows.size + 1}`, ...input, trigger: 'manual', headCommit: null, status: 'running', hypotheses: [],
          incidentIds: [], error: null, completedAt: null, modelId: null, inputTokens: 0, outputTokens: 0, estimatedUsd: null,
        };
        rows.set(run.id, run);
        return run;
      }),
      finish: vi.fn(async (_orgId: string, id: string, input: Parameters<AuditRunsRepository['finish']>[2]) => {
        rows.set(id, { ...rows.get(id)!, ...input });
      }),
      setHeadCommit: vi.fn(async () => undefined),
      get: vi.fn(async (_orgId: string, id: string) => rows.get(id) ?? null),
      list: vi.fn(async () => [...rows.values()]),
    };
    const manifest = targetManifestSchema.parse({
      targetId: 'finledger-pay',
      displayName: 'FinLedger Pay',
      repoRef: 'backend/fixtures/targets/finledger-pay',
      runtime: { language, startCommand: 'npm start', testCommand: 'npm test' },
    });
    const target = { targetId: 'finledger-pay', ownerPrincipalId: 'usr_1', manifest } as unknown as SecurityTargetRecord;
    const resolveWorkerModel = vi.fn(async () => {
      throw new Error('model resolution must not happen in this test');
    });
    const runRecon = vi.fn(async () => ({ threatModel: null }));
    // Keeps the first run in flight until the test releases it.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const workers = { listWorkers: vi.fn(async () => { await gate; return []; }) };
    const service = createAuditService({
      repo: repo as unknown as AuditRunsRepository,
      targets: { getByTargetId: vi.fn(async () => target) },
      workers,
      resolveWorkerModel,
      runRecon,
      clock: { now: () => new Date('2026-11-25T00:00:00Z') },
      fixturesRoot: '/nonexistent',
      worktreesRoot: '/nonexistent',
    } as unknown as AuditServiceDeps);
    return { service, rows, resolveWorkerModel, runRecon, release };
  }

  it('an unsupported runtime finishes at once with zero tokens and never calls a model', async () => {
    const { service, rows, resolveWorkerModel, runRecon } = setup('other');
    const result = await service.start(ctx, { targetId: 'finledger-pay', auditScope: 'full_service' });
    await service.idle();
    expect(result.status).toBe('unsupported_runtime');
    const run = rows.get(result.auditRunId)!;
    expect(run.status).toBe('unsupported_runtime');
    expect(run.inputTokens + run.outputTokens).toBe(0);
    expect(run.incidentIds).toEqual([]);
    expect(resolveWorkerModel).not.toHaveBeenCalled();
    expect(runRecon).not.toHaveBeenCalled();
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
