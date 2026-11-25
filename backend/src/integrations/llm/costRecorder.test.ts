import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import { NotFoundError } from '../../core/errors';
import { securityRoutes } from '../../api/v1/security';
import { estimateLlmCostUsd, wrapSandboxWithCostRecorder, type CostRecorder } from './costRecorder';
import type { SandboxExecutor } from '../../engine/runtime/dockerSandbox';

let container: AppContainer | null = null;
const now = new Date('2026-11-23T08:00:00.000Z');

afterEach(async () => {
  if (container) {
    await container.close();
    container = null;
  }
});

async function seedOrgAndIncident(email: string) {
  if (!container) {
    container = createContainer({ clock: { now: () => now } });
    await container.jobs.outboxDispatcher.stop();
  }
  const signed = await container.services.auth.signUp(
    {
      orgName: `Org-${email}`,
      email,
      displayName: 'Cost Tester',
      password: 'StrongPassword!123',
    },
    { correlationId: `seed-${email}` },
  );
  const ctx = {
    orgId: signed.session.organization.id,
    actorId: signed.session.principal.id,
    correlationId: `corr-${email}`,
  };
  const incident = await container.services.incidents.open(ctx, {
    source: 'audit',
    targetId: 'finledger-pay',
    accountableHumanId: ctx.actorId,
    severity: 'HIGH',
    title: 'Cost tracking test incident',
  });
  return { ctx, incident, sessionToken: signed.token };
}

describe('costRecorder', () => {
  it('is best-effort: a throwing recorder never replaces the sandbox result', async () => {
    const boom = async (): Promise<never> => {
      throw new Error('db is locked');
    };
    const throwing: CostRecorder = {
      recordLlmUsage: boom,
      recordSandboxRun: boom,
      emitThinking: boom,
      getIncidentCost: boom,
    };
    const result = { exitCode: 3, stdout: 'out', stderr: 'err', timedOut: false, durationMs: 7, isolated: true };
    const sandbox: SandboxExecutor = {
      async checkHealth() {
        return { status: 'ok' };
      },
      async run() {
        return result;
      },
    };
    const ctx = { orgId: 'org_1', actorId: 'usr_1', correlationId: 'c1' };
    const tracked = wrapSandboxWithCostRecorder(sandbox, throwing, ctx, 'inc_1', 'arbiter');
    await expect(tracked.run({ command: ['true'], hostWorkdir: '/tmp' })).resolves.toEqual(result);
  });

  it('estimates USD cost deterministically across models and guards invalid inputs', () => {
    expect(estimateLlmCostUsd('us.anthropic.claude-sonnet-4-5-v1', 1_000_000, 1_000_000)).toBe(18);
    expect(estimateLlmCostUsd('us.anthropic.claude-haiku-4-5-20251001-v1:0', 1_000_000, 1_000_000)).toBe(6);
    expect(estimateLlmCostUsd('us.anthropic.claude-opus-4-1-v1', 100_000, 10_000)).toBe(2.25);
    expect(estimateLlmCostUsd('claude-sonnet-4-5', -100, Number.NaN)).toBe(0);
    // Unpriced models are unknown, never silently billed at another model's rate.
    expect(estimateLlmCostUsd('my-gateway-model', 1_000, 1_000)).toBeNull();
  });

  it('persists LLM + sandbox cost_records, aggregates totals, and emits SSE events', async () => {
    const { ctx, incident } = await seedOrgAndIncident('cost-owner@example.com');
    const recorder = container!.services.costRecorder;

    await recorder.emitThinking(ctx, {
      incidentId: incident.id,
      phase: 'started',
      role: 'patch-engineer',
      workerId: 'wrk_blue',
      modelId: 'anthropic.claude-sonnet-4-v1',
      round: 1,
    });
    await recorder.recordLlmUsage(ctx, {
      incidentId: incident.id,
      role: 'patch-engineer',
      modelId: 'anthropic.claude-sonnet-4-v1',
      inputTokens: 20_000,
      outputTokens: 2_000,
    });
    await recorder.emitThinking(ctx, {
      incidentId: incident.id,
      phase: 'finished',
      role: 'patch-engineer',
      workerId: 'wrk_blue',
      modelId: 'anthropic.claude-sonnet-4-v1',
      round: 1,
      inputTokens: 20_000,
      outputTokens: 2_000,
    });

    const baseSandbox: SandboxExecutor = {
      async checkHealth() {
        return { status: 'ok' };
      },
      async run() {
        return { exitCode: 0, stdout: 'ok', stderr: '', timedOut: false, durationMs: 345, isolated: true };
      },
    };
    const trackedSandbox = wrapSandboxWithCostRecorder(baseSandbox, recorder, ctx, incident.id, 'engagement');
    await trackedSandbox.run({ command: ['node', '-v'], hostWorkdir: '/tmp' });

    const summary = await recorder.getIncidentCost(ctx, incident.id);
    expect(summary.incidentId).toBe(incident.id);
    expect(summary.totals).toEqual({
      inputTokens: 20_000,
      outputTokens: 2_000,
      estimatedUsd: 0.09,
      sandboxRuns: 1,
      sandboxMs: 345,
    });
    expect(summary.byRole).toHaveLength(2);
    expect(summary.records).toHaveLength(2);

    const events = await container!.repositories.incidents.listRuntimeEvents(ctx.orgId, incident.sessionId, 0);
    const eventTypes = events.map((e) => e.eventType);
    expect(eventTypes).toContain('AGENT_THINKING_STARTED');
    expect(eventTypes).toContain('AGENT_THINKING_FINISHED');
    expect(eventTypes.filter((t) => t === 'COST_RECORDED')).toHaveLength(2);
  });

  it('enforces orgId isolation on service calls and GET /api/v1/security/incidents/:id/cost', async () => {
    const owner = await seedOrgAndIncident('cost-iso-1@example.com');
    const intruder = await seedOrgAndIncident('cost-iso-2@example.com');
    const recorder = container!.services.costRecorder;

    await recorder.recordLlmUsage(owner.ctx, {
      incidentId: owner.incident.id,
      role: 'threat-intel-analyst',
      modelId: 'anthropic.claude-haiku-4-v1',
      inputTokens: 1_000,
      outputTokens: 500,
    });

    await expect(recorder.getIncidentCost(intruder.ctx, owner.incident.id)).rejects.toThrow(NotFoundError);
    await expect(
      recorder.recordLlmUsage(intruder.ctx, {
        incidentId: owner.incident.id,
        role: 'threat-intel-analyst',
        modelId: 'anthropic.claude-haiku-4-v1',
        inputTokens: 1,
        outputTokens: 1,
      }),
    ).rejects.toThrow(NotFoundError);

    const app = Fastify();
    await app.register(async (scoped) => {
      scoped.addHook('onRequest', async (req) => {
        const auth = req.headers.authorization;
        const principal = auth === `Bearer ${owner.sessionToken}` ? owner.ctx : intruder.ctx;
        (req as unknown as { auth?: unknown }).auth = {
          principal: {
            id: principal.actorId,
            orgId: principal.orgId,
            email: 'user@example.com',
            displayName: 'User',
            roles: ['org_admin'],
          },
          sessionId: 'sess_test',
          correlationId: principal.correlationId,
        };
      });
      await scoped.register(securityRoutes, {
        prefix: '/api/v1/security',
        policies: container!.services.policies,
        githubPublisher: container!.services.githubPublisher,
        containment: container!.services.containment,
        rollouts: container!.services.rollouts,
        metrics: container!.services.metrics,
        trafficMonitor: container!.services.trafficMonitor,
        canaryScenarios: null,
        bench: container!.services.bench,
        costRecorder: recorder,
        requireRoles: container!.guards.requireRoles,
        notifications: container!.services.notifications,
        incidents: container!.services.incidents,
        incidentsRepo: container!.repositories.incidents,
        targetsRepo: container!.repositories.securityTargets,
        orgRepo: container!.repositories.organizations,
        audits: container!.repositories.audits,
        intel: container!.services.intel,
        auditRuns: container!.services.auditRuns,
        pipeline: container!.jobs.incidentPipeline,
        clock: container!.security.clock,
        fixturesRoot: container!.fixturesRoot,
        authenticate: container!.guards.authenticate,
      });
    });

    const okRes = await app.inject({
      method: 'GET',
      url: `/api/v1/security/incidents/${owner.incident.id}/cost`,
      headers: { authorization: `Bearer ${owner.sessionToken}` },
    });
    expect(okRes.statusCode).toBe(200);
    const body = okRes.json() as { totals: { inputTokens: number; outputTokens: number } };
    expect(body.totals.inputTokens).toBe(1_000);
    expect(body.totals.outputTokens).toBe(500);

    const deniedRes = await app.inject({
      method: 'GET',
      url: `/api/v1/security/incidents/${owner.incident.id}/cost`,
      headers: { authorization: `Bearer ${intruder.sessionToken}` },
    });
    expect(deniedRes.statusCode).toBe(404);
    await app.close();
  });
});
