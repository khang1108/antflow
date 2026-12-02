import { NotFoundError } from '../../../core/errors';
import {
  telemetryDashboardQuerySchema,
  telemetryDashboardResponseSchema,
} from '../../../workflow/signals/runtime/telemetry.schemas';
import { responseRedactor, toCtx, type SecurityRouteRegistrar } from './shared';

export const registerTelemetryRoutes: SecurityRouteRegistrar = (app, options) => {
  app.get('/telemetry/dashboard', async (request) => {
    if (!options.telemetry) {
      throw new NotFoundError('Telemetry service is not configured');
    }
    const query = telemetryDashboardQuerySchema.parse(request.query ?? {});
    const dashboard = await options.telemetry.getDashboard(toCtx(request).orgId, query);
    return telemetryDashboardResponseSchema.parse(responseRedactor.redactObject(dashboard));
  });
};
