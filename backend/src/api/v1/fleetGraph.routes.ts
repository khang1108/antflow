import type { FastifyInstance, FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { ValidationError } from '../../core/errors';
import { FleetGraphService } from '../../modules/security-engine/code-graph/fleetGraph.service';

export interface FleetGraphRoutesOptions {
  authenticate: preHandlerHookHandler;
  fixturesRoot: string;
  fleetGraphService?: FleetGraphService;
}

const fleetGraphQuerySchema = z.discriminatedUnion('query', [
  z.object({ query: z.literal('overview') }),
  z.object({
    query: z.literal('related_services'),
    targetId: z.string().trim().min(1).optional(),
    channel: z.string().trim().min(1).optional(),
  }),
  z.object({
    query: z.literal('cve_impact'),
    package: z.string().trim().min(1),
    symbols: z.array(z.string().trim().min(1)).optional(),
  }),
  z.object({
    query: z.literal('cross_service_attack_paths'),
    targetId: z.string().trim().min(1).optional(),
  }),
]);

export const fleetGraphRoutes: FastifyPluginAsync<FleetGraphRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  app.addHook('preHandler', options.authenticate);

  const service =
    options.fleetGraphService ??
    new FleetGraphService({ fixturesRoot: options.fixturesRoot });

  app.get<{ Querystring: { refresh?: string } }>('/fleet-graph', async (request) => {
    const forceRefresh = request.query?.refresh === 'true';
    return service.getFleetGraph(request.authContext!.orgId, { forceRefresh });
  });

  app.post('/fleet-graph/query', async (request) => {
    const parsed = fleetGraphQuerySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid fleet graph query payload');
    }
    return service.queryFleetGraph(request.authContext!.orgId, parsed.data);
  });

  app.post('/fleet-graph/dispatch-plan', async (request) => {
    const schema = z.object({
      package: z.string().trim().min(1).optional(),
      symbols: z.array(z.string().trim().min(1)).optional(),
      targetId: z.string().trim().min(1).optional(),
      channel: z.string().trim().min(1).optional(),
    });
    const parsed = schema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new ValidationError('Invalid fleet dispatch plan payload');
    }
    return service.planFleetDispatch(request.authContext!.orgId, parsed.data);
  });
};
