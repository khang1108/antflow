import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import { createContainer, type AppContainer } from '../../container';
import { ConflictError } from '../../core/errors';
import { ensureCoreWorker, provisionResponseTeam, RESPONSE_TEAM_SLUGS } from './coreWorkers';
import { CORE_WORKER_PROFILES } from '../../workforce/registry';
import { evaluateWorkerGrantDecision } from './workers.capabilities';

// The container derives its worktrees root as `worktrees/` beside the targets root.
const TEST_ROOT = '/tmp/antflow-response-team-test';
const WORKTREES_ROOT = `${TEST_ROOT}/worktrees`;

describe('Response team provisioning (spec v6.0 §4.1)', () => {
  const containers: AppContainer[] = [];

  afterEach(() => {
    while (containers.length > 0) containers.pop()?.close();
  });

  async function signUpOrg() {
    const container = createContainer({ dbPath: ':memory:', targetsRoot: `${TEST_ROOT}/targets` });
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

  it('lets the Red Team Operator probe the sandbox of every campaign session kind, and nothing else', async () => {
    const { container, ctx } = await signUpOrg();
    const red = (await container.services.workers.listWorkers(ctx)).find((w) => w.roleTitle === 'Red Team Operator')!;
    const grants = await container.repositories.capabilityGrants.listEffectiveByWorker(ctx.orgId, red.id, new Date().toISOString());
    const decide = (sessionId: string) =>
      evaluateWorkerGrantDecision(grants, 'sandbox:exec:run', `sandbox:session:${sessionId}`, new Date().toISOString());
    // Incident work sessions, audit-run campaigns and advisory-chain campaigns each use their own id prefix.
    expect(decide('sess_abc')).toBe('allow');
    expect(decide('audit_2f861c08-df1f-4bdd-bd36-53e78206a0d1')).toBe('allow');
    expect(decide('advchain_0123456789abcdef')).toBe('allow');
    expect(decide('other_session')).not.toBe('allow');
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

  it('tops a worker seeded under an older profile up to the current one, but never re-issues a revoked grant', async () => {
    const { container, ctx, ownerId } = await signUpOrg();
    const workers = container.services.workers;
    const triage = (await workers.listWorkers(ctx)).find((w) => w.roleTitle === CORE_WORKER_PROFILES.find((p) => p.slug === 'triage-hunt-analyst')!.roleTitle)!;
    const grants = (await workers.getWorkerDetail(ctx, triage.id)).grants.filter((g) => g.actionScope === 'monitoring:traffic:read');
    const clusterGrant = grants.find((g) => g.resourceScope === 'monitoring:cluster:anom_*')!;
    const incidentGrant = grants.find((g) => g.resourceScope === 'monitoring:target:inc_*')!;
    // A worker from before Flow C never held the cluster scope; a human revoked the incident scope.
    container.dbClient.raw.prepare('DELETE FROM worker_capability_grants WHERE id = ?').run(clusterGrant.id);
    await workers.revokeCapability(ctx, triage.id, incidentGrant.id);

    await ensureCoreWorker(workers, ctx, 'triage-hunt-analyst', ownerId, { workspaceRoot: WORKTREES_ROOT });

    const after = (await workers.getWorkerDetail(ctx, triage.id)).grants.filter((g) => g.actionScope === 'monitoring:traffic:read');
    expect(after.filter((g) => g.resourceScope === 'monitoring:cluster:anom_*' && !g.revokedAt)).toHaveLength(1);
    expect(after.filter((g) => g.resourceScope === 'monitoring:target:inc_*' && !g.revokedAt)).toHaveLength(0);
  });

  describe('self-healing provisioning', () => {
    async function signUpViaApp() {
      const built = buildApp({ dbPath: ':memory:', targetsRoot: `${TEST_ROOT}/targets` });
      containers.push(built.container);
      const signedUp = await built.container.services.auth.signUp(
        {
          orgName: 'Heal Org',
          email: 'owner@heal.dev',
          displayName: 'Heal Owner',
          password: 'StrongPassword!123',
        },
        { userAgent: 'vitest', ipAddress: '127.0.0.1', correlationId: 'corr-heal' },
      );
      const ctx = {
        orgId: signedUp.session.organization.id,
        actorId: signedUp.session.principal.id,
        correlationId: 'corr-heal',
      };
      return { ...built, ctx, token: signedUp.token };
    }

    async function listViaRoute(
      app: ReturnType<typeof buildApp>['app'],
      token: string,
    ): Promise<{ id: string; roleTitle: string; lifecycleState: string }[]> {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/workers',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(200);
      return res.json().workers;
    }

    it('GET /workers restores a retired core role without touching the others', async () => {
      const { app, container, ctx, token } = await signUpViaApp();
      const before = await container.services.workers.listWorkers(ctx);
      const victim = before.find((w) => w.roleTitle === CORE_WORKER_PROFILES[0]!.roleTitle)!;
      await container.services.workers.transitionLifecycle(ctx, victim.id, {
        expectedVersion: victim.version,
        nextState: 'retired',
        reason: 'test',
      });

      const listed = await listViaRoute(app, token);
      const live = listed.filter((w) => w.lifecycleState !== 'retired');
      expect(live).toHaveLength(RESPONSE_TEAM_SLUGS.length);
      expect(live.every((w) => w.lifecycleState === 'active')).toBe(true);
      expect(new Set(live.map((w) => w.roleTitle))).toEqual(
        new Set(CORE_WORKER_PROFILES.map((p) => p.roleTitle)),
      );
      // The other seven keep their ids.
      const keptIds = before.filter((w) => w.id !== victim.id).map((w) => w.id);
      for (const id of keptIds) expect(live.some((w) => w.id === id)).toBe(true);
    });

    it('GET /workers keeps a suspended core worker suspended and seeds no duplicate', async () => {
      const { app, container, ctx, token } = await signUpViaApp();
      const before = await container.services.workers.listWorkers(ctx);
      const [suspendedTarget, retiredTarget] = [before[0]!, before[1]!];
      await container.services.workers.transitionLifecycle(ctx, suspendedTarget.id, {
        expectedVersion: suspendedTarget.version,
        nextState: 'suspended',
        reason: 'test',
      });
      await container.services.workers.transitionLifecycle(ctx, retiredTarget.id, {
        expectedVersion: retiredTarget.version,
        nextState: 'retired',
        reason: 'test',
      });

      const listed = await listViaRoute(app, token);
      const live = listed.filter((w) => w.lifecycleState !== 'retired');
      const sameRole = live.filter((w) => w.roleTitle === suspendedTarget.roleTitle);
      expect(sameRole).toHaveLength(1);
      expect(sameRole[0]!.id).toBe(suspendedTarget.id);
      expect(sameRole[0]!.lifecycleState).toBe('suspended');
      // The suspended role did not stop the retired role from being re-seeded.
      const restored = live.filter((w) => w.roleTitle === retiredTarget.roleTitle);
      expect(restored).toHaveLength(1);
      expect(restored[0]!.lifecycleState).toBe('active');
    });

    it('provisionResponseTeam seeds the remaining roles when one slug fails', async () => {
      const { container, ctx, ownerId } = await (async () => {
        const r = await signUpOrg();
        return r;
      })();
      const before = await container.services.workers.listWorkers(ctx);
      const suspended = before[0]!;
      const retired = before[1]!;
      await container.services.workers.transitionLifecycle(ctx, suspended.id, {
        expectedVersion: suspended.version,
        nextState: 'suspended',
        reason: 'test',
      });
      await container.services.workers.transitionLifecycle(ctx, retired.id, {
        expectedVersion: retired.version,
        nextState: 'retired',
        reason: 'test',
      });

      const result = await provisionResponseTeam(container.services.workers, ctx, ownerId, {
        workspaceRoot: WORKTREES_ROOT,
      });
      expect(result.failures).toHaveLength(1);
      expect(result.failures[0]!.error).toBeInstanceOf(ConflictError);
      expect(result.team).toHaveLength(RESPONSE_TEAM_SLUGS.length - 1);
      const live = (await container.services.workers.listWorkers(ctx)).filter(
        (w) => w.lifecycleState !== 'retired',
      );
      expect(live).toHaveLength(RESPONSE_TEAM_SLUGS.length);
    });

    it('heals stale workspace:<oldPath>/* grants across host/container migrations while rejecting unauthorized action scopes', async () => {
      const { container, ctx, ownerId } = await signUpOrg();
      const workers = container.services.workers;
      const NEW_ROOT = '/app/backend/fixtures/.antflow-worktrees';

      // Migrate the org to a new container worktreesRoot -> revokes old workspace grant and issues new workspace grant
      const healedRed = await ensureCoreWorker(workers, ctx, 'red-team-verifier', ownerId, {
        workspaceRoot: NEW_ROOT,
      });
      const redGrants = (await workers.getWorkerDetail(ctx, healedRed.id)).grants;
      const activeWorkspaceReads = redGrants.filter(
        (g) => g.actionScope === 'workspace:files:read' && !g.revokedAt,
      );
      expect(activeWorkspaceReads).toHaveLength(1);
      expect(activeWorkspaceReads[0]?.resourceScope).toBe(`workspace:${NEW_ROOT}/*`);
      expect(
        redGrants.some(
          (g) => g.resourceScope === `workspace:${WORKTREES_ROOT}/*` && g.revokedAt !== null,
        ),
      ).toBe(true);

      // Genuinely unauthorized action scope (e.g. workspace:worktree:write on Red Team Operator) still throws 409 ConflictError!
      await workers.grantCapabilities(ctx, healedRed.id, {
        grants: [
          {
            effect: 'allow',
            actionScope: 'workspace:worktree:write',
            resourceScope: `workspace:${NEW_ROOT}/*`,
            conditions: {},
          },
        ],
      });
      await expect(
        ensureCoreWorker(workers, ctx, 'red-team-verifier', ownerId, { workspaceRoot: NEW_ROOT }),
      ).rejects.toThrow(ConflictError);
    });
  });
});
