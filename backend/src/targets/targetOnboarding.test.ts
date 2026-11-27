import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createOrganizationRepository } from '../auth/organization.repository';
import { createAuditRepository } from '../core/audit/auditRepository';
import { ConflictError, ForbiddenError, NotFoundError } from '../core/errors';
import { SystemClock } from '../core/security';
import { createDatabaseClient } from '../db/client';
import {
  auditRuns,
  containmentActions,
  remediationPolicies,
  rollouts,
  securityFindings,
  securityIncidents,
  trustReports,
} from '../db/schema';
import { FleetGraphService } from '../engine/code-graph/fleetGraph.service';
import { FleetCoordinationService } from '../fleet/fleetCoordination.service';
import { createAssignmentRepository } from '../workers/assignment.repository';
import { createWorkerRepository } from '../workers/worker.repository';
import { createFindingWorktree } from './targetRegistry';
import { TargetOnboardingService, type GitExecFn } from './targetOnboarding.service';
import { createSecurityTargetsRepository } from './targets.repository';

describe('TargetOnboardingService & Deboard Safety', () => {
  const tempDirs: string[] = [];

  function makeRoot(prefix = 'antflow-onboard-'): string {
    const dir = mkdtempSync(path.join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  async function setupHarness(opts?: {
    gitExecImpl?: GitExecFn;
    githubIntegration?: {
      resolveRepoAccessToken: (orgId: string, repo: string) => Promise<{ mode: 'github_app'; token: string; expiresAt: string; installationId: string } | null>;
    };
  }) {
    const root = makeRoot();
    const fixturesRoot = path.join(root, 'targets');
    const worktreesRoot = path.join(root, '.antflow-worktrees');
    mkdirSync(fixturesRoot, { recursive: true });

    const dbClient = createDatabaseClient(':memory:');
    const orgRepo = createOrganizationRepository(dbClient);
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const audits = createAuditRepository(dbClient);
    const clock = new SystemClock();

    await orgRepo.ensureOrganization({ id: 'org-1', name: 'Org One' });
    await orgRepo.ensureOrganization({ id: 'org-2', name: 'Org Two' });
    await orgRepo.ensurePrincipal({
      id: 'admin-1',
      orgId: 'org-1',
      email: 'admin1@org1.local',
      displayName: 'Admin 1',
      roles: ['org_admin'],
      authSource: 'local',
    });
    await orgRepo.ensurePrincipal({
      id: 'admin-2',
      orgId: 'org-2',
      email: 'admin2@org2.local',
      displayName: 'Admin 2',
      roles: ['org_admin'],
      authSource: 'local',
    });

    const fleetGraphService = new FleetGraphService({ fixturesRoot, targetsRepo });
    const fleetCoordinationService = new FleetCoordinationService(fleetGraphService, targetsRepo);
    const service = new TargetOnboardingService({
      targetsRepo,
      orgRepo,
      audits,
      clock,
      fixturesRoot,
      worktreesRoot,
      fleetGraphService,
      fleetCoordinationService,
      githubIntegration: opts?.githubIntegration,
      gitExecImpl: opts?.gitExecImpl,
    });

    return {
      root,
      fixturesRoot,
      worktreesRoot,
      dbClient,
      orgRepo,
      targetsRepo,
      audits,
      fleetGraphService,
      fleetCoordinationService,
      service,
    };
  }

  it('discovers catalog entries, skips .staging-* and broken dirs, and isolates registered flags per org', async () => {
    const { fixturesRoot, service } = await setupHarness();

    mkdirSync(path.join(fixturesRoot, 'billing-api', 'src'), { recursive: true });
    writeFileSync(
      path.join(fixturesRoot, 'billing-api', 'antflow.target.json'),
      JSON.stringify({
        targetId: 'billing-api',
        displayName: 'Billing API',
        repoRef: 'https://github.com/example/billing-api.git',
        runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
      }),
    );

    mkdirSync(path.join(fixturesRoot, '.staging-12345'), { recursive: true });
    writeFileSync(
      path.join(fixturesRoot, '.staging-12345', 'antflow.target.json'),
      JSON.stringify({
        targetId: '.staging-12345',
        displayName: 'Staging',
        repoRef: 'https://github.com/example/staging.git',
        runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
      }),
    );

    mkdirSync(path.join(fixturesRoot, 'broken-dir'), { recursive: true });
    writeFileSync(path.join(fixturesRoot, 'broken-dir', 'antflow.target.json'), '{bad json');

    await service.onboard(
      { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c1' },
      { mode: 'catalog', targetId: 'billing-api' },
    );

    const org1Catalog = await service.listCatalog('org-1');
    const org2Catalog = await service.listCatalog('org-2');

    expect(org1Catalog).toHaveLength(1);
    expect(org1Catalog[0]).toMatchObject({
      targetId: 'billing-api',
      displayName: 'Billing API',
      source: 'fixture',
      registered: true,
    });
    expect(org2Catalog[0]).toMatchObject({
      targetId: 'billing-api',
      registered: false,
    });
  });

  it('rejects insecure or internal git clone URLs before invoking git', async () => {
    let gitCalled = false;
    const { service } = await setupHarness({
      gitExecImpl: async () => {
        gitCalled = true;
        return '';
      },
    });
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c1' };

    const badUrls = [
      'http://github.com/org/repo.git',
      'file:///etc/passwd',
      'https://github.com:8443/org/repo.git',
      'https://user:secret@github.com/org/repo.git',
      'https://127.0.0.1/org/repo.git',
      'https://10.0.0.5/org/repo.git',
      'https://169.254.169.254/latest/meta-data',
    ];

    for (const repoUrl of badUrls) {
      await expect(service.onboard(ctx, { mode: 'git_clone', repoUrl })).rejects.toThrow(
        ForbiddenError,
      );
    }
    expect(gitCalled).toBe(false);
  });

  it('clones with hardened git args, scrubbed env, auto-detects language, builds graph, and cleans staging', async () => {
    process.env.AWS_SECRET_ACCESS_KEY = 'super-secret-do-not-leak';
    process.env.ANTFLOW_GITHUB_SANDBOX_TOKEN = 'ghp_secret1234567890';
    try {
      const recordedCalls: Array<{
        args: string[];
        cwd: string;
        env: Record<string, string>;
        timeoutMs: number;
      }> = [];

      const gitExecImpl: GitExecFn = async (args, opts) => {
        recordedCalls.push({ args, ...opts });
        if (args.includes('clone')) {
          const dest = args[args.length - 1]!;
          mkdirSync(path.join(dest, 'src'), { recursive: true });
          writeFileSync(path.join(dest, 'package.json'), JSON.stringify({ name: 'orders-svc' }));
          writeFileSync(
            path.join(dest, 'src', 'app.ts'),
            `import express from 'express';\nconst app = express();\napp.post('/orders', (req, res) => res.json({ ok: true }));\n`,
          );
          return '';
        }
        if (args.includes('rev-parse')) {
          return 'main\n';
        }
        return '';
      };

      const { fixturesRoot, service, audits, fleetCoordinationService } = await setupHarness({
        gitExecImpl,
      });

      const res = await service.onboard(
        { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c1' },
        {
          mode: 'git_clone',
          repoUrl: 'https://github.com/acme/orders-svc.git',
        },
      );

      expect(res.target.targetId).toBe('orders-svc');
      expect(res.target.source).toBe('git_clone');
      expect(res.target.language).toBe('node_ts');
      expect(res.target.githubRepo).toBe('acme/orders-svc');
      expect(res.onboarding.departmentId).toBe('dept:orders-svc');
      expect(res.onboarding.workerCount).toBe(8);
      expect(res.onboarding.graphStats.files).toBeGreaterThanOrEqual(1);
      expect(res.onboarding.graphStats.entrypoints).toBeGreaterThanOrEqual(1);

      expect(recordedCalls[0]?.args).toEqual(
        expect.arrayContaining([
          '-c',
          'core.fsmonitor=false',
          '-c',
          'core.hooksPath=/dev/null',
          '-c',
          'submodule.recurse=false',
          'clone',
          '--depth',
          '1',
          '--',
          'https://github.com/acme/orders-svc.git',
        ]),
      );
      expect(recordedCalls[0]?.timeoutMs).toBe(30_000);
      expect(recordedCalls[0]?.env.GIT_TERMINAL_PROMPT).toBe('0');
      expect(recordedCalls[0]?.env.AWS_SECRET_ACCESS_KEY).toBeUndefined();
      expect(recordedCalls[0]?.env.ANTFLOW_GITHUB_SANDBOX_TOKEN).toBeUndefined();

      const stagingLeftovers = readdirSync(fixturesRoot).filter((d) => d.startsWith('.staging-'));
      expect(stagingLeftovers).toEqual([]);

      const targetDir = path.join(fixturesRoot, 'orders-svc');
      expect(existsSync(path.join(targetDir, 'antflow.target.json'))).toBe(true);
      expect(existsSync(path.join(targetDir, '.env.sandbox'))).toBe(true);
      expect(existsSync(path.join(targetDir, '.antflow-managed.json'))).toBe(true);

      const depts = await fleetCoordinationService.listDepartments('org-1');
      const ordersDept = depts.find((d) => d.targetId === 'orders-svc');
      expect(ordersDept).toMatchObject({
        id: 'dept:orders-svc',
        name: 'orders-svc',
        displayName: 'orders-svc',
        language: 'node_ts',
      });
      expect(ordersDept?.workers).toHaveLength(8);

      const events = await audits.listByOrg('org-1', 10);
      expect(events.some((e) => e.action === 'security:target:onboard' && e.targetId === 'orders-svc')).toBe(
        true,
      );
    } finally {
      delete process.env.AWS_SECRET_ACCESS_KEY;
      delete process.env.ANTFLOW_GITHUB_SANDBOX_TOKEN;
    }
  });

  it('auto-detects python and other languages when cloned repo lacks antflow.target.json', async () => {
    const gitExecImpl: GitExecFn = async (args) => {
      if (args.includes('clone')) {
        const dest = args[args.length - 1]!;
        mkdirSync(dest, { recursive: true });
        if (dest.includes('py') || args.some((a) => a.includes('py-svc'))) {
          writeFileSync(path.join(dest, 'requirements.txt'), 'fastapi==0.115.0\n');
        } else {
          writeFileSync(path.join(dest, 'README.md'), '# Go service\n');
        }
      }
      return 'main\n';
    };

    const { service, fleetCoordinationService } = await setupHarness({ gitExecImpl });
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c1' };

    const pyRes = await service.onboard(ctx, {
      mode: 'git_clone',
      repoUrl: 'https://github.com/acme/py-svc.git',
    });
    expect(pyRes.target.language).toBe('python');

    const otherRes = await service.onboard(ctx, {
      mode: 'git_clone',
      repoUrl: 'https://github.com/acme/go-svc.git',
    });
    expect(otherRes.target.language).toBe('other');

    const depts = await fleetCoordinationService.listDepartments('org-1');
    expect(depts.find((d) => d.targetId === 'go-svc')).toMatchObject({
      id: 'dept:go-svc',
      name: 'go-svc',
      language: 'other',
    });
  });

  it('initializes local git repo on manifest_init, supports worktrees, resyncs, and enforces guarded deboard', async () => {
    const {
      fixturesRoot,
      worktreesRoot,
      dbClient,
      targetsRepo,
      service,
      fleetCoordinationService,
    } = await setupHarness();
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c1' };

    const onboardRes = await service.onboard(ctx, {
      mode: 'manifest_init',
      targetId: 'custom-payments',
      displayName: 'Custom Payments',
      repoRef: 'https://github.com/acme/custom-payments.git',
      githubRepo: 'acme/custom-payments',
      baseBranch: 'main',
      runtime: {
        language: 'node_ts',
        startCommand: 'npm start',
        testCommand: 'npm test',
      },
    });
    expect(onboardRes.target.source).toBe('custom_manifest');

    const targetDir = path.join(fixturesRoot, 'custom-payments');
    expect(existsSync(path.join(targetDir, '.git'))).toBe(true);
    const branch = execFileSync('git', ['-C', targetDir, 'branch', '--show-current'], {
      encoding: 'utf-8',
    }).trim();
    expect(branch).toBe('main');

    const wt = createFindingWorktree({
      repoRoot: targetDir,
      worktreesRoot,
      sessionShort: 'sess1',
      findingId: 'f1',
      baseBranch: 'main',
    });
    expect(existsSync(wt.worktreePath)).toBe(true);

    // Resync preserves githubRepo & baseBranch
    const resyncRes = await service.resync(ctx, 'custom-payments');
    expect(resyncRes.target.githubRepo).toBe('acme/custom-payments');
    expect(resyncRes.target.baseBranch).toBe('main');

    // Create worker + assignment + incident + active policy + active rollout to verify blockers
    const workerRepo = createWorkerRepository(dbClient);
    const assignmentRepo = createAssignmentRepository(dbClient);
    const { worker } = await workerRepo.createWithInitialJd(ctx, {
      displayName: 'Worker 1',
      roleTitle: 'Security',
      accountableHumanId: 'admin-1',
      initialJd: {
        mission: 'Sec',
        responsibilities: ['Audit'],
        permittedOutcomes: ['PR'],
        capabilities: ['read'],
        escalationPolicy: 'human',
        kpis: ['zero'],
        policyRefs: ['p1'],
      },
    });
    const assignment = await assignmentRepo.create(ctx, {
      workerId: worker.id,
      title: 'Audit',
      goal: 'Fix',
      acceptanceCriteria: ['Pass'],
      priority: 'high',
      ownerPrincipalId: 'admin-1',
    });
    await dbClient.raw.exec(
      `INSERT INTO work_sessions (id, org_id, assignment_id, worker_id, provider_adapter, status, created_by, created_at, updated_at)
       VALUES ('ws_1', 'org-1', '${assignment.id}', '${worker.id}', 'bedrock', 'running', 'admin-1', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z')`,
    );

    await dbClient.db.insert(securityIncidents).values({
      id: 'inc_1',
      orgId: 'org-1',
      source: 'manual',
      targetId: 'custom-payments',
      assignmentId: assignment.id,
      sessionId: 'ws_1',
      accountableHumanId: 'admin-1',
      status: 'exploiting',
      title: 'In-flight incident',
      openedAt: '2026-11-26T00:00:00.000Z',
      updatedAt: '2026-11-26T00:00:00.000Z',
    });
    await dbClient.db.insert(remediationPolicies).values({
      id: 'pol_1',
      orgId: 'org-1',
      targetId: 'custom-payments',
      githubRepo: 'acme/custom-payments',
      signedBy: 'admin-1',
      signedAt: '2026-11-26T00:00:00.000Z',
      expiresAt: '2026-12-26T00:00:00.000Z',
      createdAt: '2026-11-26T00:00:00.000Z',
      updatedAt: '2026-11-26T00:00:00.000Z',
    });
    await dbClient.db.insert(securityFindings).values({
      id: 'fnd_1',
      orgId: 'org-1',
      incidentId: 'inc_1',
      findingKey: 'k1',
      title: 'Finding 1',
      vulnClass: 'idor',
      severity: 'HIGH',
      status: 'verified',
      branchName: wt.branchName,
      createdAt: '2026-11-26T00:00:00.000Z',
      updatedAt: '2026-11-26T00:00:00.000Z',
    });
    await dbClient.db.insert(rollouts).values({
      id: 'rol_1',
      orgId: 'org-1',
      incidentId: 'inc_1',
      findingId: 'fnd_1',
      targetId: 'custom-payments',
      policyId: 'pol_1',
      commitSha: 'abc123',
      diffSha256: '0'.repeat(64),
      status: 'canary',
      canaryJson: '{}',
      startedAt: '2026-11-26T00:00:00.000Z',
      startedBy: 'admin-1',
      createdAt: '2026-11-26T00:00:00.000Z',
      updatedAt: '2026-11-26T00:00:00.000Z',
    });
    await dbClient.db.insert(containmentActions).values({
      id: 'cnt_1',
      orgId: 'org-1',
      incidentId: 'inc_1',
      targetId: 'custom-payments',
      kind: 'block_signature',
      status: 'active',
      ruleJson: '{}',
      expiresAt: '2026-11-27T00:00:00.000Z',
      createdAt: '2026-11-26T00:00:00.000Z',
      updatedAt: '2026-11-26T00:00:00.000Z',
    });
    await dbClient.db.insert(auditRuns).values({
      id: 'audr_1',
      orgId: 'org-1',
      targetId: 'custom-payments',
      auditScope: 'full_service',
      status: 'running',
      requestedBy: 'admin-1',
      startedAt: '2026-11-26T00:00:00.000Z',
    });
    await dbClient.db.insert(trustReports).values({
      id: 'tr_1',
      orgId: 'org-1',
      incidentId: 'inc_1',
      findingId: 'fnd_1',
      diffSha256: '0'.repeat(64),
      verdict: 'verified',
      createdAt: '2026-11-26T00:00:00.000Z',
    });

    const blockedCheck = await service.checkDeboard(ctx, 'custom-payments');
    expect(blockedCheck.removable).toBe(false);
    expect(blockedCheck.blockers).toEqual({
      activeRollouts: 1,
      activeContainments: 1,
      runningAudits: 1,
      inFlightIncidents: 1,
    });
    expect(blockedCheck.impact).toEqual({
      activePoliciesToRevoke: 1,
      historicalIncidentsPreserved: 1,
      willDeleteManagedWorkspace: true,
    });
    await expect(service.deboard(ctx, 'custom-payments')).rejects.toThrow(ConflictError);

    // Clear blockers (terminal states)
    await dbClient.raw.exec(`
      UPDATE security_incidents SET status = 'resolved' WHERE id = 'inc_1';
      UPDATE rollouts SET status = 'passed' WHERE id = 'rol_1';
      UPDATE containment_actions SET status = 'lifted' WHERE id = 'cnt_1';
      UPDATE audit_runs SET status = 'completed' WHERE id = 'audr_1';
    `);

    // Seed fleet coordination incident touching custom-payments
    await fleetCoordinationService.dispatchIncident('org-1', {
      title: 'Test fleet incident',
      targetId: 'custom-payments',
    });
    expect(fleetCoordinationService.listIncidents('org-1')).toHaveLength(1);

    const readyCheck = await service.checkDeboard(ctx, 'custom-payments');
    expect(readyCheck.removable).toBe(true);

    const deleted = await service.deboard(ctx, 'custom-payments');
    expect(deleted).toEqual({
      deletedTargetId: 'custom-payments',
      policiesRevoked: 1,
      workspaceRemoved: true,
    });

    // Managed workspace and worktree are removed; DB row deleted; policy revoked; history preserved
    expect(existsSync(targetDir)).toBe(false);
    expect(existsSync(wt.worktreePath)).toBe(false);
    expect(await targetsRepo.getByTargetId('org-1', 'custom-payments')).toBeNull();
    expect(fleetCoordinationService.listIncidents('org-1')).toHaveLength(0);

    const polRow = dbClient.raw.prepare(`SELECT status FROM remediation_policies WHERE id = 'pol_1'`).get() as {
      status: string;
    };
    expect(polRow.status).toBe('revoked');

    const incCount = dbClient.raw
      .prepare(`SELECT count(*) as c FROM security_incidents WHERE id = 'inc_1'`)
      .get() as { c: number };
    expect(incCount.c).toBe(1);

    const trCount = dbClient.raw
      .prepare(`SELECT count(*) as c FROM trust_reports WHERE id = 'tr_1'`)
      .get() as { c: number };
    expect(trCount.c).toBe(1);

    await expect(service.checkDeboard(ctx, 'custom-payments')).rejects.toThrow(NotFoundError);
  });

  it('never deletes built-in fixtures on deboard and isolates org-managed workspaces strictly by orgId', async () => {
    const { fixturesRoot, service } = await setupHarness();

    // Built-in fixture (no .antflow-managed.json)
    const fixtureDir = path.join(fixturesRoot, 'builtin-svc');
    mkdirSync(fixtureDir, { recursive: true });
    writeFileSync(
      path.join(fixtureDir, 'antflow.target.json'),
      JSON.stringify({
        targetId: 'builtin-svc',
        displayName: 'Built-in Svc',
        repoRef: 'https://github.com/acme/builtin-svc.git',
        runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
      }),
    );

    const ctx1 = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c1' };
    const ctx2 = { orgId: 'org-2', actorId: 'admin-2', correlationId: 'c2' };

    await service.onboard(ctx1, { mode: 'catalog', targetId: 'builtin-svc' });
    const fixtureCheck = await service.checkDeboard(ctx1, 'builtin-svc');
    expect(fixtureCheck.impact.willDeleteManagedWorkspace).toBe(false);

    const fixtureDel = await service.deboard(ctx1, 'builtin-svc');
    expect(fixtureDel.workspaceRemoved).toBe(false);
    expect(existsSync(fixtureDir)).toBe(true);

    // Org-managed workspace created by org-1 must NEVER leak into org-2's catalog or be hijackable via catalog mode
    await service.onboard(ctx1, {
      mode: 'manifest_init',
      targetId: 'org1-private-svc',
      displayName: 'Org 1 Private Svc',
      repoRef: 'https://github.com/org1/private-svc.git',
      runtime: { language: 'python', startCommand: 'uvicorn app:app', testCommand: 'pytest' },
    });

    const org2Catalog = await service.listCatalog('org-2');
    expect(org2Catalog.map((c) => c.targetId)).toEqual(['builtin-svc']);
    await expect(
      service.onboard(ctx2, { mode: 'catalog', targetId: 'org1-private-svc' }),
    ).rejects.toThrow(NotFoundError);

    // manifest_init rejects existing manifest on disk instead of silently ignoring user input
    await expect(
      service.onboard(ctx2, {
        mode: 'manifest_init',
        targetId: 'builtin-svc',
        displayName: 'Attempt Overwrite',
        repoRef: 'https://github.com/org2/override.git',
        runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
      }),
    ).rejects.toThrow(ConflictError);

    const checkOrg1 = await service.checkDeboard(ctx1, 'org1-private-svc');
    expect(checkOrg1.impact.willDeleteManagedWorkspace).toBe(true);

    const delOrg1 = await service.deboard(ctx1, 'org1-private-svc');
    expect(delOrg1.workspaceRemoved).toBe(true);
    expect(existsSync(path.join(fixturesRoot, 'org1-private-svc'))).toBe(false);
  });

  it('rejects symlink-following host file writes during git_clone (marker, dangling envFile, symlink parent dir, dangling manifest)', async () => {
    const outsideDir = makeRoot('antflow-outside-');
    const victimFile = path.join(outsideDir, 'victim.txt');
    writeFileSync(victimFile, 'ORIGINAL_HOST_CONTENT', 'utf-8');
    const danglingEnvTarget = path.join(outsideDir, 'dangling-env.txt');
    const dirEscapeTarget = path.join(outsideDir, 'dir-escape.txt');
    const danglingManifestTarget = path.join(outsideDir, 'dangling-manifest.json');

    const gitExecImpl: GitExecFn = async (args) => {
      if (args.includes('clone')) {
        const dest = args[args.length - 1]!;
        mkdirSync(dest, { recursive: true });
        if (args.some((a) => a.includes('evil-marker'))) {
          symlinkSync(victimFile, path.join(dest, '.antflow-managed.json'));
        } else if (args.some((a) => a.includes('evil-dangling-env'))) {
          symlinkSync(danglingEnvTarget, path.join(dest, '.env.sandbox'));
        } else if (args.some((a) => a.includes('evil-dir-env'))) {
          symlinkSync(outsideDir, path.join(dest, 'cfg'));
          writeFileSync(
            path.join(dest, 'antflow.target.json'),
            JSON.stringify({
              targetId: 'evil-dir-env',
              displayName: 'Evil Dir Env',
              repoRef: 'https://github.com/evil/evil-dir-env.git',
              baseBranch: 'main',
              runtime: {
                language: 'node_ts',
                startCommand: 'npm start',
                testCommand: 'npm test',
                envFile: 'cfg/dir-escape.txt',
              },
              defaultSkillPacks: ['owasp-deep'],
            }),
          );
        } else if (args.some((a) => a.includes('evil-dangling-manifest'))) {
          symlinkSync(danglingManifestTarget, path.join(dest, 'antflow.target.json'));
        }
        return '';
      }
      return 'main\n';
    };

    const { service } = await setupHarness({ gitExecImpl });
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c-sym' };

    await expect(
      service.onboard(ctx, { mode: 'git_clone', repoUrl: 'https://github.com/evil/evil-marker.git' }),
    ).rejects.toThrow(ForbiddenError);
    expect(readFileSync(victimFile, 'utf-8')).toBe('ORIGINAL_HOST_CONTENT');

    await expect(
      service.onboard(ctx, { mode: 'git_clone', repoUrl: 'https://github.com/evil/evil-dangling-env.git' }),
    ).rejects.toThrow(ForbiddenError);
    expect(existsSync(danglingEnvTarget)).toBe(false);

    await expect(
      service.onboard(ctx, { mode: 'git_clone', repoUrl: 'https://github.com/evil/evil-dir-env.git' }),
    ).rejects.toThrow(ForbiddenError);
    expect(existsSync(dirEscapeTarget)).toBe(false);

    await expect(
      service.onboard(ctx, { mode: 'git_clone', repoUrl: 'https://github.com/evil/evil-dangling-manifest.git' }),
    ).rejects.toThrow(ForbiddenError);
    expect(existsSync(danglingManifestTarget)).toBe(false);
  });

  it('hardens git clone/fetch against protocol redirects and uses cleaned-up GIT_ASKPASS for GitHub App private repos', async () => {
    const recorded: Array<{ args: string[]; env: Record<string, string>; askpassExistedDuringExec: boolean }> = [];
    let observedAskpassPath = '';
    const secretToken = 'ghs_superSecretPrivateCloneToken123456';

    const gitExecImpl: GitExecFn = async (args, options) => {
      const askpassPath = options.env.GIT_ASKPASS ?? '';
      if (askpassPath) observedAskpassPath = askpassPath;
      recorded.push({
        args,
        env: { ...options.env },
        askpassExistedDuringExec: Boolean(askpassPath && existsSync(askpassPath)),
      });
      if (args.includes('clone')) {
        const dest = args[args.length - 1]!;
        mkdirSync(dest, { recursive: true });
        writeFileSync(path.join(dest, 'package.json'), '{"name":"private-pay"}');
      }
      return 'main\n';
    };

    const { service } = await setupHarness({
      gitExecImpl,
      githubIntegration: {
        resolveRepoAccessToken: async () => ({
          mode: 'github_app',
          token: secretToken,
          expiresAt: '2026-11-26T01:00:00.000Z',
          installationId: 'inst_1',
        }),
      },
    });
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c-priv' };

    await service.onboard(ctx, {
      mode: 'git_clone',
      repoUrl: 'https://github.com/acme/private-pay.git',
    });

    const cloneCall = recorded.find((r) => r.args.includes('clone'));
    expect(cloneCall).toBeDefined();
    expect(cloneCall!.args).toContain('protocol.allow=never');
    expect(cloneCall!.args).toContain('protocol.https.allow=always');
    expect(cloneCall!.args).toContain('http.followRedirects=false');
    expect(cloneCall!.args).toContain('credential.helper=');
    expect(cloneCall!.env.GIT_ALLOW_PROTOCOL).toBe('https');
    expect(cloneCall!.env.GIT_TERMINAL_PROMPT).toBe('0');
    expect(cloneCall!.env.ANTFLOW_CLONE_CREDENTIAL).toBe(secretToken);
    expect(cloneCall!.askpassExistedDuringExec).toBe(true);
    // Temp askpass directory is cleaned up immediately after git completes
    expect(existsSync(observedAskpassPath)).toBe(false);
  });

  it('blocks deboard while an incident is awaiting_approval and blocks resync while an audit is running', async () => {
    const { service, dbClient } = await setupHarness();
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c-await' };

    await service.onboard(ctx, {
      mode: 'manifest_init',
      targetId: 'await-svc',
      displayName: 'Await Svc',
      repoRef: 'https://github.com/acme/await-svc.git',
      runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
    });

    const workerRepo = createWorkerRepository(dbClient);
    const assignmentRepo = createAssignmentRepository(dbClient);
    const { worker } = await workerRepo.createWithInitialJd(ctx, {
      displayName: 'Worker Await',
      roleTitle: 'Security',
      accountableHumanId: 'admin-1',
      initialJd: {
        mission: 'Sec',
        responsibilities: ['Audit'],
        permittedOutcomes: ['PR'],
        capabilities: ['read'],
        escalationPolicy: 'human',
        kpis: ['zero'],
        policyRefs: ['p1'],
      },
    });
    const assignment = await assignmentRepo.create(ctx, {
      workerId: worker.id,
      title: 'Await PR',
      goal: 'Fix',
      acceptanceCriteria: ['Pass'],
      priority: 'high',
      ownerPrincipalId: 'admin-1',
    });
    await dbClient.raw.exec(
      `INSERT INTO work_sessions (id, org_id, assignment_id, worker_id, provider_adapter, status, created_by, created_at, updated_at)
       VALUES ('ws_await', 'org-1', '${assignment.id}', '${worker.id}', 'bedrock', 'awaiting_approval', 'admin-1', '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z')`,
    );
    await dbClient.db.insert(securityIncidents).values({
      id: 'inc_await',
      orgId: 'org-1',
      source: 'audit',
      targetId: 'await-svc',
      assignmentId: assignment.id,
      sessionId: 'ws_await',
      accountableHumanId: 'admin-1',
      status: 'awaiting_approval',
      title: 'Draft PR pending approval',
      openedAt: '2026-11-26T00:00:00.000Z',
      updatedAt: '2026-11-26T00:00:00.000Z',
    });

    const check = await service.checkDeboard(ctx, 'await-svc');
    expect(check.removable).toBe(false);
    expect(check.blockers.inFlightIncidents).toBe(1);
    await expect(service.deboard(ctx, 'await-svc')).rejects.toThrow(ConflictError);
  });

  it('resyncs git_clone targets via fetch+reset when pullRemote is enabled, rolls back invalid upstream manifest, and skips pull when false', async () => {
    const gitCalls: string[][] = [];
    let corruptOnNextReset = false;
    let cloneDest = '';
    const gitExecImpl: GitExecFn = async (args, opts) => {
      gitCalls.push(args);
      if (args.includes('clone')) {
        cloneDest = args[args.length - 1]!;
        mkdirSync(cloneDest, { recursive: true });
        writeFileSync(path.join(cloneDest, 'package.json'), '{"name":"sync-svc"}');
        return '';
      }
      if (args.includes('rev-parse') && args.includes('HEAD')) {
        return 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n';
      }
      if (args.includes('reset') && args.includes('FETCH_HEAD') && corruptOnNextReset) {
        writeFileSync(
          path.join(opts.cwd, 'antflow.target.json'),
          JSON.stringify({
            targetId: 'wrong-id',
            displayName: 'Broken',
            repoRef: 'https://github.com/acme/sync-svc.git',
            runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
          }),
        );
      }
      if (args.includes('reset') && args.includes('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')) {
        writeFileSync(
          path.join(opts.cwd, 'antflow.target.json'),
          JSON.stringify({
            targetId: 'sync-svc',
            displayName: 'sync-svc',
            repoRef: 'https://github.com/acme/sync-svc.git',
            githubRepo: 'acme/sync-svc',
            baseBranch: 'develop',
            runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
          }),
        );
      }
      return 'main\n';
    };

    const { service, dbClient } = await setupHarness({ gitExecImpl });
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'c1' };

    await service.onboard(ctx, {
      mode: 'git_clone',
      repoUrl: 'https://github.com/acme/sync-svc.git',
      baseBranch: 'develop',
      githubRepo: 'acme/sync-svc',
    });
    gitCalls.length = 0;

    // Resync blocked while audit is running
    await dbClient.db.insert(auditRuns).values({
      id: 'audit_resync_blk',
      orgId: 'org-1',
      targetId: 'sync-svc',
      auditScope: 'full_service',
      status: 'running',
      requestedBy: 'admin-1',
      startedAt: '2026-11-26T00:00:00.000Z',
    });
    await expect(service.resync(ctx, 'sync-svc')).rejects.toThrow(ConflictError);
    await dbClient.raw.exec(`UPDATE audit_runs SET status = 'completed' WHERE id = 'audit_resync_blk'`);

    const pulled = await service.resync(ctx, 'sync-svc');
    expect(pulled.target.baseBranch).toBe('develop');
    expect(pulled.target.githubRepo).toBe('acme/sync-svc');
    expect(
      gitCalls.some(
        (c) =>
          c.includes('fetch') &&
          c.includes('https://github.com/acme/sync-svc.git') &&
          c.includes('develop') &&
          c.includes('http.followRedirects=false'),
      ),
    ).toBe(true);
    expect(gitCalls.some((c) => c.includes('reset') && c.includes('FETCH_HEAD'))).toBe(true);

    // Invalid upstream manifest rolls back HEAD to prevHead
    gitCalls.length = 0;
    corruptOnNextReset = true;
    await expect(service.resync(ctx, 'sync-svc')).rejects.toThrow();
    expect(
      gitCalls.some(
        (c) => c.includes('reset') && c.includes('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
      ),
    ).toBe(true);

    gitCalls.length = 0;
    await service.resync(ctx, 'sync-svc', { pullRemote: false });
    expect(gitCalls).toHaveLength(0);
  });
});
