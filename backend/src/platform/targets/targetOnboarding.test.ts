import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createOrganizationRepository } from '../auth/organization.repository';
import { createAuditRepository } from '../../core/audit/auditRepository';
import { ConflictError, ForbiddenError, NotFoundError } from '../../core/errors';
import { CryptoTokenGenerator, createVaultCrypto, SystemClock } from '../../core/security';
import { createDatabaseClient } from '../../db/client';
import {
  assignments,
  auditRuns,
  containmentActions,
  digitalWorkers,
  remediationPolicies,
  rollouts,
  securityFindings,
  securityIncidents,
  threatBulletins,
  threatHuntRuns,
} from '../../db/schema';
import { FleetGraphService } from '../fleet/fleetGraph.service';
import { createTargetArchitectureProfileStore } from '../../workforce/harness/architectureMemory';
import { FleetCoordinationService } from '../fleet/fleetCoordination.service';
import { createGatewayControl } from '../../shield/gateway/gatewayControl';
import { computeCommittedDiffSha256 } from './findingWorktreeResolver';
import { createFindingWorktree, GIT_SAFE_ARGS } from './targetRegistry';
import { TargetOnboardingService, type GitExecFn } from './targetOnboarding.service';
import { createSecurityTargetsRepository } from './targets.repository';

describe('TargetOnboardingService — CI/CD YAML, Vaulted .env, Gateway Sync & Deboard Safety', () => {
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
      resolveRepoAccessToken: (
        orgId: string,
        repo: string,
      ) => Promise<{
        mode: 'github_app';
        token: string;
        expiresAt: string;
        installationId: string;
      } | null>;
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
    const vaultCrypto = createVaultCrypto({ inMemory: true });
    const gateway = createGatewayControl({
      dbClient,
      clock,
      tokenGenerator: new CryptoTokenGenerator(),
    });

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

    const fleetGraphService = new FleetGraphService({
      fixturesRoot,
      targetsRepo,
      vaultCrypto,
    });
    const fleetCoordinationService = new FleetCoordinationService(fleetGraphService, targetsRepo);
    const service = new TargetOnboardingService({
      targetsRepo,
      orgRepo,
      audits,
      clock,
      fixturesRoot,
      worktreesRoot,
      vaultCrypto,
      gateway,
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
      vaultCrypto,
      gateway,
      fleetGraphService,
      fleetCoordinationService,
      service,
    };
  }

  function simulateCloneWithFiles(files: Record<string, string>, branch = 'main'): GitExecFn {
    return (args) => {
      if (args.includes('clone')) {
        const destDir = args[args.length - 1]!;
        execFileSync('git', ['init', '-b', branch, destDir]);
        execFileSync('git', ['-C', destDir, 'config', 'user.email', 'dev@mopay.local']);
        execFileSync('git', ['-C', destDir, 'config', 'user.name', 'MoPay Dev']);
        for (const [relPath, content] of Object.entries(files)) {
          const full = path.join(destDir, relPath);
          mkdirSync(path.dirname(full), { recursive: true });
          writeFileSync(full, content, 'utf-8');
        }
        execFileSync('git', ['-C', destDir, 'add', '.']);
        execFileSync('git', ['-C', destDir, 'commit', '-m', 'initial commit']);
        return '';
      }
      if (args.includes('rev-parse')) {
        return `${branch}\n`;
      }
      if (args.includes('fetch') || args.includes('reset')) {
        return '';
      }
      return '';
    };
  }

  it('clones HTTPS repo cleanly (zero untracked files in git status), compiles YAML, vaults .env, stitches FleetGraph via vaulted .env, and wires Shield Gateway', async () => {
    const gitCalls: Array<{ args: string[]; env: Record<string, string> }> = [];
    const baseClone = simulateCloneWithFiles({
      'package.json': JSON.stringify({
        name: 'mopay-checkout',
        scripts: { start: 'node src/server.js', test: 'vitest run' },
      }),
      'package-lock.json': JSON.stringify({ name: 'mopay-checkout', lockfileVersion: 3 }),
      'src/server.ts': `
import express from 'express';
const app = express();
app.post('/pay', async (_req, res) => {
  await fetch(\`\${process.env.LEDGER_URL}/internal/debit\`, { method: 'POST' });
  res.json({ ok: true });
});
`,
    });

    const { fixturesRoot, service, gateway, targetsRepo } = await setupHarness({
      githubIntegration: {
        resolveRepoAccessToken: async () => ({
          mode: 'github_app',
          token: 'ghs_secret_install_token_999',
          expiresAt: '2026-12-01T00:00:00Z',
          installationId: 'inst_1',
        }),
      },
      gitExecImpl: async (args, options) => {
        gitCalls.push({ args, env: options.env });
        return baseClone(args, options);
      },
    });

    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'corr-onboard-1' };

    const checkoutRes = await service.onboard(ctx, {
      repoUrl: 'https://github.com/mopay-org/mopay-checkout.git',
      pipelineYaml: `
version: 1
service:
  name: MoPay Checkout
  language: node_ts
build:
  install: npm ci
run:
  command: npm run start
  port: 3001
  healthcheck: /healthz
test:
  command: npm test
gateway:
  upstreamUrl: https://mopay-checkout.azurecontainerapps.io
`,
      envText: `
PORT=3001
LEDGER_URL=http://mopay-ledger:3002
INTERNAL_SECRET=top_secret_signing_key_abc123
`,
    });

    expect(checkoutRes.target.targetId).toBe('mopay-checkout');
    expect(checkoutRes.target.githubRepo).toBe('mopay-org/mopay-checkout');
    expect(checkoutRes.target.hasEnvVars).toBe(true);
    expect(checkoutRes.target.envKeys).toEqual(['PORT', 'LEDGER_URL', 'INTERNAL_SECRET']);
    expect(checkoutRes.target.gatewayUpstreamUrl).toBe('https://mopay-checkout.azurecontainerapps.io');

    // Askpass token was passed via env, never in git argv, and cleaned up afterwards.
    const cloneCall = gitCalls.find((c) => c.args.includes('clone'))!;
    expect(cloneCall.args.join(' ')).not.toContain('ghs_secret_install_token_999');
    expect(cloneCall.env.GIT_ASKPASS).toBeDefined();
    expect(existsSync(cloneCall.env.GIT_ASKPASS!)).toBe(false);

    // Cloned repository working tree must stay 100% pristine (no antflow.target.json or .env.sandbox!).
    const checkoutDir = path.join(fixturesRoot, 'mopay-checkout');
    expect(existsSync(path.join(checkoutDir, 'antflow.target.json'))).toBe(false);
    expect(existsSync(path.join(checkoutDir, '.env.sandbox'))).toBe(false);
    const gitStatus = execFileSync('git', ['-C', checkoutDir, 'status', '--porcelain'], {
      encoding: 'utf-8',
    }).trim();
    expect(gitStatus).toBe('');

    // Staging dir cleaned up.
    expect(readdirSync(fixturesRoot).filter((d) => d.startsWith('.staging-'))).toEqual([]);

    // Encrypted .env at rest in SQLite never stores plaintext secret.
    const rawCipher = await targetsRepo.getEncryptedEnv('org-1', 'mopay-checkout');
    expect(rawCipher).toMatch(/^v1:/);
    expect(rawCipher).not.toContain('top_secret_signing_key_abc123');

    // Shield Gateway route was wired automatically!
    expect(gateway.status('org-1', 'mopay-checkout')?.stable).toBe(
      'https://mopay-checkout.azurecontainerapps.io/',
    );

    // Onboard peer ledger repo (Python) and verify cross-service link stitched via vaulted LEDGER_URL!
    const ledgerClone = simulateCloneWithFiles({
      'requirements.txt': 'fastapi==0.115.0\n',
      'app.py': `
from fastapi import FastAPI
app = FastAPI()

@app.post("/internal/debit")
def debit():
    return {"debited": True}
`,
    });
    const { service: ledgerOnboarder } = {
      service: new TargetOnboardingService({
        targetsRepo,
        orgRepo: createOrganizationRepository(checkoutRes ? (await setupHarness()).dbClient : null as never),
        audits: (await setupHarness()).audits,
        clock: new SystemClock(),
        fixturesRoot,
        gitExecImpl: ledgerClone,
      }),
    };
    void ledgerOnboarder;

    // Update gitExec via a second service sharing the exact same DB/FleetGraph to onboard ledger
    const servicePeer = new TargetOnboardingService({
      targetsRepo,
      orgRepo: service['deps'].orgRepo,
      audits: service['deps'].audits,
      clock: service['deps'].clock,
      fixturesRoot,
      vaultCrypto: service['deps'].vaultCrypto,
      gateway,
      fleetGraphService: service['deps'].fleetGraphService,
      fleetCoordinationService: service['deps'].fleetCoordinationService,
      gitExecImpl: ledgerClone,
    });

    const ledgerRes = await servicePeer.onboard(ctx, {
      repoUrl: 'https://github.com/mopay-org/mopay-ledger.git',
    });
    expect(ledgerRes.target.language).toBe('python');
    expect(ledgerRes.onboarding.connectedServices).toContain('mopay-checkout');
    expect(ledgerRes.onboarding.crossServiceLinksCount).toBeGreaterThanOrEqual(1);

    // Update config: change YAML & clear upstream -> Gateway removes route while preserving .env!
    const updatedCfg = await service.updateConfig(ctx, 'mopay-checkout', {
      pipelineYaml: `
version: 1
service:
  name: MoPay Checkout v2
  language: node_ts
run:
  command: node dist/main.js
  port: 3005
  healthcheck: /readyz
test:
  command: npm run test:ci
`,
    });
    expect(updatedCfg.target.displayName).toBe('MoPay Checkout v2');
    expect(updatedCfg.target.hasEnvVars).toBe(true);
    expect(updatedCfg.target.gatewayUpstreamUrl).toBeNull();
    expect(gateway.status('org-1', 'mopay-checkout')).toBeNull();
  });

  it('rejects non-HTTPS, non-443, embedded-credential, and SSRF repository URLs', async () => {
    const { service } = await setupHarness();
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'corr-ssrf' };

    await expect(
      service.onboard(ctx, { repoUrl: 'http://github.com/acme/repo.git' }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.onboard(ctx, { repoUrl: 'https://github.com:8443/acme/repo.git' }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.onboard(ctx, { repoUrl: 'https://user:token@github.com/acme/repo.git' }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.onboard(ctx, { repoUrl: 'https://169.254.169.254/latest/meta-data' }),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.onboard(ctx, { repoUrl: 'https://127.0.0.1/repo.git' }),
    ).rejects.toThrow(ForbiddenError);
  });

  it('enforces deboard safety blockers, revokes active policies, cleans up worktrees, and removes managed workspace', async () => {
    const cloneImpl = simulateCloneWithFiles({
      'package.json': '{"name":"payments-svc"}\n',
      'src/index.ts': 'export const ok = true;\n',
    });
    const { dbClient, fixturesRoot, worktreesRoot, service, gateway } = await setupHarness({
      gitExecImpl: cloneImpl,
    });
    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'corr-deboard' };

    await service.onboard(ctx, {
      repoUrl: 'https://github.com/acme/payments-svc.git',
      pipelineYaml: `
version: 1
service:
  name: Payments Svc
  language: node_ts
run:
  command: npm start
test:
  command: npm test
gateway:
  upstreamUrl: https://payments-svc.azurecontainerapps.io
`,
    });

    const targetDir = path.join(fixturesRoot, 'payments-svc');
    const wt = createFindingWorktree({
      repoRoot: targetDir,
      worktreesRoot,
      sessionShort: 'inc123',
      findingId: 'bola-1',
      baseBranch: 'main',
    });
    expect(existsSync(wt.worktreePath)).toBe(true);

    // Seed an active policy and an active containment blocker
    const nowIso = new Date().toISOString();
    await dbClient.db.insert(digitalWorkers).values({
      id: 'wrk-1',
      orgId: 'org-1',
      displayName: 'Red',
      roleTitle: 'Red',
      accountableHumanId: 'admin-1',
      lifecycleState: 'active',
      createdBy: 'admin-1',
      updatedBy: 'admin-1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await dbClient.db.insert(assignments).values({
      id: 'asgn-1',
      orgId: 'org-1',
      workerId: 'wrk-1',
      requesterPrincipalId: 'admin-1',
      title: 'Audit',
      goal: 'Audit',
      acceptanceCriteriaJson: '[]',
      priority: 'high',
      status: 'done',
      ownerPrincipalId: 'admin-1',
      createdBy: 'admin-1',
      updatedBy: 'admin-1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    dbClient.raw
      .prepare(
        `INSERT INTO work_sessions (id, org_id, assignment_id, worker_id, provider_adapter, status, event_cursor, created_by, created_at, updated_at)
         VALUES ('sess-1', 'org-1', 'asgn-1', 'wrk-1', 'bedrock', 'completed', 0, 'admin-1', ?, ?)`,
      )
      .run(nowIso, nowIso);

    await dbClient.db.insert(securityIncidents).values({
      id: 'inc-1',
      orgId: 'org-1',
      source: 'audit',
      targetId: 'payments-svc',
      assignmentId: 'asgn-1',
      sessionId: 'sess-1',
      accountableHumanId: 'admin-1',
      status: 'resolved',
      severity: 'HIGH',
      title: 'Resolved historical incident',
      openedAt: nowIso,
      updatedAt: nowIso,
      closedAt: nowIso,
    });
    await dbClient.db.insert(securityFindings).values({
      id: 'find-1',
      orgId: 'org-1',
      incidentId: 'inc-1',
      findingKey: 'bola-1',
      title: 'BOLA',
      vulnClass: 'idor',
      severity: 'HIGH',
      status: 'published',
      branchName: wt.branchName,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await dbClient.db.insert(remediationPolicies).values({
      id: 'pol-1',
      orgId: 'org-1',
      targetId: 'payments-svc',
      githubRepo: 'acme/payments-svc',
      branchPrefix: 'antflow/fix-',
      status: 'active',
      signedBy: 'admin-1',
      signedAt: nowIso,
      expiresAt: '2027-01-01T00:00:00.000Z',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await dbClient.db.insert(containmentActions).values({
      id: 'cont-1',
      orgId: 'org-1',
      incidentId: 'inc-1',
      targetId: 'payments-svc',
      kind: 'block_signature',
      status: 'active',
      ruleJson: '{}',
      expiresAt: '2027-01-01T00:00:00.000Z',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await dbClient.db.insert(auditRuns).values({
      id: 'aud-done',
      orgId: 'org-1',
      targetId: 'payments-svc',
      auditScope: 'full_service',
      status: 'completed',
      hypothesesJson: '[]',
      incidentIdsJson: '[]',
      requestedBy: 'admin-1',
      startedAt: nowIso,
      completedAt: nowIso,
    });
    await dbClient.db.insert(rollouts).values({
      id: 'roll-done',
      orgId: 'org-1',
      incidentId: 'inc-1',
      findingId: 'find-1',
      targetId: 'payments-svc',
      policyId: 'pol-1',
      commitSha: 'deadbeef',
      diffSha256: 'abc',
      status: 'passed',
      canaryJson: '{}',
      startedAt: nowIso,
      startedBy: 'admin-1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    // Blocked while containment is active -> 409
    const blockedCheck = await service.checkDeboard(ctx, 'payments-svc');
    expect(blockedCheck.removable).toBe(false);
    expect(blockedCheck.blockers.activeContainments).toBe(1);
    await expect(service.deboard(ctx, 'payments-svc')).rejects.toThrow(ConflictError);

    // Lift containment -> now removable
    dbClient.raw.prepare("UPDATE containment_actions SET status = 'lifted' WHERE id = 'cont-1'").run();

    const deboardRes = await service.deboard(ctx, 'payments-svc');
    expect(deboardRes).toEqual({
      deletedTargetId: 'payments-svc',
      policiesRevoked: 1,
      workspaceRemoved: true,
    });
    expect(existsSync(targetDir)).toBe(false);
    expect(existsSync(wt.worktreePath)).toBe(false);
    expect(gateway.status('org-1', 'payments-svc')).toBeNull();
    await expect(service.getConfig(ctx, 'payments-svc')).rejects.toThrow(NotFoundError);
  });

  it('switches baseBranch with refs/heads/<nextBranch> intact for finding worktrees, blocks resync/branch-switch on inFlightIncidents, and cleans up threat_hunt_runs + architectureMemory', async () => {
    const bareOrigin = makeRoot('antflow-bare-origin-');
    const seedWork = makeRoot('antflow-seed-work-');
    const gitEnv = {
      PATH: process.env.PATH,
      HOME: seedWork,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Dev',
      GIT_AUTHOR_EMAIL: 'dev@example.com',
      GIT_COMMITTER_NAME: 'Dev',
      GIT_COMMITTER_EMAIL: 'dev@example.com',
    };
    execFileSync('git', [...GIT_SAFE_ARGS, 'init', '--bare', '-b', 'main', bareOrigin], { env: gitEnv });
    execFileSync('git', [...GIT_SAFE_ARGS, 'init', '-b', 'main', seedWork], { env: gitEnv });
    writeFileSync(path.join(seedWork, 'package.json'), '{"name":"branch-svc"}\n');
    writeFileSync(path.join(seedWork, 'index.ts'), 'export const branch = "main";\n');
    execFileSync('git', [...GIT_SAFE_ARGS, 'add', '.'], { cwd: seedWork, env: gitEnv });
    execFileSync('git', [...GIT_SAFE_ARGS, 'commit', '-m', 'main init'], { cwd: seedWork, env: gitEnv });
    execFileSync('git', [...GIT_SAFE_ARGS, 'remote', 'add', 'origin', bareOrigin], { cwd: seedWork, env: gitEnv });
    execFileSync('git', [...GIT_SAFE_ARGS, 'push', 'origin', 'main'], { cwd: seedWork, env: gitEnv });

    execFileSync('git', [...GIT_SAFE_ARGS, 'checkout', '-b', 'release/v2'], { cwd: seedWork, env: gitEnv });
    writeFileSync(path.join(seedWork, 'index.ts'), 'export const branch = "release/v2";\n');
    execFileSync('git', [...GIT_SAFE_ARGS, 'add', '.'], { cwd: seedWork, env: gitEnv });
    execFileSync('git', [...GIT_SAFE_ARGS, 'commit', '-m', 'release v2'], { cwd: seedWork, env: gitEnv });
    execFileSync('git', [...GIT_SAFE_ARGS, 'push', 'origin', 'release/v2'], { cwd: seedWork, env: gitEnv });

    const remoteUrl = 'https://github.com/acme/branch-svc.git';
    const archStore = createTargetArchitectureProfileStore();

    // Rewrite remote HTTPS URL to local bareOrigin inside gitExecImpl while running real git!
    const realGitWithLocalBare: GitExecFn = (args, options) => {
      const stripped: string[] = [];
      for (let i = 0; i < args.length; i += 1) {
        if (args[i] === '-c' && args[i + 1]?.startsWith('protocol.')) {
          i += 1;
          continue;
        }
        stripped.push(args[i] === remoteUrl ? bareOrigin : args[i]!);
      }
      const { GIT_ALLOW_PROTOCOL: _drop, ...restEnv } = options.env;
      return execFileSync('git', stripped, {
        cwd: options.cwd,
        env: restEnv,
        encoding: 'utf-8',
      });
    };

    const harness = await setupHarness({ gitExecImpl: realGitWithLocalBare });
    const service = new TargetOnboardingService({
      targetsRepo: harness.targetsRepo,
      orgRepo: harness.orgRepo,
      audits: harness.audits,
      clock: new SystemClock(),
      fixturesRoot: harness.fixturesRoot,
      worktreesRoot: harness.worktreesRoot,
      vaultCrypto: harness.vaultCrypto,
      gateway: harness.gateway,
      fleetGraphService: harness.fleetGraphService,
      fleetCoordinationService: harness.fleetCoordinationService,
      architectureMemory: archStore,
      gitExecImpl: realGitWithLocalBare,
    });

    const ctx = { orgId: 'org-1', actorId: 'admin-1', correlationId: 'corr-branch' };
    await service.onboard(ctx, {
      repoUrl: remoteUrl,
      baseBranch: 'main',
      pipelineYaml: `
version: 1
service:
  name: Branch Svc
  language: node_ts
run:
  command: npm start
test:
  command: npm test
`,
    });

    archStore.put({
      schemaVersion: '1.0',
      orgId: 'org-1',
      targetId: 'branch-svc',
      commitSha: '1111111',
      synthesizedAt: new Date().toISOString(),
      detectedStack: { language: 'node_ts', frameworks: ['express'] },
      authMechanism: [],
      principalSource: [],
      ormAndTxIdiom: [],
      trustBoundaries: [],
      entryConventions: [],
      verifiedNotes: ['cached on main'],
    });
    expect(archStore.getLatestForTarget({ orgId: 'org-1', targetId: 'branch-svc' })).not.toBeNull();

    // Switch baseBranch -> release/v2
    const switched = await service.updateConfig(ctx, 'branch-svc', {
      baseBranch: 'release/v2',
      pipelineYaml: `
version: 1
service:
  name: Branch Svc
  language: node_ts
run:
  command: npm start
test:
  command: npm test
`,
    });
    expect(switched.target.baseBranch).toBe('release/v2');
    // Architecture memory evicted on branch change!
    expect(archStore.getLatestForTarget({ orgId: 'org-1', targetId: 'branch-svc' })).toBeNull();

    // Prove refs/heads/release/v2 exists so createFindingWorktree & computeCommittedDiffSha256 work!
    const targetDir = path.join(harness.fixturesRoot, 'branch-svc');
    const wt = createFindingWorktree({
      repoRoot: targetDir,
      worktreesRoot: harness.worktreesRoot,
      sessionShort: 'sessbr',
      findingId: 'fnd1',
      baseBranch: 'release/v2',
    });
    writeFileSync(path.join(wt.worktreePath, 'index.ts'), 'export const branch = "patched";\n');
    execFileSync('git', [...GIT_SAFE_ARGS, 'add', '.'], { cwd: wt.worktreePath, env: gitEnv });
    execFileSync('git', [...GIT_SAFE_ARGS, 'commit', '-m', 'patch'], { cwd: wt.worktreePath, env: gitEnv });
    const diffSha = await computeCommittedDiffSha256(wt.worktreePath, 'release/v2');
    expect(diffSha).toMatch(/^[a-f0-9]{64}$/);

    // Seed an in-flight incident and verify resync(pullRemote: true) + branch switch reject with ConflictError!
    const nowIso = new Date().toISOString();
    await harness.dbClient.db.insert(digitalWorkers).values({
      id: 'wrk-br',
      orgId: 'org-1',
      displayName: 'Red',
      roleTitle: 'Red',
      accountableHumanId: 'admin-1',
      lifecycleState: 'active',
      createdBy: 'admin-1',
      updatedBy: 'admin-1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await harness.dbClient.db.insert(assignments).values({
      id: 'asgn-br',
      orgId: 'org-1',
      workerId: 'wrk-br',
      requesterPrincipalId: 'admin-1',
      title: 'Audit',
      goal: 'Audit',
      acceptanceCriteriaJson: '[]',
      priority: 'high',
      status: 'running',
      ownerPrincipalId: 'admin-1',
      createdBy: 'admin-1',
      updatedBy: 'admin-1',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    harness.dbClient.raw
      .prepare(
        `INSERT INTO work_sessions (id, org_id, assignment_id, worker_id, provider_adapter, status, event_cursor, created_by, created_at, updated_at)
         VALUES ('sess-br', 'org-1', 'asgn-br', 'wrk-br', 'bedrock', 'running', 0, 'admin-1', ?, ?)`,
      )
      .run(nowIso, nowIso);
    await harness.dbClient.db.insert(securityIncidents).values({
      id: 'inc-inflight',
      orgId: 'org-1',
      source: 'audit',
      targetId: 'branch-svc',
      assignmentId: 'asgn-br',
      sessionId: 'sess-br',
      accountableHumanId: 'admin-1',
      status: 'contained_remediating',
      severity: 'HIGH',
      title: 'Active incident',
      openedAt: nowIso,
      updatedAt: nowIso,
    });

    await expect(service.resync(ctx, 'branch-svc', { pullRemote: true })).rejects.toThrow(ConflictError);
    await expect(
      service.updateConfig(ctx, 'branch-svc', {
        baseBranch: 'main',
        pipelineYaml: switched.target.pipelineYaml!,
      }),
    ).rejects.toThrow(ConflictError);

    // Seed a threat_hunt_runs row and resolve the incident -> deboard cleans up threat_hunt_runs!
    await harness.dbClient.db.insert(threatBulletins).values({
      id: 'bul-1',
      orgId: 'org-1',
      bulletinKey: 'CVE-2026-9999',
      sourceKind: 'nvd',
      title: 'Test bulletin',
      severity: 'HIGH',
      rawSummary: 'Summary',
      patternCardJson: '{}',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await harness.dbClient.db.insert(threatHuntRuns).values({
      id: 'hunt-1',
      orgId: 'org-1',
      bulletinId: 'bul-1',
      targetId: 'branch-svc',
      headCommit: 'HEAD',
      trigger: 'auto',
      prefilterMatched: 1,
      prefilterReason: 'match',
      outcome: 'clean',
      createdAt: nowIso,
    });
    harness.dbClient.raw
      .prepare("UPDATE security_incidents SET status = 'resolved' WHERE id = 'inc-inflight'")
      .run();

    await service.deboard(ctx, 'branch-svc');
    const remainingHunts = await harness.dbClient.db.select().from(threatHuntRuns);
    expect(remainingHunts).toHaveLength(0);
  });
});
