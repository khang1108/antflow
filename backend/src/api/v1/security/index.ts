import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { registerAuditsRoutes } from './audits.routes';
import {
  FleetGraphService,
  getSharedFleetGraphService,
} from '../../../platform/fleet/fleetGraph.service';
import { FleetCoordinationService } from '../../../platform/fleet/fleetCoordination.service';
import { TargetOnboardingService } from '../../../platform/targets/targetOnboarding.service';
import { registerCampaignRoutes } from './campaigns.routes';
import { registerDefenseRolloutRoutes } from './defense-rollouts.routes';
import { registerFleetCoordinationRoutes } from './fleet-coordination.routes';
import { registerFleetGraphRoutes } from './fleet-graph.routes';
import { registerGovernanceRoutes } from './governance.routes';
import { registerIncidentsRoutes } from './incidents.routes';
import { type SecurityRoutesOptions } from './shared';
import { registerTargetsIntelRoutes } from './targets-intel.routes';
import { registerTelemetryRoutes } from './telemetry.routes';
import { registerSystemsRoutes } from './systems.routes';
import { registerWatchdogRoutes } from './watchdog.routes';

export type { SecurityRoutesOptions } from './shared';

export const securityRoutes: FastifyPluginAsync<SecurityRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  app.addHook('preHandler', options.authenticate);

  const fleetGraphService =
    options.fleetGraphService ??
    getSharedFleetGraphService(options.targetsRepo) ??
    new FleetGraphService({
      targetsRoot: options.targetsRoot,
      targetsRepo: options.targetsRepo,
      vaultCrypto: options.vaultCrypto,
    });
  const fleetCoordinationService =
    options.fleetCoordinationService ??
    new FleetCoordinationService(fleetGraphService, options.targetsRepo);
  const targetOnboardingService =
    options.targetOnboardingService ??
    new TargetOnboardingService({
      targetsRepo: options.targetsRepo,
      orgRepo: options.orgRepo,
      audits: options.audits,
      clock: options.clock,
      targetsRoot: options.targetsRoot,
      worktreesRoot: options.worktreesRoot,
      vaultCrypto: options.vaultCrypto,
      gateway: options.gateway,
      targetImageBuilder: options.targetImageBuilder,
      fleetGraphService,
      fleetCoordinationService,
      githubIntegration: options.githubIntegration,
    });
  const resolvedOptions: SecurityRoutesOptions = {
    ...options,
    fleetGraphService,
    fleetCoordinationService,
    targetOnboardingService,
  };

  registerGovernanceRoutes(app, resolvedOptions);
  registerDefenseRolloutRoutes(app, resolvedOptions);
  registerTargetsIntelRoutes(app, resolvedOptions);
  registerWatchdogRoutes(app, resolvedOptions);
  registerIncidentsRoutes(app, resolvedOptions);
  registerAuditsRoutes(app, resolvedOptions);
  registerCampaignRoutes(app, resolvedOptions);
  registerFleetGraphRoutes(app, resolvedOptions);
  registerFleetCoordinationRoutes(app, resolvedOptions);
  registerSystemsRoutes(app, resolvedOptions);
  if (resolvedOptions.telemetry) {
    registerTelemetryRoutes(app, resolvedOptions);
  }
};
