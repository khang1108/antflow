import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../../container';
import { provisionResponseTeam, RESPONSE_TEAM_SLUGS } from './coreWorkers';
import { CORE_WORKER_PROFILES } from './workerProfiles';

// The container derives its worktrees root from the fixtures root's parent directory.
const TEST_ROOT = '/tmp/antflow-response-team-test';
const WORKTREES_ROOT = `${TEST_ROOT}/.antflow-worktrees`;

describe('Response team provisioning (spec v6.0 §4.1)', () => {
  const containers: AppContainer[] = [];

  afterEach(() => {
    while (containers.length > 0) containers.pop()?.close();
  });

  async function signUpOrg() {
    const container = createContainer({ dbPath: ':memory:', fixturesRoot: `${TEST_ROOT}/targets` });
    containers.push(container);
    const signedUp = await container.services.auth.signUp(
      {
        orgName: 'Team Org',
        email: 'owner@team.dev',
        displayName: 'Team Owner',
        password: 'StrongPassword!123',
      },
      { userAgent: 'vitest', ipAddress: '127.0.0.1', correlationId: 'corr-team' },
    );
    const ctx = {
      orgId: signedUp.session.organization.id,
      actorId: signedUp.session.principal.id,
      correlationId: 'corr-team',
    };
    return { container, ctx, ownerId: signedUp.session.principal.id };
  }

  it('provisions every core role as an active worker when the org is created', async () => {
    const { container, ctx } = await signUpOrg();
    const workers = await container.services.workers.listWorkers(ctx);

    expect(RESPONSE_TEAM_SLUGS).toHaveLength(CORE_WORKER_PROFILES.length);
    expect(workers).toHaveLength(RESPONSE_TEAM_SLUGS.length);
    expect(new Set(workers.map((w) => w.roleTitle))).toEqual(
      new Set(CORE_WORKER_PROFILES.map((p) => p.roleTitle)),
    );
    expect(workers.every((w) => w.lifecycleState === 'active')).toBe(true);
  });

  it('is idempotent: provisioning again creates no duplicates', async () => {
    const { container, ctx, ownerId } = await signUpOrg();
    await provisionResponseTeam(container.services.workers, ctx, ownerId, {
      workspaceRoot: WORKTREES_ROOT,
    });
    const workers = await container.services.workers.listWorkers(ctx);
    expect(workers).toHaveLength(RESPONSE_TEAM_SLUGS.length);
  });

  it('never grants scm or deploy actions to any team member', async () => {
    const { container, ctx } = await signUpOrg();
    const workers = await container.services.workers.listWorkers(ctx);
    for (const worker of workers) {
      const detail = await container.services.workers.getWorkerDetail(ctx, worker.id);
      const risky = detail.grants.filter(
        (g) => g.effect !== 'deny' && /^(scm|deploy):/.test(g.actionScope),
      );
      expect(risky).toEqual([]);
    }
  });
});
