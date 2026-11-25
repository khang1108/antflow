import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../../core/errors';
import {
  incidentIdParamsSchema,
  responseRedactor,
  toCtx,
  type SecurityRouteRegistrar,
} from './shared';

const dispatchSchema = z.object({
  title: z.string().trim().min(1).max(200),
  package: z.string().trim().min(1).max(200).optional(),
  symbols: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  targetId: z.string().trim().min(1).max(120).optional(),
  channel: z.string().trim().min(1).max(300).optional(),
});

const negotiateSchema = z.object({
  fromDepartmentId: z.string().trim().min(1).max(140),
  kind: z.enum(['proposal', 'ack', 'counter', 'agreed']),
  body: z.string().trim().min(1).max(2000),
  channelRef: z.string().trim().min(1).max(300).optional(),
});

export const registerFleetCoordinationRoutes: SecurityRouteRegistrar = (app, options) => {
  const service = options.fleetCoordinationService!;

  app.get('/fleet/departments', async (request) => {
    const departments = await service.listDepartments(toCtx(request).orgId);
    return responseRedactor.redactObject({ departments });
  });

  app.get('/fleet/incidents', async (request) => {
    const incidents = service.listIncidents(toCtx(request).orgId);
    return responseRedactor.redactObject({ incidents });
  });

  app.post('/fleet/incidents/dispatch', async (request) => {
    const parsed = dispatchSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new ValidationError('Invalid fleet incident dispatch payload', parsed.error.issues);
    }
    const incident = await service.dispatchIncident(toCtx(request).orgId, parsed.data);
    return responseRedactor.redactObject({ incident });
  });

  app.post('/fleet/incidents/:id/negotiate', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const parsed = negotiateSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new ValidationError('Invalid negotiation message payload', parsed.error.issues);
    }
    const incident = service.postNegotiationMessage(toCtx(request).orgId, id, parsed.data);
    if (!incident) {
      throw new NotFoundError('Fleet incident not found');
    }
    return responseRedactor.redactObject({ incident });
  });
};
