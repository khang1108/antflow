import type { FastifyInstance, FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import { PUBLISHABLE_INCIDENT_STATUSES, publishVerifiedFindings, type IncidentPipeline } from '../../jobs/incidentPipeline';
import { listIncidentsFilterSchema } from '../../modules/incidents/incidents.schemas';
import type { IncidentService } from '../../modules/incidents/incidents.service';
import type { IncidentsRepository } from '../../modules/incidents/incidents.repository';
import type { SecurityTargetsRepository } from '../../modules/incidents/securityTargets.repository';
import {
  assertRepoRefIsNotInternal,
  loadTargetManifest,
} from '../../modules/security-engine/targets/targetRegistry';
import type { OrganizationRepository } from '../../repositories/organizationRepository';
import type { AuditRepository } from '../../repositories/auditRepository';
import type { IntelService } from '../../modules/security-engine/intel/intel.service';
import type { Clock } from '../../core/security';
import { createSecretRedactor } from '../../modules/security-engine/guardrails/secretRedactor';

import { buildIncidentDetailView } from '../../modules/incidents/incidentDetailView';
import type { NotificationOutbox } from '../../modules/notifications/notifications.outbox';
import { notificationSchema } from '../../modules/security-engine/contracts/incident';

import type { PoliciesService } from '../../modules/policies/policies.service';
import type { GitHubPublisher } from '../../modules/integrations/github/githubPublisher';
import type { BadPatchBenchService } from '../../modules/security-engine/bench/badPatchBench.service';
import type { CostRecorder } from '../../modules/security-engine/llm/costRecorder';
import { createRemediationPolicySchema, revokeRemediationPolicySchema, listPoliciesQuerySchema, approvalDecisionSchema, approvalSchema } from '../../modules/policies/policies.schemas';
import { remediationPolicySchema } from '../../modules/security-engine/contracts/incident';
import { targetManifestSchema } from '../../modules/security-engine/contracts/types';
import { describeSkillPacks } from '../../modules/security-engine/skills';
import type { ContainmentService } from '../../modules/containment/containment.service';
import type { RolloutController } from '../../modules/rollouts/rolloutController';
import { containmentDeploymentInputSchema, containmentRenewalInputSchema, containmentActionSchema, detectionRuleSchema, incidentMetricsSchema, rolloutSchema, trafficEventSchema } from '../../modules/security-engine/contracts/incident';
import type { IncidentMetricsService } from '../../modules/incidents/incidentMetrics';
import type { TrafficMonitor } from '../../modules/monitoring/trafficMonitor';
import type { CanaryScenarioService } from '../../modules/security-engine/bench/canaryScenario.service';

export interface SecurityRoutesOptions {
  policies: PoliciesService;
  githubPublisher: GitHubPublisher;
  containment: ContainmentService;
  rollouts: RolloutController;
  metrics: IncidentMetricsService;
  trafficMonitor: TrafficMonitor;
  /** Null unless ANTFLOW_DEMO is on; the demo route then answers 404. */
  canaryScenarios: CanaryScenarioService | null;
  bench: BadPatchBenchService;
  costRecorder?: CostRecorder;
  requireRoles: (...roles: string[]) => preHandlerHookHandler;
  notifications: NotificationOutbox;
  incidents: IncidentService;
  incidentsRepo: IncidentsRepository;
  targetsRepo: SecurityTargetsRepository;
  orgRepo: OrganizationRepository;
  audits: AuditRepository;
  intel: IntelService;
  pipeline: IncidentPipeline;
  clock: Clock;
  fixturesRoot: string;
  authenticate: preHandlerHookHandler;
}

const targetIdParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });
const incidentIdParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });
const eventsQuerySchema = z.object({ cursor: z.coerce.number().int().min(0).default(0) });
const closeBodySchema = z.object({ reason: z.string().trim().min(1).max(1000) });
const registerTargetBodySchema = z.object({
  targetId: z.string().trim().min(1).max(120),
  // Defaults to the registering human (spec §6.3: assigned at registration, never from a file).
  ownerPrincipalId: z.string().trim().min(1).max(120).optional(),
  // Spec §6.3 / plan §6 step 2: the GitHub repo can be set at registration when the on-disk
  // manifest does not declare it. If both are set they must agree.
  githubRepo: targetManifestSchema.shape.githubRepo,
});

const importAdvisoryBodySchema = z.object({
  advisory: z.unknown().refine((value) => value !== undefined, 'advisory is required'),
  targetIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});

const benchRunBodySchema = z.object({ targetId: z.string().trim().min(1).max(120) }).strict();
const benchLatestQuerySchema = z.object({ targetId: z.string().trim().min(1).max(120).optional() }).strict();

const SSE_POLL_INTERVAL_MS = 1000;
const RERUNNABLE_STATUSES = new Set(['received', 'escalated']);
// Model-written exploit scenarios are stored verbatim for replay fidelity; anything leaving the
// API goes through the redactor so a secret echoed into a scenario never reaches the renderer.
const responseRedactor = createSecretRedactor();

export const securityRoutes: FastifyPluginAsync<SecurityRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  const { incidents, incidentsRepo, targetsRepo, orgRepo, intel, pipeline, clock, fixturesRoot } =
    options;

  app.addHook('preHandler', options.authenticate);

  function toCtx(request: { authContext?: { orgId: string; actorId: string; correlationId: string } }) {
    const auth = request.authContext!;
    return { orgId: auth.orgId, actorId: auth.actorId, correlationId: auth.correlationId };
  }

  // P3: the Autonomy Policy extends the remediation policy; /policies/remediation stays as an alias.
  for (const base of ['/policies/autonomy', '/policies/remediation']) {
    app.get(base, async (request) => {
      const filters = listPoliciesQuerySchema.parse(request.query);
      return z.object({ policies: z.array(remediationPolicySchema) }).parse({ policies: await options.policies.listPolicies(toCtx(request), filters) });
    });
    app.post(base, { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
      const policy = await options.policies.signPolicy(toCtx(request), createRemediationPolicySchema.parse(request.body));
      return reply.status(201).send(z.object({ policy: remediationPolicySchema }).parse({ policy }));
    });
    app.post(`${base}/:id/revoke`, { preHandler: options.requireRoles('org_admin') }, async (request) => {
      const { id } = incidentIdParamsSchema.parse(request.params);
      const body = revokeRemediationPolicySchema.parse(request.body ?? {});
      return z.object({ policy: remediationPolicySchema }).parse({ policy: await options.policies.revokePolicy(toCtx(request), id, body.reason) });
    });
  }

  // Level-1 containment (P3 R3). Lifting is org_admin only at the route; the service re-checks.
  app.get('/incidents/:id/containment', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const view = await options.containment.getForIncident(toCtx(request), id);
    return z.object({ actions: z.array(containmentActionSchema), detectionRules: z.array(detectionRuleSchema) }).parse(view);
  });
  app.get('/containment/pending', async (request) => {
    return z.object({ actions: z.array(containmentActionSchema) }).parse({ actions: await options.containment.listPending(toCtx(request)) });
  });
  app.post('/containment/:id/lift', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(1).max(500) }).parse(request.body);
    const { emergency } = z.object({ emergency: z.boolean().default(false) }).parse(request.body);
    return z.object({ action: containmentActionSchema }).parse({ action: await options.containment.lift(toCtx(request), id, body.reason, emergency) });
  });
  app.post('/containment/:id/renew', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = containmentRenewalInputSchema.parse(request.body);
    return z.object({ action: containmentActionSchema }).parse({ action: await options.containment.renew(toCtx(request), id, body) });
  });
  app.post('/containment/:id/deployment', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = containmentDeploymentInputSchema.parse(request.body);
    return z.object({ action: containmentActionSchema }).parse({ action: await options.containment.confirmDeployment(toCtx(request), id, body) });
  });
  app.post('/containment/:id/decision', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = approvalDecisionSchema.parse(request.body);
    return z.object({ action: containmentActionSchema }).parse({ action: await options.containment.decide(toCtx(request), id, body.decision, body.note) });
  });
  // Staging canary rollouts (pre-merge verification). Abort/rollback are org_admin; neither touches containment.
  app.get('/incidents/:id/rollouts', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    return z.object({ rollouts: z.array(rolloutSchema) }).parse({ rollouts: await options.rollouts.listForIncident(toCtx(request), id) });
  });
  app.get('/rollouts/:id', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    return z.object({ rollout: rolloutSchema }).parse({ rollout: await options.rollouts.get(toCtx(request), id) });
  });
  app.post('/rollouts/:id/abort', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(1).max(300) }).parse(request.body);
    await options.rollouts.get(toCtx(request), id);
    return z.object({ rollout: rolloutSchema }).parse({ rollout: await options.rollouts.abort(toCtx(request), id, body.reason) });
  });
  app.post('/rollouts/:id/rollback', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(1).max(300) }).parse(request.body);
    await options.rollouts.get(toCtx(request), id);
    return z.object({ rollout: rolloutSchema }).parse({ rollout: await options.rollouts.rollback(toCtx(request), id, `manual rollback by ${toCtx(request).actorId}: ${body.reason}`) });
  });
  // Stable variant behind the Shield Gateway (needed before any traffic or rollout).
  app.get('/targets/:id/deployment', async (request) => {
    const { id } = targetIdParamsSchema.parse(request.params);
    return options.rollouts.deploymentStatus(toCtx(request), id);
  });
  app.post('/targets/:id/deployment/start', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = targetIdParamsSchema.parse(request.params);
    return options.rollouts.ensureServing(toCtx(request), id);
  });
  // Demo metrics M1/M2/M3/M6 measured from stored events (spec §9.3).
  app.get('/incidents/:id/metrics', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    return z.object({ metrics: incidentMetricsSchema }).parse({ metrics: await options.metrics.compute(toCtx(request), id) });
  });
  // Shield Gateway monitoring for Signal Sources (counts and PII-masked blocked requests only).
  app.get('/monitoring/traffic', async (request) => {
    const query = z.object({ targetId: z.string().trim().min(1).max(120), windowSeconds: z.coerce.number().int().min(10).max(3600).optional() }).strict().parse(request.query);
    return { traffic: await options.trafficMonitor.summary(toCtx(request).orgId, query.targetId, query.windowSeconds) };
  });
  app.get('/monitoring/detections', async (request) => {
    const query = z.object({ targetId: z.string().trim().min(1).max(120).optional(), limit: z.coerce.number().int().min(1).max(100).optional() }).strict().parse(request.query);
    return z.object({ detections: z.array(trafficEventSchema) }).parse({ detections: await options.trafficMonitor.detections(toCtx(request).orgId, query.targetId, query.limit) });
  });
  // Demo only (ANTFLOW_DEMO=1): a real-but-slow fix through the real Trust Gate and staging canary.
  app.post('/demo/canary-scenarios/:name/run', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    if (!options.canaryScenarios) throw new NotFoundError('Demo routes are disabled (set ANTFLOW_DEMO=1)');
    const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(request.params);
    const body = z.object({ targetId: z.string().trim().min(1).max(120).default('minibank-mobile') }).strict().parse(request.body ?? {});
    const started = await options.canaryScenarios.run(toCtx(request), { name, targetId: body.targetId });
    return reply.status(202).send(started);
  });
  app.get('/approvals', async (request) => {
    z.object({}).strict().parse(request.query);
    return z.object({ approvals: z.array(approvalSchema) }).parse({ approvals: await options.githubPublisher.listApprovals(toCtx(request)) });
  });
  app.post('/approvals/:id/decision', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = approvalDecisionSchema.parse(request.body);
    return z.object({ approval: approvalSchema }).parse({ approval: await options.githubPublisher.decideApproval(toCtx(request), id, body.decision, body.note) });
  });

  // Bad Patch Bench (spec §3.6, AC-07, M4): org_admin starts a run in the background; anyone in
  // the org reads the latest result. Patch contents never leave the server, only ids and labels.
  app.post('/bench/bad-patches/run', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const { targetId } = benchRunBodySchema.parse(request.body);
    const started = await options.bench.start(toCtx(request), targetId);
    return reply.status(202).send({ ...started, status: 'queued' });
  });
  app.get('/bench/bad-patches/latest', async (request) => {
    const { targetId } = benchLatestQuerySchema.parse(request.query);
    return responseRedactor.redactObject(await options.bench.latest(toCtx(request), targetId));
  });

  app.get('/notifications', async (request) => {
    const query = z.object({
      unreadOnly: z.enum(['true', 'false']).transform(v => v === 'true').optional(),
      limit: z.coerce.number().int().min(1).max(100).optional(),
    }).parse(request.query);
    const notifications = await options.notifications.listInAppNotifications(toCtx(request).orgId, query);
    return z.object({ notifications: z.array(notificationSchema) }).parse({ notifications });
  });

  app.post('/notifications/:id/read', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const notification = await options.notifications.markNotificationRead(toCtx(request).orgId, id, clock.now().toISOString());
    return z.object({ notification: notificationSchema }).parse({ notification });
  });

  app.get('/targets', async (request) => {
    const targets = await targetsRepo.listByOrg(toCtx(request).orgId);
    return { targets, skillPacks: describeSkillPacks() };
  });

  app.get('/targets/:id', async (request) => {
    const { id } = targetIdParamsSchema.parse(request.params);
    const target = await targetsRepo.getByTargetId(toCtx(request).orgId, id);
    if (!target) throw new NotFoundError(`Target '${id}' not found`);
    return target;
  });

  app.post('/targets', async (request, reply) => {
    const ctx = toCtx(request);
    const body = registerTargetBodySchema.parse(request.body);

    const ownerPrincipalId = body.ownerPrincipalId ?? ctx.actorId;
    const principal = await orgRepo.getPrincipalById(ctx.orgId, ownerPrincipalId);
    if (!principal || principal.isActive === false) {
      throw new ValidationError('ownerPrincipalId must be an active principal of this organization');
    }

    // The manifest (start command, env file, lockfiles) is only ever read from the on-disk
    // target, never from the request: exposure and the sandbox must see the same manifest.
    // ownerPrincipalId is never read from a file.
    const manifest = loadTargetManifest({ fixturesRoot, targetId: body.targetId });
    if (manifest.targetId !== body.targetId) {
      throw new ValidationError('manifest.targetId must equal targetId');
    }
    assertRepoRefIsNotInternal(manifest.repoRef);
    if (body.githubRepo && manifest.githubRepo && body.githubRepo !== manifest.githubRepo) {
      throw new ValidationError('githubRepo conflicts with the githubRepo declared in the target manifest');
    }
    const githubRepo = manifest.githubRepo ?? body.githubRepo;

    if (await targetsRepo.getByTargetId(ctx.orgId, body.targetId)) {
      throw new ConflictError(`Target '${body.targetId}' is already registered`);
    }

    const created = await targetsRepo.create(ctx, {
      manifest: githubRepo ? { ...manifest, githubRepo } : manifest,
      ownerPrincipalId,
      nowIso: clock.now().toISOString(),
    });
    // `target` is the frontend contract; `language`/`defaultSkillPacks` are flattened for it.
    return reply.status(201).send({
      target: {
        ...created,
        language: created.manifest.runtime.language,
        defaultSkillPacks: created.manifest.defaultSkillPacks,
      },
    });
  });

  // Re-reads a registered target's manifest from disk (e.g. after declaring githubRepo or changing
  // baseBranch). Same trust rules as registration: the manifest comes only from the file, never the
  // request. ownerPrincipalId is not part of the manifest and is left unchanged.
  app.post('/targets/:id/resync', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const existing = await targetsRepo.getByTargetId(ctx.orgId, id);
    if (!existing) throw new NotFoundError(`Target '${id}' not found`);

    const manifest = loadTargetManifest({ fixturesRoot, targetId: id });
    if (manifest.targetId !== id) throw new ValidationError('manifest.targetId must equal targetId');
    assertRepoRefIsNotInternal(manifest.repoRef);
    // A githubRepo set at registration (request body) survives a manifest that does not declare one.
    const githubRepo = manifest.githubRepo ?? existing.githubRepo ?? undefined;
    const next = githubRepo ? { ...manifest, githubRepo } : manifest;

    const updated = await targetsRepo.updateManifest(ctx.orgId, id, next, clock.now().toISOString());
    if (!updated) throw new NotFoundError(`Target '${id}' not found`);
    await options.audits.append(ctx, {
      action: 'security:target:resync',
      targetType: 'security_target',
      targetId: id,
      outcome: 'success',
      evidence: {
        before: { repoRef: existing.repoRef, githubRepo: existing.githubRepo, baseBranch: existing.baseBranch },
        after: { repoRef: updated.repoRef, githubRepo: updated.githubRepo, baseBranch: updated.baseBranch },
      },
    });
    return {
      target: {
        ...updated,
        language: updated.manifest.runtime.language,
        defaultSkillPacks: updated.manifest.defaultSkillPacks,
      },
    };
  });

  app.get('/advisories', async (request) => {
    return { advisories: await intel.listAdvisories(toCtx(request)) };
  });

  app.post('/advisories', async (request, reply) => {
    const body = importAdvisoryBodySchema.parse(request.body);
    const result = await intel.importAdvisory(toCtx(request), body.advisory, {
      targetIds: body.targetIds,
    });
    return reply.status(201).send(result);
  });

  app.get('/incidents', async (request) => {
    const filter = listIncidentsFilterSchema.parse(request.query);
    const ctx = toCtx(request);
    const [rows, counts] = await Promise.all([
      incidents.list(ctx, filter),
      incidentsRepo.countFindingsByIncident(ctx.orgId),
    ]);
    return responseRedactor.redactObject({
      incidents: rows.map((row) => ({ ...row, findingsCount: counts.get(row.id) ?? 0 })),
    });
  });

  app.get('/incidents/:id', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const ctx = toCtx(request);
    const detail = await incidents.get(ctx, id);
    const trustReports = await incidents.listTrustReports(ctx, id);
    // Raw aggregate (findings/artifacts) plus the four Incident Command blocks (§6.8).
    return responseRedactor.redactObject({ ...detail, ...buildIncidentDetailView(detail, trustReports) });
  });

  // Trust Gate G1-G7 reports for the incident's findings, newest first (spec §3.6). Org-scoped.
  app.get('/incidents/:id/trust-report', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const reports = await incidents.listTrustReports(toCtx(request), id);
    const latestByFinding = new Map<string, (typeof reports)[number]>();
    for (const report of reports) if (!latestByFinding.has(report.findingId)) latestByFinding.set(report.findingId, report);
    return responseRedactor.redactObject({ incidentId: id, latest: [...latestByFinding.values()], reports });
  });

  // Aggregated LLM & sandbox cost telemetry for one incident (T9). Org-scoped.
  app.get('/incidents/:id/cost', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const ctx = toCtx(request);
    if (!options.costRecorder) {
      await incidents.get(ctx, id);
      return {
        incidentId: id,
        totals: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0, sandboxRuns: 0, sandboxMs: 0 },
        byRole: [],
        records: [],
        unpricedModelIds: [],
      };
    }
    return responseRedactor.redactObject(await options.costRecorder.getIncidentCost(ctx, id));
  });

  app.get('/incidents/:id/events', async (request, reply) => {
    const ctx = toCtx(request);
    const { id } = incidentIdParamsSchema.parse(request.params);
    // On reconnect the browser sends Last-Event-ID but keeps the original URL (with its initial
    // ?cursor), so the header wins; otherwise events since the first connect are replayed.
    const lastEventId = request.headers['last-event-id'];
    const query = eventsQuerySchema.parse({
      cursor: lastEventId ?? (request.query as { cursor?: string }).cursor ?? 0,
    });
    const { incident } = await incidents.get(ctx, id);

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });

    raw.write(': connected\n\n');

    let cursor = query.cursor;
    let closed = false;
    let busy = false;

    const flush = async () => {
      if (closed || busy) return;
      busy = true;
      try {
        const events = await incidentsRepo.listRuntimeEvents(ctx.orgId, incident.sessionId, cursor);
        for (const event of events) {
          raw.write(
            `id: ${event.sequenceNumber}\nevent: ${event.eventType}\ndata: ${JSON.stringify(responseRedactor.redactObject(event))}\n\n`,
          );
          cursor = event.sequenceNumber;
        }
      } finally {
        busy = false;
      }
    };

    const timer = setInterval(() => {
      void flush().catch(() => {
        closed = true;
        clearInterval(timer);
        raw.end();
      });
    }, SSE_POLL_INTERVAL_MS);

    raw.on('close', () => {
      closed = true;
      clearInterval(timer);
    });

    await flush();
  });

  app.post('/incidents/:id/close', async (request) => {
    const ctx = toCtx(request);
    const { id } = incidentIdParamsSchema.parse(request.params);
    const { reason } = closeBodySchema.parse(request.body);
    // Spec §5.2: a human closes an escalated incident as `resolved` (reason required); any
    // other open incident can only be cancelled.
    const { incident } = await incidents.get(ctx, id);
    const to = incident.status === 'escalated' ? 'resolved' : 'cancelled';
    const updated = await incidents.transition(ctx, id, to, {
      reason,
      evidence: { closedBy: ctx.actorId },
    });
    return { incident: updated };
  });

  // Retries only the publish stage (e.g. after connecting GitHub or re-syncing the target), without
  // re-running the engagement that already verified the patch. Eligibility, Trust Report and approval
  // gates are all enforced inside the publisher.
  app.post('/incidents/:id/publish', async (request) => {
    const ctx = toCtx(request);
    const { id } = incidentIdParamsSchema.parse(request.params);
    const { incident } = await incidents.get(ctx, id);
    if (!PUBLISHABLE_INCIDENT_STATUSES.includes(incident.status)) {
      throw new ConflictError(`Incident in status '${incident.status}' has nothing to publish`);
    }
    if (pipeline.isQueued(id)) {
      throw new ConflictError(`Incident ${id} is still being processed`);
    }
    const result = await publishVerifiedFindings(options.githubPublisher, incidents, ctx, id);
    if (result.attempted === 0) throw new ConflictError('Incident has no verified finding to publish');
    return { ...result, incident: (await incidents.get(ctx, id)).incident };
  });

  app.post('/incidents/:id/rerun', async (request, reply) => {
    const ctx = toCtx(request);
    const { id } = incidentIdParamsSchema.parse(request.params);
    const { incident } = await incidents.get(ctx, id);
    if (!RERUNNABLE_STATUSES.has(incident.status)) {
      throw new ConflictError(`Incident in status '${incident.status}' cannot be re-run`);
    }
    if (pipeline.isQueued(id)) {
      throw new ConflictError(`Incident ${id} is already being processed`);
    }
    if (incident.status === 'escalated') {
      await incidents.transition(ctx, id, 'contained_remediating', {
        reason: `Re-run requested by ${ctx.actorId}`,
      });
    }
    if (!pipeline.enqueue(ctx.orgId, id)) {
      throw new ConflictError(`Incident ${id} is already being processed`);
    }
    return reply.status(202).send({ incidentId: id, enqueued: true });
  });
};
