import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import { responseRedactor, toCtx, type SecurityRouteRegistrar } from './shared';

const fleetGraphQuerySchema = z.discriminatedUnion('query', [
  z.object({ query: z.literal('overview') }),
  z.object({
    query: z.literal('related_services'),
    targetId: z.string().trim().min(1).max(120).optional(),
    channel: z.string().trim().min(1).max(300).optional(),
  }),
  z.object({
    query: z.literal('cve_impact'),
    package: z.string().trim().min(1).max(200),
    symbols: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  }),
  z.object({
    query: z.literal('cross_service_attack_paths'),
    targetId: z.string().trim().min(1).max(120).optional(),
  }),
]);

const fleetDispatchPlanSchema = z.object({
  package: z.string().trim().min(1).max(200).optional(),
  symbols: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  targetId: z.string().trim().min(1).max(120).optional(),
  channel: z.string().trim().min(1).max(300).optional(),
});

export const registerFleetGraphRoutes: SecurityRouteRegistrar = (app, options) => {
  const service = options.fleetGraphService!;

  app.get<{ Querystring: { refresh?: string } }>('/fleet-graph', async (request) => {
    const forceRefresh = request.query?.refresh === 'true';
    const result = await service.getFleetGraph(toCtx(request).orgId, { forceRefresh });
    return responseRedactor.redactObject(result);
  });

  app.post('/fleet-graph/query', async (request) => {
    const parsed = fleetGraphQuerySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid fleet graph query payload', parsed.error.issues);
    }
    const result = await service.queryFleetGraph(toCtx(request).orgId, parsed.data);
    return responseRedactor.redactObject(result);
  });

  app.post('/fleet-graph/dispatch-plan', async (request) => {
    const parsed = fleetDispatchPlanSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new ValidationError('Invalid fleet dispatch plan payload', parsed.error.issues);
    }
    const result = await service.planFleetDispatch(toCtx(request).orgId, parsed.data);
    return responseRedactor.redactObject(result);
  });
};
