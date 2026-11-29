import { z } from 'zod';
import { NotFoundError } from '../../../core/errors';
import { approvalDecisionSchema } from '../../../platform/policies/policies.schemas';
import { getSharedAnomalyRetriager } from '../../../workflow/signals/runtime/anomaly.job';
import {
  containmentActionSchema,
  containmentDeploymentInputSchema,
  containmentRenewalInputSchema,
  detectionRuleSchema,
  rolloutSchema,
  trafficEventSchema,
} from '../../../contracts/incident';
import { incidentIdParamsSchema, responseRedactor, targetIdParamsSchema, toCtx, type SecurityRouteRegistrar } from './shared';

export const registerDefenseRolloutRoutes: SecurityRouteRegistrar = (app, options) => {
  // Level-1 containment (P3 R3). Lifting is org_admin only at the route; the service re-checks.
  app.get('/incidents/:id/containment', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const view = await options.containment.getForIncident(toCtx(request), id);
    return z
      .object({ actions: z.array(containmentActionSchema), detectionRules: z.array(detectionRuleSchema) })
      .parse(view);
  });

  app.get('/containment/pending', async (request) => {
    return z.object({ actions: z.array(containmentActionSchema) }).parse({
      actions: await options.containment.listPending(toCtx(request)),
    });
  });

  app.post('/containment/:id/lift', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(1).max(500) }).parse(request.body);
    const { emergency } = z.object({ emergency: z.boolean().default(false) }).parse(request.body);
    return z.object({ action: containmentActionSchema }).parse({
      action: await options.containment.lift(toCtx(request), id, body.reason, emergency),
    });
  });

  app.post('/containment/:id/renew', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = containmentRenewalInputSchema.parse(request.body);
    return z.object({ action: containmentActionSchema }).parse({
      action: await options.containment.renew(toCtx(request), id, body),
    });
  });

  app.post('/containment/:id/deployment', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = containmentDeploymentInputSchema.parse(request.body);
    return z.object({ action: containmentActionSchema }).parse({
      action: await options.containment.confirmDeployment(toCtx(request), id, body),
    });
  });

  app.post('/containment/:id/decision', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = approvalDecisionSchema.parse(request.body);
    return z.object({ action: containmentActionSchema }).parse({
      action: await options.containment.decide(toCtx(request), id, body.decision, body.note),
    });
  });

  // Staging canary rollouts (pre-merge verification). Abort/rollback are org_admin; neither touches containment.
  app.get('/incidents/:id/rollouts', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    return z.object({ rollouts: z.array(rolloutSchema) }).parse({
      rollouts: await options.rollouts.listForIncident(toCtx(request), id),
    });
  });

  app.get('/rollouts/:id', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    return z.object({ rollout: rolloutSchema }).parse({
      rollout: await options.rollouts.get(toCtx(request), id),
    });
  });

  app.post('/rollouts/:id/abort', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(1).max(300) }).parse(request.body);
    await options.rollouts.get(toCtx(request), id);
    return z.object({ rollout: rolloutSchema }).parse({
      rollout: await options.rollouts.abort(toCtx(request), id, body.reason),
    });
  });

  app.post('/rollouts/:id/rollback', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = z.object({ reason: z.string().trim().min(1).max(300) }).parse(request.body);
    await options.rollouts.get(toCtx(request), id);
    return z.object({ rollout: rolloutSchema }).parse({
      rollout: await options.rollouts.rollback(
        toCtx(request),
        id,
        `manual rollback by ${toCtx(request).actorId}: ${body.reason}`,
      ),
    });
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

  // Shield Gateway monitoring for Signal Sources (counts and PII-masked blocked requests only).
  app.get('/monitoring/traffic', async (request) => {
    const query = z
      .object({
        targetId: z.string().trim().min(1).max(120),
        windowSeconds: z.coerce.number().int().min(10).max(3600).optional(),
      })
      .strict()
      .parse(request.query);
    return { traffic: await options.trafficMonitor.summary(toCtx(request).orgId, query.targetId, query.windowSeconds) };
  });

  app.get('/monitoring/detections', async (request) => {
    const query = z
      .object({
        targetId: z.string().trim().min(1).max(120).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      })
      .strict()
      .parse(request.query);
    return z.object({ detections: z.array(trafficEventSchema) }).parse({
      detections: await options.trafficMonitor.detections(toCtx(request).orgId, query.targetId, query.limit),
    });
  });

  app.get('/monitoring/anomalies', async (request) => {
    const query = z
      .object({
        targetId: z.string().trim().min(1).max(120).optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      })
      .strict()
      .parse(request.query);
    const clusters = options.anomalyClusters
      ? await options.anomalyClusters.listByOrg(toCtx(request).orgId, query)
      : [];
    return responseRedactor.redactObject({ clusters });
  });

  app.post(
    '/monitoring/anomalies/:id/retriage',
    { preHandler: options.requireRoles('org_admin') },
    async (request) => {
      const ctx = toCtx(request);
      const { id } = z.object({ id: z.string().trim().min(1).max(120) }).parse(request.params);
      const retriager =
        options.reTriageAnomalyCluster ?? getSharedAnomalyRetriager(options.anomalyClusters);
      if (!retriager) {
        throw new NotFoundError(`Anomaly cluster '${id}' not found`);
      }
      const result = await retriager(ctx, id);
      await options.audits.append(ctx, {
        action: 'security:anomaly:retriage',
        targetType: 'anomaly_cluster',
        targetId: id,
        outcome: 'success',
        evidence: {
          outcome: result.outcome,
          incidentId: result.incidentId,
        },
      });
      return responseRedactor.redactObject(result);
    },
  );

  app.get('/runtime-status', async (request) => {
    if (options.runtimeStatus) return options.runtimeStatus(toCtx(request).orgId);
    return {
      watchdog: { enabled: false, intervalMs: 900_000, inFlight: false, lastTick: null },
      anomaly: { enabled: false, windowSeconds: 120 },
      auditScheduler: { enabled: false, scheduledHour: 2 },
      gateway: { port: 4330, listening: false, servingTargetsCount: 0 },
      sandbox: { enabled: false },
      notifications: { inApp: true, slackConfigured: false },
      demoEnabled: Boolean(options.canaryScenarios),
    };
  });

  app.post('/watchdog/poll', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const body = z
      .object({
        targetIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
      })
      .strict()
      .parse(request.body ?? {});
    if (!options.triggerWatchdogPoll) {
      return {
        tick: { packagesQueried: 0, advisoriesFetched: 0, incidentsOpened: 0, skippedKnown: 0, truncated: false },
      };
    }
    const tick = await options.triggerWatchdogPoll(
      toCtx(request),
      body.targetIds && body.targetIds.length > 0 ? { targetIds: body.targetIds } : undefined,
    );
    return responseRedactor.redactObject({ tick });
  });
};
