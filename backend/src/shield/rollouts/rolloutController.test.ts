import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import { freezeImpactOracle } from '../../workforce/roles/arbiter/arbiter';
import { targetManifestSchema } from '../../contracts/types';
import { safeGitArgs } from '../../integrations/github/githubPublisherPort';
import type { DeploymentPort } from '../deployment/deploymentPort';
import { createRolloutController } from './rolloutController';
import { createRolloutsRepository } from './rollouts.repository';

const tempDirs: string[] = [];
const containers: AppContainer[] = [];

afterEach(async () => {
  while (containers.length > 0) {
    await containers.pop()?.close();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('RolloutController — finding.findingKey vs finding.id replayKit regression', () => {
  it('succeeds when incident.detail.oracles and winningExploits are keyed by finding.findingKey while finding.id is fnd_...', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'rollout-ctrl-test-'));
    tempDirs.push(root);
    const targetsRoot = path.join(root, 'fixtures');
    const targetDir = path.join(targetsRoot, 'minibank-mobile');
    mkdirSync(targetDir, { recursive: true });
    writeFileSync(path.join(targetDir, 'index.js'), 'console.log("ok");\n', 'utf-8');

    const worktreeDir = path.join(root, 'worktree');
    mkdirSync(worktreeDir, { recursive: true });
    const env = {
      PATH: process.env.PATH,
      HOME: root,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    };
    const git = (...args: string[]) =>
      execFileSync('git', [...safeGitArgs, ...args], {
        cwd: worktreeDir,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();

    git('init', '-b', 'main');
    writeFileSync(path.join(worktreeDir, 'index.js'), 'base\n', 'utf-8');
    git('add', '.');
    git('commit', '-m', 'base');
    const baseSha = git('rev-parse', 'HEAD');
    const branchName = 'antflow/fix-sess1-prototype_pollution-1';
    git('checkout', '-b', branchName);
    writeFileSync(path.join(worktreeDir, 'index.js'), 'patched\n', 'utf-8');
    git('add', '.');
    git('commit', '-m', 'fix');
    const commitSha = git('rev-parse', 'HEAD');
    const diffSha256 = createHash('sha256')
      .update(execFileSync('git', [...safeGitArgs, 'diff', '--binary', baseSha, 'HEAD'], { cwd: worktreeDir, env }))
      .digest('hex');

    let nowMs = Date.parse('2026-11-28T00:00:00.000Z');
    const clock = { now: () => new Date(nowMs) };

    const deployment: DeploymentPort = {
      async ensureStable() {
        return { url: new URL('http://127.0.0.1:41001'), containerId: 'stable-1', commitSha: baseSha };
      },
      async startCandidate(_target, _wt, sha) {
        return { url: new URL('http://127.0.0.1:41002'), containerId: 'cand-1', commitSha: sha };
      },
      async stopCandidate() {},
      async promoteCandidate() {
        return { url: new URL('http://127.0.0.1:41002'), containerId: 'cand-1', commitSha };
      },
      current() {
        return {
          stable: { url: new URL('http://127.0.0.1:41001'), containerId: 'stable-1', commitSha: baseSha },
          candidate: { url: new URL('http://127.0.0.1:41002'), containerId: 'cand-1', commitSha },
        };
      },
      async stopAll() {},
    };

    const container = createContainer({
      dbPath: ':memory:',
      clock,
      targetsRoot,
      deployment,
      worktreeResolver: {
        async resolve() {
          return { worktreePath: realpathSync(worktreeDir), currentDiffSha256: diffSha256 };
        },
      },
    });
    containers.push(container);
    await container.jobs.rolloutTicker.stop();
    await container.jobs.outboxDispatcher.stop();
    await container.jobs.prStatusPoller.stop();

    const signed = await container.services.auth.signUp(
      {
        orgName: 'Canary Org',
        email: 'admin@canary.local',
        displayName: 'Admin',
        password: 'StrongPassword!123',
      },
      { correlationId: 'seed-canary' },
    );
    const ctx = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'rollout-test',
    };

    await container.repositories.securityTargets.create(ctx, {
      ownerPrincipalId: ctx.actorId,
      nowIso: clock.now().toISOString(),
      manifest: targetManifestSchema.parse({
        targetId: 'minibank-mobile',
        displayName: 'MiniBank Mobile',
        repoRef: 'https://github.com/example/minibank-mobile',
        githubRepo: 'example/minibank-mobile',
        runtime: {
          language: 'node_ts',
          startCommand: 'node index.js',
          healthUrl: 'http://127.0.0.1:3000/health',
          testCommand: 'npm test',
        },
        deployment: {
          adapter: 'local_docker',
          startCommand: 'node index.js',
          port: 3000,
          healthPath: '/health',
          businessRoutes: ['PATCH /me/preferences'],
        },
      }),
    });

    await container.services.policies.signPolicy(ctx, {
      targetId: 'minibank-mobile',
      githubRepo: 'example/minibank-mobile',
      level2Enabled: true,
      expiresAt: '2026-12-31T00:00:00.000Z',
    });

    const incident = await container.services.incidents.open(ctx, {
      source: 'cve',
      targetId: 'minibank-mobile',
      advisoryId: 'GHSA-jf85-cpcp-j695',
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
    });
    await container.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'triage' });
    await container.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'exploit' });

    const findingKey = 'prototype_pollution-1';
    const frozenOracle = freezeImpactOracle({
      findingId: findingKey,
      spec: {
        probes: [{ method: 'GET', path: '/me/limits', jsonPath: '$.isPremium', op: 'eq', value: true }],
        combinator: 'all',
      },
      clean: false,
      exploited: true,
      nowIso: clock.now().toISOString(),
    });

    // Keyed by findingKey ("prototype_pollution-1"), while finding.id is "fnd_..." and finding.oracle is omitted!
    await container.services.incidents.patchDetail(ctx, incident.id, {
      oracle: frozenOracle,
      winningExploit: {
        findingId: findingKey,
        round: 0,
        exploit: {
          id: 'r0-pp',
          description: 'Prototype pollution on /me/preferences',
          requests: [{ method: 'PATCH', path: '/me/preferences', body: '{"__proto__":{"isPremium":true}}' }],
        },
      },
    });
    await container.services.incidents.transition(ctx, incident.id, 'contained_remediating', { reason: 'confirmed' });

    const finding = await container.services.incidents.attachFinding(ctx, incident.id, {
      findingKey,
      title: 'Prototype pollution in PATCH /me/preferences',
      vulnClass: 'prototype_pollution',
      severity: 'HIGH',
      branchName,
    });
    expect(finding.id).toMatch(/^fnd_/);
    expect(finding.oracle).toBeNull();

    await container.services.incidents.transitionFinding(ctx, incident.id, finding.id, 'engaging');
    await container.services.incidents.transitionFinding(ctx, incident.id, finding.id, 'verified', {
      branchName,
      diffSha256,
    });
    await container.repositories.incidents.createTrustReport(ctx, {
      incidentId: incident.id,
      findingId: finding.id,
      diffSha256,
      verdict: 'verified',
      gates: (['tests', 'judge_fixed', 'integrity'] as const).map((id) => ({
        id,
        passed: true,
        detail: 'ok',
      })),
      judgeSessionId: 'js_test',
      changeClass: 'stateless',
      changeClassReasons: ['dependency bump'],
      autonomyLevel: 2,
      autonomyReason: 'stateless verified fix under active autonomy policy',
      warnings: [],
      advisoryReview: null,
      createdAt: clock.now().toISOString(),
    });

    const replayedScenarioIds: string[] = [];
    const gatewayStub = {
      ...container.gateway,
      getWindow: () => ({
        requests: 500,
        err5xxPct: 0,
        p95Ms: 12,
        businessSuccessPct: 100,
        businessRequests: 200,
      }),
    };
    const controller = createRolloutController({
      repo: createRolloutsRepository(container.dbClient),
      incidents: container.services.incidents,
      incidentsRepo: container.repositories.incidents,
      targets: container.repositories.securityTargets,
      policies: container.repositories.policies,
      audits: container.repositories.audits,
      clock,
      gateway: gatewayStub,
      deployment,
      worktreeResolver: {
        async resolve() {
          return { worktreePath: realpathSync(worktreeDir), currentDiffSha256: diffSha256 };
        },
      },
      targetsRoot,
      gatewayBaseUrl: 'http://127.0.0.1:4330',
      probeClientFor: () => ({
        health: async () => true,
        invariants: async () => true,
        exploitBlocked: async (scenarios) => {
          replayedScenarioIds.push(...scenarios.map((s) => s.id));
          return true;
        },
      }),
    });

    const started = await controller.start(ctx, { incidentId: incident.id, findingId: finding.id });
    expect(started.status).toBe('canary');
    expect(started.currentStep).toBe(0);

    for (let i = 0; i < started.canary.steps.length; i += 1) {
      nowMs += (started.canary.holdSeconds + 5) * 1000;
      await controller.tick(ctx.orgId, started.id);
    }
    expect(replayedScenarioIds).toContain('r0-pp');
    const finalRollout = await controller.get(ctx, started.id);
    expect(finalRollout.status).toBe('passed');

    const finalIncident = await container.services.incidents.get(ctx, incident.id);
    expect(finalIncident.incident.status).toBe('contained_remediating');
    expect(finalIncident.findings[0]?.status).toBe('verified');
  });
});
