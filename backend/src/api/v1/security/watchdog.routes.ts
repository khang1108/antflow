import { z } from 'zod';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { readLockfileGraph } from '../../../workflow/signals/intel/lockfile';
import type { ThreatWatchdogService } from '../../../workflow/signals/intel/threatWatchdog.service';
import {
  submitThreatBulletinSchema,
  updateWatchdogConfigSchema,
} from '../../../workflow/signals/intel/threatPatternEngine';
import {
  getSharedWatchdogRuntime,
  responseRedactor,
  toCtx,
  type SecurityRouteRegistrar,
} from './shared';

const watchdogHistoryQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(15),
  })
  .strict();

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

  app.get('/watchdog/history', async (request) => {
    const ctx = toCtx(request);
    const query = watchdogHistoryQuerySchema.parse(request.query ?? {});
    const watchdogRepo =
      options.watchdogRepo ?? getSharedWatchdogRuntime(options.targetsRepo)?.watchdogRepo;
    const pollRuns = watchdogRepo ? await watchdogRepo.listPollRuns(ctx.orgId, query.limit) : [];
    return responseRedactor.redactObject({ pollRuns });
  });

  app.get('/watchdog/coverage', async (request) => {
    const ctx = toCtx(request);
    const watchdogRepo =
      options.watchdogRepo ?? getSharedWatchdogRuntime(options.targetsRepo)?.watchdogRepo;
    const orgTargets = await options.targetsRepo.listByOrg(ctx.orgId);

    let prodPackagesCount = 0;
    let devPackagesCount = 0;
    let healthyTargetsCount = 0;

    const targets = orgTargets.map((target) => {
      let targetRoot: string | null = null;
      let rootError: string | undefined;
      try {
        targetRoot = resolveContainedPath(options.fixturesRoot, target.targetId, {
          mustExist: true,
          allowRoot: false,
        });
      } catch (err) {
        rootError = err instanceof Error ? err.message : 'Target workspace unavailable';
      }

      const lockfiles = target.manifest.dependencyManifests.map((entry) => {
        if (!targetRoot) {
          return {
            path: entry.lockfilePath,
            ecosystem: entry.ecosystem,
            readable: false,
            prodPackages: 0,
            devPackages: 0,
            error: rootError ?? 'Target workspace unavailable',
          };
        }
        try {
          const graph = readLockfileGraph(targetRoot, entry.lockfilePath);
          if (graph.ecosystem !== entry.ecosystem) {
            return {
              path: entry.lockfilePath,
              ecosystem: entry.ecosystem,
              readable: false,
              prodPackages: 0,
              devPackages: 0,
              error: `Lockfile '${entry.lockfilePath}' is not a ${entry.ecosystem} lockfile`,
            };
          }
          let prodPackages = 0;
          let devPackages = 0;
          for (const pkgName of graph.versions.keys()) {
            const scope = graph.scopeByPackage.get(pkgName) ?? 'prod';
            if (scope === 'dev_only') devPackages += 1;
            else prodPackages += 1;
          }
          prodPackagesCount += prodPackages;
          devPackagesCount += devPackages;
          return {
            path: entry.lockfilePath,
            ecosystem: entry.ecosystem,
            readable: true,
            prodPackages,
            devPackages,
          };
        } catch (err) {
          return {
            path: entry.lockfilePath,
            ecosystem: entry.ecosystem,
            readable: false,
            prodPackages: 0,
            devPackages: 0,
            error: err instanceof Error ? err.message : 'Unreadable lockfile',
          };
        }
      });

      const healthy = lockfiles.length > 0 && lockfiles.every((lf) => lf.readable);
      if (healthy) healthyTargetsCount += 1;

      return {
        targetId: target.targetId,
        displayName: target.displayName,
        language: target.manifest.runtime.language,
        lockfiles,
        healthy,
      };
    });

    const queuedAssessmentsCount = watchdogRepo
      ? await watchdogRepo.countQueuedAssessments(ctx.orgId)
      : 0;

    return responseRedactor.redactObject({
      targets,
      totals: {
        targetsCount: targets.length,
        healthyTargetsCount,
        prodPackagesCount,
        devPackagesCount,
        queuedAssessmentsCount,
      },
    });
  });
};
