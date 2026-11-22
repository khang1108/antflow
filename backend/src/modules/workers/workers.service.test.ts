import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import { createContainer, type AppContainer } from '../../container';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import { decodeRuntimeBindingRef } from '../security-engine/workforce/workerProfiles';
import { evaluateWorkerGrantDecision } from './workers.capabilities';

describe('Workers Module (Service, Capabilities, Lifecycle & Routes)', () => {
  const containers: AppContainer[] = [];

  function setupContainer() {
    const container = createContainer({ dbPath: ':memory:' });
    containers.push(container);
    return container;
  }

  afterEach(() => {
    while (containers.length > 0) {
      containers.pop()?.close();
    }
  });

  async function seedOrgUser(
    container: AppContainer,
    input: { orgName: string; email: string; displayName: string },
  ) {
    const signedUp = await container.services.auth.signUp(
      {
        orgName: input.orgName,
        email: input.email,
        displayName: input.displayName,
        password: 'StrongPassword!123',
      },
      { userAgent: 'vitest', ipAddress: '127.0.0.1', correlationId: 'corr-seed' },
    );
    return {
      accessToken: signedUp.token,
      org: signedUp.session.organization,
      principal: signedUp.session.principal,
    };
  }

  it('creates a worker with JD v1, initial grants, default accountableHumanId, and audit event', async () => {
    const container = setupContainer();
    const { principal, org } = await seedOrgUser(container, {
      orgName: 'Org Alpha',
      email: 'alice@alpha.dev',
      displayName: 'Alice Owner',
    });

    const ctx = {
      orgId: org.id,
      actorId: principal.id,
      correlationId: 'corr-1',
    };

    const result = await container.services.workers.createWorker(ctx, {
      displayName: 'Atlas',
      roleTitle: 'Digital Software Engineer',
      department: 'Engineering',
      summary: 'Autonomous feature delivery engineer',
      accentColor: 'purple',
      initialJd: {
        mission: 'Deliver tested PRs in isolated worktrees.',
        responsibilities: ['Write unit tests', 'Produce clean diffs'],
        permittedOutcomes: ['Draft PRs ready for human review'],
        capabilities: ['TypeScript', 'Vitest'],
        escalationPolicy: 'Escalate to Alice Owner on approval gates.',
        kpis: ['Test pass rate >= 95%'],
        policyRefs: ['policy.v1'],
      },
      initialGrants: [
        {
          effect: 'allow',
          actionScope: 'scm:repo:read',
          resourceScope: 'scm:git3:alpha/core',
          conditions: {},
        },
        {
          effect: 'allow',
          actionScope: 'workspace:worktree:write',
          resourceScope: 'workspace:/repos/core',
          conditions: {},
        },
        {
          effect: 'require_approval',
          actionScope: 'scm:pr:create',
          resourceScope: 'scm:git3:alpha/core',
          conditions: { targetBranches: ['main'] },
        },
      ],
    });

    expect(result.worker.lifecycleState).toBe('draft');
    expect(result.worker.accountableHumanId).toBe(principal.id);
    expect(result.worker.activeJdVersionId).toBe(result.jdVersion.id);
    expect(result.jdVersion.versionNumber).toBe(1);
    expect(result.grants).toHaveLength(3);

    const decisionRead = evaluateWorkerGrantDecision(
      result.grants,
      'scm:repo:read',
      'scm:git3:alpha/core',
      new Date().toISOString(),
    );
    expect(decisionRead).toBe('allow');

    const decisionPr = evaluateWorkerGrantDecision(
      result.grants,
      'scm:pr:create',
      'scm:git3:alpha/core',
      new Date().toISOString(),
    );
    expect(decisionPr).toBe('require_approval');

    const decisionSecret = evaluateWorkerGrantDecision(
      result.grants,
      'secrets:vault:read',
      'secrets:azure_kv:prod-key',
      new Date().toISOString(),
    );
    expect(decisionSecret).toBe('deny');

    const detail = await container.services.workers.getWorkerDetail(ctx, result.worker.id);
    expect(detail.activeJd?.mission).toBe('Deliver tested PRs in isolated worktrees.');
    expect(detail.grants).toHaveLength(3);
    expect(detail.accountableHuman?.id).toBe(principal.id);

    const audits = await container.repositories.audits.listByOrg(org.id);
    expect(audits.some((a) => a.action === 'worker.created' && a.workerId === result.worker.id)).toBe(
      true,
    );
  });

  it('rejects wildcard scopes, path traversal, and cross-org accountable humans', async () => {
    const container = setupContainer();
    const userA = await seedOrgUser(container, {
      orgName: 'Org Alpha',
      email: 'alice@alpha.dev',
      displayName: 'Alice',
    });
    const userB = await seedOrgUser(container, {
      orgName: 'Org Beta',
      email: 'bob@beta.dev',
      displayName: 'Bob',
    });

    const ctxA = {
      orgId: userA.org.id,
      actorId: userA.principal.id,
      correlationId: 'corr-2',
    };

    const basePayload = {
      displayName: 'Atlas',
      roleTitle: 'Engineer',
      department: 'Eng',
      summary: '',
      accentColor: 'purple' as const,
      initialJd: {
        mission: 'Ship safely',
        responsibilities: [],
        permittedOutcomes: [],
        capabilities: [],
        escalationPolicy: 'Escalate',
        kpis: [],
        policyRefs: [],
      },
      initialGrants: [],
    };

    await expect(
      container.services.workers.createWorker(ctxA, {
        ...basePayload,
        initialGrants: [
          {
            effect: 'allow',
            actionScope: 'scm:repo:read',
            resourceScope: 'scm:*',
            conditions: {},
          },
        ],
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      container.services.workers.createWorker(ctxA, {
        ...basePayload,
        initialGrants: [
          {
            effect: 'allow',
            actionScope: 'workspace:worktree:write',
            resourceScope: 'workspace:/repos/../etc',
            conditions: {},
          },
        ],
      }),
    ).rejects.toThrow(ValidationError);

    // Secret-Blind guardrail blocks granting secrets read even as allow
    await expect(
      container.services.workers.createWorker(ctxA, {
        ...basePayload,
        initialGrants: [
          {
            effect: 'allow',
            actionScope: 'secrets:vault:read',
            resourceScope: 'secrets:azure_kv:dev',
            conditions: {},
          },
        ],
      }),
    ).rejects.toThrow(ForbiddenError);

    // Approval ceiling blocks granting scm:pr:create with effect 'allow'
    await expect(
      container.services.workers.createWorker(ctxA, {
        ...basePayload,
        initialGrants: [
          {
            effect: 'allow',
            actionScope: 'scm:pr:create',
            resourceScope: 'scm:git3:alpha/core',
            conditions: {},
          },
        ],
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      container.services.workers.createWorker(ctxA, {
        ...basePayload,
        accountableHumanId: userB.principal.id,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('enforces lifecycle state machine, activation grant precondition, and optimistic concurrency', async () => {
    const container = setupContainer();
    const userA = await seedOrgUser(container, {
      orgName: 'Org Alpha',
      email: 'alice@alpha.dev',
      displayName: 'Alice',
    });
    const ctx = {
      orgId: userA.org.id,
      actorId: userA.principal.id,
      correlationId: 'corr-3',
    };

    const created = await container.services.workers.createWorker(ctx, {
      displayName: 'Atlas',
      roleTitle: 'Engineer',
      department: 'Eng',
      summary: '',
      accentColor: 'teal',
      initialJd: {
        mission: 'Build features',
        responsibilities: [],
        permittedOutcomes: [],
        capabilities: [],
        escalationPolicy: 'Escalate',
        kpis: [],
        policyRefs: [],
      },
      initialGrants: [],
    });

    // Cannot skip qualifying
    await expect(
      container.services.workers.transitionLifecycle(ctx, created.worker.id, {
        expectedVersion: 1,
        nextState: 'active',
      }),
    ).rejects.toThrow(ConflictError);

    // Move draft -> qualifying
    const qualifying = await container.services.workers.transitionLifecycle(ctx, created.worker.id, {
      expectedVersion: 1,
      nextState: 'qualifying',
    });
    expect(qualifying.lifecycleState).toBe('qualifying');
    expect(qualifying.version).toBe(2);

    // Stale expectedVersion fails
    await expect(
      container.services.workers.transitionLifecycle(ctx, created.worker.id, {
        expectedVersion: 1,
        nextState: 'active',
      }),
    ).rejects.toThrow(ConflictError);

    // Cannot activate without at least 1 active capability grant
    await expect(
      container.services.workers.transitionLifecycle(ctx, created.worker.id, {
        expectedVersion: 2,
        nextState: 'active',
      }),
    ).rejects.toThrow(ValidationError);

    // Grant capability then activate
    const grants = await container.services.workers.grantCapabilities(ctx, created.worker.id, {
      grants: [
        {
          effect: 'allow',
          actionScope: 'pm:issue:read',
          resourceScope: 'pm:jira:ALPHA',
          conditions: {},
        },
      ],
    });
    const grant = grants[0]!;
    const active = await container.services.workers.transitionLifecycle(ctx, created.worker.id, {
      expectedVersion: 2,
      nextState: 'active',
    });
    expect(active.lifecycleState).toBe('active');

    // Revoke grant works
    const revoked = await container.services.workers.revokeCapability(
      ctx,
      created.worker.id,
      grant.id,
    );
    expect(revoked.revokedAt).toBeTruthy();

    // Retire worker and verify further edits are blocked
    const retired = await container.services.workers.transitionLifecycle(ctx, created.worker.id, {
      expectedVersion: active.version,
      nextState: 'retired',
    });
    expect(retired.lifecycleState).toBe('retired');

    await expect(
      container.services.workers.updateWorkerProfile(ctx, created.worker.id, {
        expectedVersion: retired.version,
        displayName: 'Atlas v2',
      }),
    ).rejects.toThrow(ConflictError);
  });

  it('isolates workers across organizations and serves authenticated HTTP routes', async () => {
    const { app, container } = buildApp({ dbPath: ':memory:' });

    const userA = await seedOrgUser(container, {
      orgName: 'Org Alpha',
      email: 'alice@alpha.dev',
      displayName: 'Alice',
    });
    const userB = await seedOrgUser(container, {
      orgName: 'Org Beta',
      email: 'bob@beta.dev',
      displayName: 'Bob',
    });

    // Unauthenticated request fails
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/workers' });
    expect(unauth.statusCode).toBe(401);

    // Create worker via HTTP as User A
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/workers',
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: {
        displayName: 'Atlas HTTP',
        roleTitle: 'Digital Software Engineer',
        department: 'Platform',
        initialJd: {
          mission: 'Maintain platform reliability',
          responsibilities: ['Fix bugs'],
          permittedOutcomes: ['Verified PRs'],
          capabilities: ['TypeScript'],
          escalationPolicy: 'Notify owner',
          kpis: ['Zero regressions'],
          policyRefs: ['policy.v1'],
        },
        initialGrants: [
          {
            effect: 'allow',
            actionScope: 'scm:repo:read',
            resourceScope: 'scm:git3:alpha/platform',
            conditions: {},
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdBody = createRes.json();
    expect(createdBody.worker.displayName).toBe('Atlas HTTP');

    // User B cannot access User A's worker
    const crossOrg = await app.inject({
      method: 'GET',
      url: `/api/v1/workers/${createdBody.worker.id}`,
      headers: { authorization: `Bearer ${userB.accessToken}` },
    });
    expect(crossOrg.statusCode).toBe(404);

    await expect(
      container.services.workers.getWorkerDetail(
        { orgId: userB.org.id, actorId: userB.principal.id, correlationId: 'corr-4' },
        createdBody.worker.id,
      ),
    ).rejects.toThrow(NotFoundError);

    // User B cannot delete User A's worker
    const crossOrgDelete = await app.inject({
      method: 'DELETE',
      url: `/api/v1/workers/${createdBody.worker.id}`,
      headers: { authorization: `Bearer ${userB.accessToken}` },
    });
    expect(crossOrgDelete.statusCode).toBe(404);

    // User A can delete their own worker
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/workers/${createdBody.worker.id}`,
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json()).toEqual({ deletedWorkerId: createdBody.worker.id });

    // Deleted worker is no longer retrievable
    const afterDeleteRes = await app.inject({
      method: 'GET',
      url: `/api/v1/workers/${createdBody.worker.id}`,
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(afterDeleteRes.statusCode).toBe(404);

    await app.close();
  });

  it('stores only admin-allowed model selections and never trusts a client-supplied model ref', async () => {
    const container = setupContainer();
    const { principal, org } = await seedOrgUser(container, {
      orgName: 'Org Catalog',
      email: 'catalog@alpha.dev',
      displayName: 'Catalog Owner',
    });
    const other = await seedOrgUser(container, {
      orgName: 'Org Other',
      email: 'other@beta.dev',
      displayName: 'Other Owner',
    });
    const ctx = { orgId: org.id, actorId: principal.id, correlationId: 'corr-llm-1' };
    const otherCtx = { orgId: other.org.id, actorId: other.principal.id, correlationId: 'corr-llm-2' };

    const cfg = await container.services.llmProvider.createConfig(ctx, {
      displayName: 'Org Bedrock',
      provider: 'bedrock',
      awsRegion: 'us-east-1',
      apiKey: 'bedrock-catalog-secret',
      defaultModel: 'model-a',
      allowedModels: ['model-a', 'model-b'],
      isDefault: true,
    });
    const foreignCfg = await container.services.llmProvider.createConfig(otherCtx, {
      displayName: 'Foreign',
      provider: 'openai',
      apiKey: 'sk-foreign-secret',
      allowedModels: ['gpt-4.1'],
      isDefault: true,
    });

    const baseInput = {
      displayName: 'Picker',
      roleTitle: 'Red Team Operator',
      department: 'Security',
      summary: '',
      accentColor: 'pink' as const,
      initialJd: {
        mission: 'Verify exploits safely.',
        responsibilities: [],
        permittedOutcomes: [],
        capabilities: [],
        escalationPolicy: 'Escalate',
        kpis: [],
        policyRefs: [],
      },
      initialGrants: [],
    };

    // A forged ref naming a model is reduced to its skillPacks.
    const created = await container.services.workers.createWorker(ctx, {
      ...baseInput,
      runtimeBindingRef: JSON.stringify({
        model: { providerConfigId: foreignCfg.provider.id, modelId: 'gpt-4.1' },
        skillPacks: ['owasp-deep'],
      }),
      modelSelection: { providerConfigId: cfg.provider.id, modelId: 'model-b', effort: 'high' },
    });
    expect(decodeRuntimeBindingRef(created.worker.runtimeBindingRef)).toEqual({
      model: { providerConfigId: cfg.provider.id, modelId: 'model-b', effort: 'high' },
      skillPacks: ['owasp-deep'],
    });

    const forgedOnly = await container.services.workers.createWorker(ctx, {
      ...baseInput,
      displayName: 'Forger',
      runtimeBindingRef: JSON.stringify({
        model: { providerConfigId: foreignCfg.provider.id, modelId: 'gpt-4.1' },
        skillPacks: [],
      }),
    });
    expect(forgedOnly.worker.runtimeBindingRef).toBeNull();

    // Not allowed / other org's config -> rejected.
    await expect(
      container.services.workers.createWorker(ctx, {
        ...baseInput,
        modelSelection: { providerConfigId: cfg.provider.id, modelId: 'model-z' },
      }),
    ).rejects.toThrow(ValidationError);
    await expect(
      container.services.workers.createWorker(ctx, {
        ...baseInput,
        modelSelection: { providerConfigId: foreignCfg.provider.id, modelId: 'gpt-4.1' },
      }),
    ).rejects.toThrow(ValidationError);

    // Profile edits without modelSelection keep the model; null clears it to the org default.
    const renamed = await container.services.workers.updateWorkerProfile(ctx, created.worker.id, {
      expectedVersion: created.worker.version,
      displayName: 'Picker 2',
    });
    expect(renamed.runtimeBindingRef).toBe(created.worker.runtimeBindingRef);
    const cleared = await container.services.workers.updateWorkerProfile(ctx, created.worker.id, {
      expectedVersion: renamed.version,
      modelSelection: null,
    });
    expect(decodeRuntimeBindingRef(cleared.runtimeBindingRef)).toEqual({ skillPacks: ['owasp-deep'] });

    const audits = JSON.stringify(await container.repositories.audits.listByOrg(org.id));
    expect(audits).not.toContain('bedrock-catalog-secret');
  });
});
