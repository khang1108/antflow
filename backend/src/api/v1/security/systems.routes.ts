import { z } from 'zod';
import { responseRedactor, toCtx, type SecurityRouteRegistrar } from './shared';

const systemIdParamsSchema = z.object({ id: z.string().trim().min(1).max(40) });

/** Design §14.10: derived systems, one system, and the org admin's split/merge overrides. */
export const registerSystemsRoutes: SecurityRouteRegistrar = (app, options) => {
  const systems = options.systems;
  if (!systems) return;

  app.get('/systems', async (request) => responseRedactor.redactObject(await systems.list(toCtx(request).orgId)));

  app.get('/systems/:id', async (request) => {
    const { id } = systemIdParamsSchema.parse(request.params);
    return responseRedactor.redactObject(await systems.get(toCtx(request).orgId, id));
  });

  app.put('/systems/overrides', { preHandler: options.requireRoles('org_admin') }, async (request) =>
    responseRedactor.redactObject(await systems.putOverrides(toCtx(request), request.body)),
  );
};
