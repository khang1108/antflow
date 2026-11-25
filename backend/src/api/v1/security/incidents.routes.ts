import { z } from 'zod';
import { ConflictError } from '../../../core/errors';
import { PUBLISHABLE_INCIDENT_STATUSES, publishVerifiedFindings } from '../../../incidents/pipeline/incidentPipeline';
import { buildIncidentDetailView } from '../../../incidents/incidentDetailView';
import { listIncidentsFilterSchema } from '../../../incidents/incidents.schemas';
import { incidentMetricsSchema } from '../../../engine/contracts/incident';
import { incidentIdParamsSchema, responseRedactor, toCtx, type SecurityRouteRegistrar } from './shared';

const eventsQuerySchema = z.object({ cursor: z.coerce.number().int().min(0).default(0) });
const closeBodySchema = z.object({ reason: z.string().trim().min(1).max(1000) });

const SSE_POLL_INTERVAL_MS = 1000;
const RERUNNABLE_STATUSES = new Set(['received', 'escalated']);

export const registerIncidentsRoutes: SecurityRouteRegistrar = (app, options) => {
  const { incidents, incidentsRepo, pipeline } = options;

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

  // Demo metrics M1/M2/M3/M6 measured from stored events (spec §9.3).
  app.get('/incidents/:id/metrics', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    return z.object({ metrics: incidentMetricsSchema }).parse({
      metrics: await options.metrics.compute(toCtx(request), id),
    });
  });

  // Trust Gate G1-G7 reports for the incident's findings, newest first (spec §3.6). Org-scoped.
  app.get('/incidents/:id/trust-report', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const reports = await incidents.listTrustReports(toCtx(request), id);
    const latestByFinding = new Map<string, (typeof reports)[number]>();
    for (const report of reports) {
      if (!latestByFinding.has(report.findingId)) latestByFinding.set(report.findingId, report);
    }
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
