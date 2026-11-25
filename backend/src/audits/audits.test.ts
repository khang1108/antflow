import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../core/context';
import { ConflictError } from '../core/errors';
import { targetManifestSchema, type ThreatModelArtifact } from '../engine/contracts/types';
import type { SecurityTargetRecord } from '../targets/targets.repository';
import type { AuditRunsRepository } from './audits.repository';
import { gitRefSchema, type AuditRunRecord } from './audits.schemas';
import { createAuditService, toAuditHypotheses, type AuditServiceDeps } from './audits.service';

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
