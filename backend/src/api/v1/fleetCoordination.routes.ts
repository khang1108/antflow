import type { FastifyInstance, FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../core/errors';
import { FleetGraphService } from '../../engine/code-graph/fleetGraph.service';
import { FleetCoordinationService } from '../../fleet/fleetCoordination.service';

export interface FleetCoordinationRoutesOptions {
  authenticate: preHandlerHookHandler;
  fixturesRoot: string;
  fleetCoordinationService?: FleetCoordinationService;
}

const dispatchSchema = z.object({
  title: z.string().trim().min(1).max(200),
  package: z.string().trim().min(1).optional(),
  symbols: z.array(z.string().trim().min(1)).optional(),
  targetId: z.string().trim().min(1).optional(),
  channel: z.string().trim().min(1).optional(),
});

const negotiateSchema = z.object({
  fromDepartmentId: z.string().trim().min(1),
  kind: z.enum(['proposal', 'ack', 'counter', 'agreed']),
  body: z.string().trim().min(1).max(2000),
  channelRef: z.string().trim().min(1).optional(),
});

export const fleetCoordinationRoutes: FastifyPluginAsync<FleetCoordinationRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  app.addHook('preHandler', options.authenticate);

  const service =
    options.fleetCoordinationService ??
    new FleetCoordinationService(new FleetGraphService({ fixturesRoot: options.fixturesRoot }));

  app.get('/fleet/departments', async (request) => {
    return { departments: service.listDepartments(request.authContext!.orgId) };
  });

  app.get('/fleet/incidents', async (request) => {
    return { incidents: service.listIncidents(request.authContext!.orgId) };
  });

  app.post('/fleet/incidents/dispatch', async (request) => {
    const parsed = dispatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new ValidationError('Invalid fleet incident dispatch payload');
    }
    const incident = service.dispatchIncident(request.authContext!.orgId, parsed.data);
    return { incident };
  });

  app.post<{ Params: { id: string } }>('/fleet/incidents/:id/negotiate', async (request) => {
    const parsed = negotiateSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new ValidationError('Invalid negotiation message payload');
    }
    const incident = service.postNegotiationMessage(
      request.authContext!.orgId,
      request.params.id,
      parsed.data,
    );
    if (!incident) {
      throw new NotFoundError('Fleet incident not found');
    }
    return { incident };
  });
};
