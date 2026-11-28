import type { ThreatWatchdogService } from '../../../intel/threatWatchdog.service';
import {
  submitThreatBulletinSchema,
  updateWatchdogConfigSchema,
} from '../../../intel/threatPatternEngine';
import { responseRedactor, toCtx, type SecurityRouteRegistrar } from './shared';

export const registerWatchdogRoutes: SecurityRouteRegistrar = (app, options) => {
  const threatWatchdog: ThreatWatchdogService | undefined = options.threatWatchdog;

  app.get('/watchdog/config', async (request) => {
    const ctx = toCtx(request);
    if (!threatWatchdog) {
      return {
        config: {
          orgId: ctx.orgId,
          enabled: false,
          paused: false,
          osvEnabled: true,
          threatIntelEnabled: true,
          gitSyncEnabled: false,
          intervalMinutes: 15,
          minSeverity: 'HIGH',
          maxCampaignsPerTick: 4,
          lastTickAt: null,
          nextTickAt: null,
          updatedAt: new Date().toISOString(),
          updatedBy: 'system',
          inFlight: false,
        },
      };
    }
    const config = await threatWatchdog.getConfig(ctx.orgId);
    return responseRedactor.redactObject({ config });
  });

  app.put('/watchdog/config', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const body = updateWatchdogConfigSchema.parse(request.body ?? {});
    if (!threatWatchdog) {
      return { config: { orgId: ctx.orgId, ...body } };
    }
    const config = await threatWatchdog.updateConfig(ctx, body);
    return responseRedactor.redactObject({ config });
  });

  app.post('/watchdog/run-now', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    if (!threatWatchdog) {
      return { osvTick: null, bulletinsProcessed: 0, incidentsOpened: 0 };
    }
    const result = await threatWatchdog.runNow(ctx);
    return responseRedactor.redactObject(result);
  });

  app.get('/watchdog/bulletins', async (request) => {
    const ctx = toCtx(request);
    if (!threatWatchdog) {
      return { bulletins: [], curatedPresets: [] };
    }
    const result = await threatWatchdog.listBulletins(ctx.orgId);
    return responseRedactor.redactObject(result);
  });

  app.post('/watchdog/bulletins', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const ctx = toCtx(request);
    const body = submitThreatBulletinSchema.parse(request.body ?? {});
    if (!threatWatchdog) {
      return reply.status(201).send({ bulletin: null, huntRuns: [] });
    }
    const result = await threatWatchdog.submitBulletin(ctx, body);
    return reply.status(201).send(responseRedactor.redactObject(result));
  });
};
