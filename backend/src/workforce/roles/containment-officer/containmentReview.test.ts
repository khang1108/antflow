import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createContainer, type AppContainer } from '../../../container';
import type { RequestContext } from '../../../core/context';
import { createDatabaseClient } from '../../../db/client';
import { organizations, trafficEvents } from '../../../db/schema';
import type { GatewayRule } from '../../../contracts/incident';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { AUTHORIZED_SECURITY_FRAMING, SilentModelRefusalError } from '../../harness/agentHarness';
import type { CostTelemetry } from '../../../integrations/llm/costRecorder';
import { buildRequestExcerpt, sliceRequest } from '../../../shield/gateway/requestExcerpt';
import { createContainmentRepository } from '../../../shield/containment/containment.repository';
import {
  createContainmentOfficerPort,
  createContainmentReviewer,
  type ContainmentOfficerPort,
} from './containmentReview';

const ctx: RequestContext = { orgId: 'org1', actorId: 'usr_1', correlationId: 'c1' };
const redactor = createSecretRedactor();
const rule: GatewayRule = {
  id: 'r-proto',
  kind: 'block_signature',
  method: 'PATCH',
  path: '/me/preferences',
  matchers: [{ location: 'body', pattern: 'isPremium' }],
  description: 'Block isPremium writes on preferences',
};

function excerpt(body: string) {
  return buildRequestExcerpt(
    sliceRequest({ query: '', contentType: 'application/json', body: Buffer.from(body), authorization: undefined, clientIp: '10.0.0.1', salt: 's' }),
    redactor,
  );
}

async function setup() {
  const dbClient = createDatabaseClient(':memory:');
  // The action's incident chain is irrelevant to the review; skip it.
  await dbClient.db.run(sql`PRAGMA foreign_keys = OFF`);
  await dbClient.db.insert(organizations).values({ id: 'org1', name: 'Org', createdAt: 'now', updatedAt: 'now' });
  const rows: Array<{ demoActor: string | null; status: number; body: string; blocked?: string }> = [
    { demoActor: 'legit', status: 200, body: '{"theme":"dark"}' },
    { demoActor: 'legit', status: 200, body: '{"theme":"light","isPremium":false}' }, // legit but matched: a false positive
    { demoActor: null, status: 204, body: '{"lang":"vi"}' },
    { demoActor: null, status: 500, body: '{"isPremium":true}' }, // unlabeled non-2xx: not counted as legit
    { demoActor: 'attacker', status: 200, body: '{"isPremium":true}' }, // attacker: never part of the sample
    { demoActor: 'legit', status: 403, body: '{"isPremium":true}', blocked: 'r-proto' }, // already blocked: excluded
  ];
  await dbClient.db.insert(trafficEvents).values(rows.map((row, i) => ({
    id: `te_${i}`, orgId: 'org1', targetId: 'finledger-pay', variant: 'stable', method: 'PATCH', path: '/me/preferences',
    status: row.status, latencyMs: 5, blockedByRuleId: row.blocked ?? null, demoActor: row.demoActor, attackSucceeded: null,
    requestExcerpt: excerpt(row.body), occurredAt: `2026-11-25T10:00:0${i}.000Z`, expiresAt: '2026-12-25T00:00:00.000Z',
  })));
  const repo = createContainmentRepository(dbClient);
  const action = await repo.create('org1', {
    incidentId: 'inc_1', targetId: 'finledger-pay', status: 'pending_approval', rule, policyId: null,
    approvalRequestId: 'apr_1', expiresAt: '2026-11-26T00:00:00.000Z', nowIso: '2026-11-25T10:00:00.000Z',
  });
  return { dbClient, repo, action };
}

describe('I-7 — the Containment Officer review cannot change the rule or its state', () => {
  it('attaches the replayed false-positive rate and rationale; rule, status and expiry are unchanged', async () => {
    const { dbClient, repo, action } = await setup();
    const officer: ContainmentOfficerPort = {
      authorize: vi.fn(async () => 'wrk_officer'),
      explain: vi.fn(async () => 'Blocks premium-toggle saves for some users; 1 of 3 legit requests matched.'),
    };
    const reviewer = createContainmentReviewer({ dbClient, repo, officer, clock: { now: () => new Date('2026-11-25T11:00:00Z') } });

    const review = await reviewer.reviewContainment(ctx, action);
    expect(review).toMatchObject({ sampledLegitRequests: 3, matchedLegitRequests: 1, reviewedBy: 'wrk_officer' });
    expect(review.falsePositiveRate).toBeCloseTo(1 / 3);
    expect(review.rationale).toMatch(/premium-toggle/);

    const stored = (await repo.findById('org1', action.id))!;
    expect(stored.review).toEqual(review);
    expect(JSON.stringify(stored.rule)).toBe(JSON.stringify(action.rule));
    expect(stored.status).toBe('pending_approval');
    expect(stored.expiresAt).toBe(action.expiresAt);
    expect(stored.approvalRequestId).toBe(action.approvalRequestId);

    // A later lifecycle write (status change) keeps the review: the merge never drops it.
    const activated = await repo.updateStatus('org1', action.id, ['pending_approval'], {
      status: 'active', activatedAt: '2026-11-25T12:00:00.000Z', lifecycle: { deployment: null, history: [] }, nowIso: '2026-11-25T12:00:00.000Z',
    });
    expect(activated?.review).toEqual(review);
  });

  it('a model or gate failure leaves rationale null but still attaches the deterministic rate', async () => {
    const { dbClient, repo, action } = await setup();
    const officer: ContainmentOfficerPort = {
      authorize: vi.fn(async () => { throw new Error('denied'); }),
      explain: vi.fn(async () => 'never'),
    };
    const reviewer = createContainmentReviewer({ dbClient, repo, officer, clock: { now: () => new Date('2026-11-25T11:00:00Z') } });
    const review = await reviewer.reviewContainment(ctx, action);
    expect(review.rationale).toBeNull();
    expect(review.reviewedBy).toBeNull();
    expect(review.sampledLegitRequests).toBe(3);
    expect(officer.explain).not.toHaveBeenCalled();
    expect((await repo.findById('org1', action.id))?.status).toBe('pending_approval');
  });
});

function officerTextResult(text: string, inputTokens = 100, outputTokens = 28): LanguageModelV3GenerateResult {
  return {
    content: text ? [{ type: 'text', text }] : [],
    finishReason: { unified: 'stop', raw: 'end_turn' },
    usage: {
      inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
    },
    warnings: [],
  };
}

describe('REQ-017 — Containment Officer compiles JD + Skills prompt, uses runWorkerLoop & records cost telemetry', () => {
  const tempDirs: string[] = [];
  const containers: AppContainer[] = [];

  afterEach(async () => {
    while (containers.length > 0) await containers.pop()!.close();
    while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
  });

  it('REQ_017_containment_officer_compiles_JD_and_skills_prompt_runs_worker_loop_and_records_cost_telemetry', async () => {
    const worktreesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-co-wt-'));
    tempDirs.push(worktreesRoot);
    const container = createContainer({ dbPath: ':memory:' });
    containers.push(container);
    await container.jobs.outboxDispatcher.stop();

    const signed = await container.services.auth.signUp(
      {
        orgName: 'Containment Org',
        email: 'owner@contain.dev',
        displayName: 'Contain Owner',
        password: 'StrongPassword!123',
      },
      { correlationId: 'corr-co' },
    );
    const testCtx: RequestContext = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'corr-co',
    };
    const incident = await container.services.incidents.open(testCtx, {
      source: 'audit',
      targetId: 'finledger-pay',
      accountableHumanId: testCtx.actorId,
      severity: 'HIGH',
      title: 'Containment officer telemetry check',
    });

    const repo = createContainmentRepository(container.dbClient);
    const action = await repo.create(testCtx.orgId, {
      incidentId: incident.id,
      targetId: 'finledger-pay',
      status: 'pending_approval',
      rule,
      policyId: null,
      approvalRequestId: null,
      expiresAt: '2026-11-26T00:00:00.000Z',
      nowIso: '2026-11-25T10:00:00.000Z',
    });

    const model = new MockLanguageModelV3({
      doGenerate: [
        officerTextResult('Rule scopes PATCH /me/preferences; 1 of 3 legit requests matched.', 140, 22),
      ],
    });
    const emitThinkingSpy = vi.fn(container.services.costRecorder.emitThinking);
    const recordLlmUsageSpy = vi.fn(container.services.costRecorder.recordLlmUsage);
    const costRecorder: CostTelemetry = {
      emitThinking: emitThinkingSpy,
      recordLlmUsage: recordLlmUsageSpy,
      recordSandboxRun: container.services.costRecorder.recordSandboxRun,
    };

    const officer = createContainmentOfficerPort({
      workers: container.services.workers,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      worktreesRoot,
      resolveWorkerModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
      costRecorder,
      accountableHumanOf: async () => testCtx.actorId,
    });

    const workerId = await officer.authorize(testCtx, action);
    const text = await officer.explain(testCtx, workerId, '<containment_data>{}</containment_data>');

    expect(text).toContain('PATCH /me/preferences');
    const promptSent = JSON.stringify(model.doGenerateCalls[0]?.prompt ?? []);
    expect(promptSent).toContain('## Mission');
    expect(promptSent).toContain('## Skill Pack: fintech-superapp-tt77');
    expect(promptSent).toContain(AUTHORIZED_SECURITY_FRAMING);

    expect(emitThinkingSpy).toHaveBeenCalledWith(
      testCtx,
      expect.objectContaining({
        incidentId: incident.id,
        phase: 'started',
        role: 'containment-officer',
        workerId,
      }),
    );
    expect(emitThinkingSpy).toHaveBeenCalledWith(
      testCtx,
      expect.objectContaining({
        incidentId: incident.id,
        phase: 'finished',
        role: 'containment-officer',
        workerId,
      }),
    );
    expect(recordLlmUsageSpy).toHaveBeenCalledWith(
      testCtx,
      expect.objectContaining({
        incidentId: incident.id,
        role: 'containment-officer',
        inputTokens: 140,
        outputTokens: 22,
      }),
    );
  });

  it('REQ_017_containment_officer_throws_SilentModelRefusalError_on_empty_zero_token_response', async () => {
    const worktreesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-co-silent-'));
    tempDirs.push(worktreesRoot);
    const container = createContainer({ dbPath: ':memory:' });
    containers.push(container);
    await container.jobs.outboxDispatcher.stop();

    const signed = await container.services.auth.signUp(
      {
        orgName: 'Silent Org',
        email: 'owner@silent.dev',
        displayName: 'Silent Owner',
        password: 'StrongPassword!123',
      },
      { correlationId: 'corr-co-silent' },
    );
    const testCtx: RequestContext = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'corr-co-silent',
    };
    const incident = await container.services.incidents.open(testCtx, {
      source: 'audit',
      targetId: 'finledger-pay',
      accountableHumanId: testCtx.actorId,
      severity: 'HIGH',
      title: 'Silent test',
    });

    const repo = createContainmentRepository(container.dbClient);
    const action = await repo.create(testCtx.orgId, {
      incidentId: incident.id,
      targetId: 'finledger-pay',
      status: 'pending_approval',
      rule,
      policyId: null,
      approvalRequestId: null,
      expiresAt: '2026-11-26T00:00:00.000Z',
      nowIso: '2026-11-25T10:00:00.000Z',
    });

    const silentModel = new MockLanguageModelV3({
      doGenerate: [officerTextResult('', 50, 0)],
    });

    const officer = createContainmentOfficerPort({
      workers: container.services.workers,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      worktreesRoot,
      resolveWorkerModel: async () => ({
        model: silentModel,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
      accountableHumanOf: async () => testCtx.actorId,
    });

    const workerId = await officer.authorize(testCtx, action);
    await expect(officer.explain(testCtx, workerId, '<containment_data>{}</containment_data>')).rejects.toBeInstanceOf(
      SilentModelRefusalError,
    );
  });

  it('REQ_017_container_wires_costRecorder_into_containment_officer', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: [officerTextResult('Containment impacts profile preferences only.', 110, 18)],
    });
    const container = createContainer({
      dbPath: ':memory:',
      resolveWorkerModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
    });
    containers.push(container);
    await container.jobs.outboxDispatcher.stop();

    const signed = await container.services.auth.signUp(
      {
        orgName: 'Wired Org',
        email: 'owner@wired.dev',
        displayName: 'Wired Owner',
        password: 'StrongPassword!123',
      },
      { correlationId: 'corr-wired' },
    );
    const testCtx: RequestContext = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'corr-wired',
    };
    const incident = await container.services.incidents.open(testCtx, {
      source: 'audit',
      targetId: 'finledger-pay',
      accountableHumanId: testCtx.actorId,
      severity: 'HIGH',
      title: 'Container wiring test',
    });

    const action = await container.services.containment.activate(testCtx, { incidentId: incident.id, rule });

    // Wait briefly for fire-and-forget onProposed reviewContainment to complete
    for (let i = 0; i < 40; i += 1) {
      const view = await container.services.containment.getForIncident(testCtx, incident.id);
      if (view.actions.find((a) => a.id === action.id)?.review) break;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const cost = await container.services.costRecorder.getIncidentCost(testCtx, incident.id);
    const coBucket = cost.byRole.find((b) => b.role === 'containment-officer');
    expect(coBucket).toBeDefined();
    expect(coBucket?.inputTokens).toBe(110);
    expect(coBucket?.outputTokens).toBe(18);
  });

  it('REQ_017_containment_officer_port_isolates_concurrent_incident_authorizations', async () => {
    const { action } = await setup();
    const workers = {
      listWorkers: vi.fn(async () => [
        { id: 'wrk_officer', roleTitle: 'Containment Officer', lifecycleState: 'active', runtimeBindingRef: null },
      ]),
      getWorkerDetail: vi.fn(async () => ({
        grants: [
          {
            effect: 'allow',
            actionScope: 'containment:action:propose',
            resourceScope: 'containment:target:inc_*',
            revokedAt: null,
          },
        ],
      })),
      grantCapabilities: vi.fn(async () => []),
    } as never;
    const thinkingIncidents: string[] = [];
    const port = createContainmentOfficerPort({
      workers,
      worktreesRoot: '/tmp/antflow-wt',
      capabilityGrantRepository: {
        listEffectiveByWorker: vi.fn(async () => [
          {
            id: 'g1',
            orgId: 'org1',
            workerId: 'wrk_officer',
            effect: 'allow',
            actionScope: 'containment:action:propose',
            resourceScope: 'containment:target:inc_*',
            conditions: {},
            expiresAt: null,
            revokedAt: null,
          },
        ]),
      } as never,
      auditRepository: { append: vi.fn(async () => undefined) } as never,
      accountableHumanOf: vi.fn(async () => 'usr_1'),
      resolveWorkerModel: async () => ({
        model: new MockLanguageModelV3({
          doGenerate: async () => {
            await new Promise((resolve) => setTimeout(resolve, 15));
            return {
              content: [{ type: 'text', text: 'Isolated incident rationale.' }],
              finishReason: { unified: 'stop', raw: 'end_turn' },
              usage: {
                inputTokens: { total: 40, noCache: 40, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 10, text: 10, reasoning: 0 },
              },
              warnings: [],
            };
          },
        }),
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
      clock: { now: () => new Date('2026-11-26T10:00:00Z') },
      costRecorder: {
        recordLlmUsage: vi.fn(async (_c, evt) => {
          thinkingIncidents.push(`usage:${evt.incidentId}`);
        }),
        emitThinking: vi.fn(async (_c, evt) => {
          thinkingIncidents.push(`${evt.phase}:${evt.incidentId}`);
        }),
        recordSandboxRun: vi.fn(async () => undefined),
      } as unknown as CostTelemetry,
    });

    const ctxA: RequestContext = { orgId: 'org1', actorId: 'usr_1', correlationId: 'corr-A' };
    const ctxB: RequestContext = { orgId: 'org1', actorId: 'usr_1', correlationId: 'corr-B' };
    const idA = await port.authorize(ctxA, { ...action, id: 'act_A', incidentId: 'inc_A' });
    const idB = await port.authorize(ctxB, { ...action, id: 'act_B', incidentId: 'inc_B' });
    await Promise.all([port.explain(ctxA, idA, 'data A'), port.explain(ctxB, idB, 'data B')]);

    expect(thinkingIncidents.filter((e) => e.endsWith(':inc_A')).length).toBeGreaterThanOrEqual(3);
    expect(thinkingIncidents.filter((e) => e.endsWith(':inc_B')).length).toBeGreaterThanOrEqual(3);
  });
});

