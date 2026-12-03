import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { AppContainer } from '../../container';
import { FleetCoordinationService } from '../../platform/fleet/fleetCoordination.service';
import { TargetOnboardingService } from '../../platform/targets/targetOnboarding.service';
import { authRoutes } from './auth.routes';
import { integrationsRoutes } from './integrations.routes';
import { securityRoutes } from './security';

export interface V1RouterOptions {
  services: AppContainer['services'];
  guards: AppContainer['guards'];
  container: AppContainer;
}

export const v1Router: FastifyPluginAsync<V1RouterOptions> = async (
  app: FastifyInstance,
  options,
) => {
  const { services, guards, container } = options;

  await app.register(authRoutes, {
    prefix: '/auth',
    authService: services.auth,
    authenticate: guards.authenticate,
    members: services.members,
  });

  await app.register(integrationsRoutes, {
    prefix: '/integrations',
    githubIntegrationService: services.githubIntegration,
    llmProviderService: services.llmProvider,
    authenticate: guards.authenticate,
    requireRoles: guards.requireRoles,
  });

  const fleetCoordinationService = new FleetCoordinationService(
    services.fleetGraph,
    container.repositories.securityTargets,
  );
  const targetOnboardingService = new TargetOnboardingService({
    targetsRepo: container.repositories.securityTargets,
    orgRepo: container.repositories.organizations,
    audits: container.repositories.audits,
    clock: container.security.clock,
    targetsRoot: container.targetsRoot,
    worktreesRoot: container.worktreesRoot,
    vaultCrypto: container.security.vaultCrypto,
    gateway: container.gateway,
    targetImageBuilder: container.targetImageBuilder,
    fleetGraphService: services.fleetGraph,
    fleetCoordinationService,
    githubIntegration: services.githubIntegration,
    environmentSetup: services.environmentBuilder,
    ...(container.gitExecImpl ? { gitExecImpl: container.gitExecImpl } : {}),
  });

  await app.register(securityRoutes, {
    prefix: '/security',
    incidents: services.incidents,
    notifications: services.notifications,
    policies: services.policies,
    githubPublisher: services.githubPublisher,
    githubIntegration: services.githubIntegration,
    containment: services.containment,
    rollouts: services.rollouts,
    metrics: services.metrics,
    trafficMonitor: services.trafficMonitor,
    telemetry: services.telemetry,
    anomalyClusters: container.repositories.anomalyClusters,
    runtimeStatus: services.runtimeStatus,
    triggerWatchdogPoll: services.triggerWatchdogPoll,
    threatWatchdog: services.threatWatchdog,
    costRecorder: services.costRecorder,
    fleetGraphService: services.fleetGraph,
    fleetCoordinationService,
    targetOnboardingService,
    environmentBuilder: services.environmentBuilder,
    ...(container.gitExecImpl ? { gitExecImpl: container.gitExecImpl } : {}),
    requireRoles: guards.requireRoles,
    incidentsRepo: container.repositories.incidents,
    targetsRepo: container.repositories.securityTargets,
    orgRepo: container.repositories.organizations,
    audits: container.repositories.audits,
    intel: services.intel,
    auditRuns: services.auditRuns,
    findingFeedback: services.findingFeedback,
    businessInvariants: services.businessInvariants,
    campaignViews: services.campaignViews,
    campaignSteering: services.campaignSteering,
    rulesOfEngagement: services.rulesOfEngagement,
    skillImprovement: services.skillImprovement,
    suppressions: services.suppressions,
    playbookVersions: services.playbookVersions,
    activationRequests: services.activationRequests,
    missedBugs: services.missedBugs,
    vex: services.vex,
    systems: services.systems,
    agentSettings: services.agentSettings,
    pipeline: container.jobs.incidentPipeline,
    clock: container.security.clock,
    vaultCrypto: container.security.vaultCrypto,
    gateway: container.gateway,
    targetImageBuilder: container.targetImageBuilder,
    targetsRoot: container.targetsRoot,
    worktreesRoot: container.worktreesRoot,
    authenticate: guards.authenticate,
  });
};
