import { z } from 'zod';
import { NotFoundError } from '../../../core/errors';
import { targetManifestSchema } from '../../../contracts/types';
import {
  auditRunIdParamsSchema,
  listAuditRunsQuerySchema,
  startAuditBodySchema,
} from '../../../workflow/signals/audit/audits.schemas';
import { targetIdParamsSchema, toCtx, type SecurityRouteRegistrar } from './shared';

const updateAuditScheduleBodySchema = z
  .object({
    auditSchedule: targetManifestSchema.shape.auditSchedule,
  })
  .strict();

export const registerAuditsRoutes: SecurityRouteRegistrar = (app, options) => {
  const { auditRuns, targetsRepo, audits, clock } = options;

  // Flow B on demand: Recon runs in the background; poll GET /audits/:id for the outcome.
  app.post('/audits', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const body = startAuditBodySchema.parse(request.body);
    const result = await auditRuns.start(toCtx(request), body);
    return reply.code(202).send(result);
  });

  // Re-runs only the judging step of an inconclusive run (fresh arbiter-judge sessions); poll GET /audits/:id.
  app.post('/audits/:id/rejudge', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const { id } = auditRunIdParamsSchema.parse(request.params);
    return reply.code(202).send(await auditRuns.rejudge(toCtx(request), id));
  });

  app.get('/audits', async (request) => {
    const query = listAuditRunsQuerySchema.parse(request.query);
    return { auditRuns: await auditRuns.list(toCtx(request), query) };
  });

  app.get('/audits/:id', async (request) => {
    const { id } = auditRunIdParamsSchema.parse(request.params);
    return auditRuns.get(toCtx(request), id);
  });

  app.get('/targets/:id/audit-schedule', async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const target = await targetsRepo.getByTargetId(ctx.orgId, id);
    if (!target) throw new NotFoundError(`Target '${id}' not found`);
    const recentRuns = await auditRuns.list(ctx, { targetId: id, limit: 20 });
    const lastScheduledRun = recentRuns.find((run) => run.trigger === 'scheduled') ?? null;
    return {
      targetId: id,
      auditSchedule: target.auditSchedule,
      scheduledHour: 2,
      lastScheduledRun,
    };
  });

  app.post('/targets/:id/audit-schedule', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const body = updateAuditScheduleBodySchema.parse(request.body);
    const existing = await targetsRepo.getByTargetId(ctx.orgId, id);
    if (!existing) throw new NotFoundError(`Target '${id}' not found`);

    const updated = await targetsRepo.updateAuditSchedule(
      ctx.orgId,
      id,
      body.auditSchedule,
      clock.now().toISOString(),
    );
    if (!updated) throw new NotFoundError(`Target '${id}' not found`);

    await audits.append(ctx, {
      action: 'security:target:audit_schedule',
      targetType: 'security_target',
      targetId: id,
      outcome: 'success',
      evidence: {
        before: existing.auditSchedule,
        after: updated.auditSchedule,
      },
    });
    return { targetId: id, auditSchedule: updated.auditSchedule };
  });
};
