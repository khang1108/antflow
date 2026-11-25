import {
  auditRunIdParamsSchema,
  listAuditRunsQuerySchema,
  startAuditBodySchema,
} from '../../../audits/audits.schemas';
import { toCtx, type SecurityRouteRegistrar } from './shared';

export const registerAuditsRoutes: SecurityRouteRegistrar = (app, options) => {
  const { auditRuns } = options;

  // Flow B on demand: Recon runs in the background; poll GET /audits/:id for the outcome.
  app.post('/audits', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const body = startAuditBodySchema.parse(request.body);
    const result = await auditRuns.start(toCtx(request), body);
    return reply.code(202).send(result);
  });

  app.get('/audits', async (request) => {
    const query = listAuditRunsQuerySchema.parse(request.query);
    return { auditRuns: await auditRuns.list(toCtx(request), query) };
  });

  app.get('/audits/:id', async (request) => {
    const { id } = auditRunIdParamsSchema.parse(request.params);
    return auditRuns.get(toCtx(request), id);
  });
};
