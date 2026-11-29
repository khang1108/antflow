import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../app';
import { createContainer, type AppContainer } from '../../container';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import {
  assignments,
  auditEvents,
  auditRuns,
  costRecords,
  securityIncidents,
  workSessions,
} from '../../db/schema';
import { decodeRuntimeBindingRef } from './workerProfiles';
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

    // The response team is fixed: there is no HTTP route to create or delete workers.
    const createAttempt = await app.inject({
      method: 'POST',
      url: '/api/v1/workers',
      headers: { authorization: `Bearer ${userA.accessToken}` },
      payload: {},
    });
    expect(createAttempt.statusCode).toBe(404);

    // Every org already has its provisioned response team; take one worker of Org Alpha.
    const listA = await app.inject({
      method: 'GET',
      url: '/api/v1/workers',
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(listA.statusCode).toBe(200);
    const alphaWorker = listA.json().workers[0];
    expect(alphaWorker).toBeDefined();

    // User B cannot access User A's worker
    const crossOrg = await app.inject({
      method: 'GET',
      url: `/api/v1/workers/${alphaWorker.id}`,
      headers: { authorization: `Bearer ${userB.accessToken}` },
    });
    expect(crossOrg.statusCode).toBe(404);

    await expect(
      container.services.workers.getWorkerDetail(
        { orgId: userB.org.id, actorId: userB.principal.id, correlationId: 'corr-4' },
        alphaWorker.id,
      ),
    ).rejects.toThrow(NotFoundError);

    // DELETE is no longer routed, so the worker survives it
    const deleteAttempt = await app.inject({
      method: 'DELETE',
      url: `/api/v1/workers/${alphaWorker.id}`,
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(deleteAttempt.statusCode).toBe(404);
    const stillThere = await app.inject({
      method: 'GET',
      url: `/api/v1/workers/${alphaWorker.id}`,
      headers: { authorization: `Bearer ${userA.accessToken}` },
    });
    expect(stillThere.statusCode).toBe(200);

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

  it('locks core role titles: a core worker cannot be retitled and nothing can be renamed to a core title', async () => {
    const container = setupContainer();
    const { principal, org } = await seedOrgUser(container, {
      orgName: 'Org Lock',
      email: 'lock@lock.dev',
      displayName: 'Lock Owner',
    });
    const ctx = { orgId: org.id, actorId: principal.id, correlationId: 'corr-lock' };

    const team = await container.services.workers.listWorkers(ctx);
    const core = team[0]!;

    await expect(
      container.services.workers.updateWorkerProfile(ctx, core.id, {
        expectedVersion: core.version,
        roleTitle: 'Renamed Role',
      }),
    ).rejects.toThrow(ConflictError);

    // Other profile fields still update, and re-sending the unchanged title is harmless.
    const updated = await container.services.workers.updateWorkerProfile(ctx, core.id, {
      expectedVersion: core.version,
      summary: 'Edited summary',
      roleTitle: core.roleTitle,
    });
    expect(updated.summary).toBe('Edited summary');
    expect(updated.roleTitle).toBe(core.roleTitle);

    // A custom worker cannot be renamed into a core role title.
    const custom = await container.services.workers.createWorker(ctx, {
      displayName: 'Custom',
      roleTitle: 'Custom Role',
      department: 'Engineering',
      summary: 'Custom worker',
      accentColor: 'purple',
      initialJd: {
        mission: 'Do custom things.',
        responsibilities: ['Custom'],
        permittedOutcomes: ['Custom'],
        capabilities: ['Custom'],
        escalationPolicy: 'Escalate to owner.',
        kpis: ['Custom'],
        policyRefs: [],
      },
      initialGrants: [],
    });
    await expect(
      container.services.workers.updateWorkerProfile(ctx, custom.worker.id, {
        expectedVersion: custom.worker.version,
        roleTitle: core.roleTitle,
      }),
    ).rejects.toThrow(ConflictError);
    const renamed = await container.services.workers.updateWorkerProfile(ctx, custom.worker.id, {
      expectedVersion: custom.worker.version,
      roleTitle: 'Another Custom Role',
    });
    expect(renamed.roleTitle).toBe('Another Custom Role');
  });

  it('returns honest zero-initialized operational metrics in listWorkers when no runs have occurred', async () => {
    const container = setupContainer();
    const { principal, org } = await seedOrgUser(container, {
      orgName: 'Org Zero',
      email: 'zero@alpha.dev',
      displayName: 'Zero Owner',
    });
    const ctx = { orgId: org.id, actorId: principal.id, correlationId: 'corr-metrics-zero' };

    const workers = await container.services.workers.listWorkers(ctx);
    expect(workers.length).toBeGreaterThanOrEqual(8);

    for (const worker of workers) {
      expect(worker.metrics).toEqual({
        runsCount: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedUsd: 0,
        sandboxRuns: 0,
        sandboxMs: 0,
        iamDeniedCount: 0,
        lastActiveAt: null,
      });
    }
  });

  it('returns real activeJd and org-isolated operational metrics in getWorkerDetail and listWorkers', async () => {
    const container = setupContainer();
    const orgA = await seedOrgUser(container, {
      orgName: 'Org Alpha Metrics',
      email: 'alpha-metrics@alpha.dev',
      displayName: 'Alpha Owner',
    });
    const orgB = await seedOrgUser(container, {
      orgName: 'Org Beta Metrics',
      email: 'beta-metrics@beta.dev',
      displayName: 'Beta Owner',
    });

    const ctxA = { orgId: orgA.org.id, actorId: orgA.principal.id, correlationId: 'corr-metrics-a' };
    const ctxB = { orgId: orgB.org.id, actorId: orgB.principal.id, correlationId: 'corr-metrics-b' };

    const teamA = await container.services.workers.listWorkers(ctxA);
    const teamB = await container.services.workers.listWorkers(ctxB);

    const redA = teamA.find((w) => w.roleTitle === 'Red Team Operator')!;
    const reconA = teamA.find((w) => w.roleTitle === 'Recon & Threat Modeler')!;
    const blueA = teamA.find((w) => w.roleTitle === 'Blue Team Engineer')!;
    const redB = teamB.find((w) => w.roleTitle === 'Red Team Operator')!;
    const reconB = teamB.find((w) => w.roleTitle === 'Recon & Threat Modeler')!;

    expect(redA).toBeDefined();
    expect(reconA).toBeDefined();
    expect(blueA).toBeDefined();
    expect(redB).toBeDefined();
    expect(reconB).toBeDefined();

    async function seedIncidentForOrg(params: {
      id: string;
      orgId: string;
      actorId: string;
      workerId: string;
      openedAt: string;
    }) {
      const assignmentId = `asg_${params.id}`;
      const sessionId = `sess_${params.id}`;
      await container.dbClient.db.insert(assignments).values({
        id: assignmentId,
        orgId: params.orgId,
        workerId: params.workerId,
        requesterPrincipalId: params.actorId,
        title: `Incident ${params.id}`,
        goal: 'Verify exploit and patch',
        acceptanceCriteriaJson: '[]',
        priority: 'high',
        status: 'running',
        ownerPrincipalId: params.actorId,
        version: 1,
        createdBy: params.actorId,
        updatedBy: params.actorId,
        createdAt: params.openedAt,
        updatedAt: params.openedAt,
      });
      await container.dbClient.db.insert(workSessions).values({
        id: sessionId,
        orgId: params.orgId,
        assignmentId,
        workerId: params.workerId,
        providerAdapter: 'bedrock',
        status: 'running',
        eventCursor: 0,
        createdBy: params.actorId,
        createdAt: params.openedAt,
        updatedAt: params.openedAt,
      });
      await container.dbClient.db.insert(securityIncidents).values({
        id: params.id,
        orgId: params.orgId,
        source: 'audit',
        targetId: 'finledger-pay',
        assignmentId,
        sessionId,
        accountableHumanId: params.actorId,
        status: 'exploiting',
        severity: 'HIGH',
        title: `Incident ${params.id}`,
        containmentMode: 'none',
        detailJson: '{}',
        version: 1,
        openedAt: params.openedAt,
        updatedAt: params.openedAt,
      });
    }

    await seedIncidentForOrg({
      id: 'inc_alpha_1',
      orgId: orgA.org.id,
      actorId: orgA.principal.id,
      workerId: redA.id,
      openedAt: '2026-11-26T01:00:00.000Z',
    });
    await seedIncidentForOrg({
      id: 'inc_beta_1',
      orgId: orgB.org.id,
      actorId: orgB.principal.id,
      workerId: redB.id,
      openedAt: '2026-11-26T01:00:00.000Z',
    });

    // Seed cost_records for Org A (using role aliases 'red' + 'red-team-verifier', 'blue')
    // and for Org B (must stay isolated from Org A).
    await container.dbClient.db.insert(costRecords).values([
      {
        id: 'cost_a_red_1',
        orgId: orgA.org.id,
        incidentId: 'inc_alpha_1',
        role: 'red',
        modelId: 'anthropic.claude-sonnet',
        inputTokens: 1200,
        outputTokens: 350,
        estimatedUsd: 0.0125,
        sandboxRuns: 2,
        sandboxMs: 1400,
        recordedAt: '2026-11-26T01:05:00.000Z',
      },
      {
        id: 'cost_a_red_2',
        orgId: orgA.org.id,
        incidentId: 'inc_alpha_1',
        role: 'red-team-verifier',
        modelId: 'sandbox',
        inputTokens: 0,
        outputTokens: 0,
        estimatedUsd: 0,
        sandboxRuns: 1,
        sandboxMs: 650,
        recordedAt: '2026-11-26T01:08:00.000Z',
      },
      {
        id: 'cost_a_blue_1',
        orgId: orgA.org.id,
        incidentId: 'inc_alpha_1',
        role: 'blue',
        modelId: 'anthropic.claude-sonnet',
        inputTokens: 900,
        outputTokens: 250,
        estimatedUsd: 0.009,
        sandboxRuns: 1,
        sandboxMs: 500,
        recordedAt: '2026-11-26T01:12:00.000Z',
      },
      {
        id: 'cost_b_red_1',
        orgId: orgB.org.id,
        incidentId: 'inc_beta_1',
        role: 'red',
        modelId: 'anthropic.claude-sonnet',
        inputTokens: 99999,
        outputTokens: 88888,
        estimatedUsd: 9.99,
        sandboxRuns: 50,
        sandboxMs: 50000,
        recordedAt: '2026-11-26T02:00:00.000Z',
      },
    ]);

    // Seed audit_runs: empty incidentIdsJson attributes to Recon; non-empty must NOT double-count;
    // Org B audit run must remain isolated.
    await container.dbClient.db.insert(auditRuns).values([
      {
        id: 'audit_a_empty',
        orgId: orgA.org.id,
        targetId: 'finledger-pay',
        auditScope: 'full_service',
        status: 'completed',
        incidentIdsJson: '[]',
        requestedBy: orgA.principal.id,
        startedAt: '2026-11-26T01:15:00.000Z',
        completedAt: '2026-11-26T01:16:30.000Z',
        modelId: 'anthropic.claude-haiku',
        inputTokens: 600,
        outputTokens: 150,
        estimatedUsd: 0.0015,
      },
      {
        id: 'audit_a_with_incident',
        orgId: orgA.org.id,
        targetId: 'finledger-pay',
        auditScope: 'full_service',
        status: 'completed',
        incidentIdsJson: JSON.stringify(['inc_alpha_1']),
        requestedBy: orgA.principal.id,
        startedAt: '2026-11-26T01:00:00.000Z',
        completedAt: '2026-11-26T01:01:00.000Z',
        modelId: 'anthropic.claude-haiku',
        inputTokens: 5000,
        outputTokens: 1000,
        estimatedUsd: 0.5,
      },
      {
        id: 'audit_b_empty',
        orgId: orgB.org.id,
        targetId: 'finledger-pay',
        auditScope: 'full_service',
        status: 'completed',
        incidentIdsJson: '[]',
        requestedBy: orgB.principal.id,
        startedAt: '2026-11-26T02:10:00.000Z',
        completedAt: '2026-11-26T02:11:00.000Z',
        modelId: 'anthropic.claude-haiku',
        inputTokens: 7777,
        outputTokens: 3333,
        estimatedUsd: 1.23,
      },
    ]);

    // Seed audit_events: denied events for redA (2), allowed event for redA (ignored),
    // denied event for redB in Org B (isolated).
    await container.dbClient.db.insert(auditEvents).values([
      {
        id: 'aud_a_denied_1',
        orgId: orgA.org.id,
        actorPrincipalId: orgA.principal.id,
        workerId: redA.id,
        action: 'tool.apply_worktree_patch',
        targetType: 'workspace',
        targetId: 'finledger-pay',
        outcome: 'denied',
        correlationId: 'corr-1',
        evidenceJson: '{}',
        occurredAt: '2026-11-26T01:07:00.000Z',
      },
      {
        id: 'aud_a_denied_2',
        orgId: orgA.org.id,
        actorPrincipalId: orgA.principal.id,
        workerId: redA.id,
        action: 'tool.governance_patch_apply',
        targetType: 'governance',
        targetId: 'sess_inc_alpha_1',
        outcome: 'denied',
        correlationId: 'corr-2',
        evidenceJson: '{}',
        occurredAt: '2026-11-26T01:10:00.000Z',
      },
      {
        id: 'aud_a_allowed_1',
        orgId: orgA.org.id,
        actorPrincipalId: orgA.principal.id,
        workerId: redA.id,
        action: 'tool.run_in_sandbox',
        targetType: 'sandbox',
        targetId: 'sess_inc_alpha_1',
        outcome: 'success',
        correlationId: 'corr-3',
        evidenceJson: '{}',
        occurredAt: '2026-11-26T01:11:00.000Z',
      },
      {
        id: 'aud_b_denied_1',
        orgId: orgB.org.id,
        actorPrincipalId: orgB.principal.id,
        workerId: redB.id,
        action: 'tool.apply_worktree_patch',
        targetType: 'workspace',
        targetId: 'finledger-pay',
        outcome: 'denied',
        correlationId: 'corr-b1',
        evidenceJson: '{}',
        occurredAt: '2026-11-26T02:05:00.000Z',
      },
    ]);

    const redDetailA = await container.services.workers.getWorkerDetail(ctxA, redA.id);
    expect(redDetailA.activeJd).not.toBeNull();
    expect(redDetailA.activeJd?.versionNumber).toBe(1);
    expect(redDetailA.activeJd?.mission).toContain('Prove or disprove');
    expect(redDetailA.activeJd?.responsibilities.length).toBeGreaterThan(0);
    expect(redDetailA.activeJd?.capabilities).toContain('sandbox:exec:run');
    expect(redDetailA.activeJd?.kpis.length).toBeGreaterThan(0);
    expect(redDetailA.activeJd?.escalationPolicy).toContain('Escalate to the accountable human');
    expect(redDetailA.metrics).toEqual({
      runsCount: 2,
      inputTokens: 1200,
      outputTokens: 350,
      estimatedUsd: 0.0125,
      sandboxRuns: 3,
      sandboxMs: 2050,
      iamDeniedCount: 2,
      lastActiveAt: '2026-11-26T01:10:00.000Z',
    });

    const reconDetailA = await container.services.workers.getWorkerDetail(ctxA, reconA.id);
    expect(reconDetailA.metrics).toEqual({
      runsCount: 1,
      inputTokens: 600,
      outputTokens: 150,
      estimatedUsd: 0.0015,
      sandboxRuns: 0,
      sandboxMs: 0,
      iamDeniedCount: 0,
      lastActiveAt: '2026-11-26T01:16:30.000Z',
    });

    const listedA = await container.services.workers.listWorkers(ctxA);
    const listedRedA = listedA.find((w) => w.id === redA.id)!;
    const listedBlueA = listedA.find((w) => w.id === blueA.id)!;
    const listedReconA = listedA.find((w) => w.id === reconA.id)!;
    expect(listedRedA.metrics).toEqual(redDetailA.metrics);
    expect(listedReconA.metrics).toEqual(reconDetailA.metrics);
    expect(listedBlueA.metrics).toEqual({
      runsCount: 1,
      inputTokens: 900,
      outputTokens: 250,
      estimatedUsd: 0.009,
      sandboxRuns: 1,
      sandboxMs: 500,
      iamDeniedCount: 0,
      lastActiveAt: '2026-11-26T01:12:00.000Z',
    });

    // Verify Org B sees only Org B metrics (no cross-org leakage in either direction).
    const redDetailB = await container.services.workers.getWorkerDetail(ctxB, redB.id);
    expect(redDetailB.metrics).toEqual({
      runsCount: 1,
      inputTokens: 99999,
      outputTokens: 88888,
      estimatedUsd: 9.99,
      sandboxRuns: 50,
      sandboxMs: 50000,
      iamDeniedCount: 1,
      lastActiveAt: '2026-11-26T02:05:00.000Z',
    });
    const reconDetailB = await container.services.workers.getWorkerDetail(ctxB, reconB.id);
    expect(reconDetailB.metrics).toEqual({
      runsCount: 1,
      inputTokens: 7777,
      outputTokens: 3333,
      estimatedUsd: 1.23,
      sandboxRuns: 0,
      sandboxMs: 0,
      iamDeniedCount: 0,
      lastActiveAt: '2026-11-26T02:11:00.000Z',
    });
  });
});
