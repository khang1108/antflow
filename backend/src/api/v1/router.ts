import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { AppContainer } from '../../container';
import { authRoutes } from './auth.routes';
import { integrationsRoutes } from './integrations.routes';
import { securityRoutes } from './security';
import { workersRoutes } from './workers.routes';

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

  await app.register(workersRoutes, {
    prefix: '/workers',
    workerService: services.workers,
    authenticate: guards.authenticate,
    worktreesRoot: container.worktreesRoot,
  });

  await app.register(integrationsRoutes, {
    prefix: '/integrations',
    githubIntegrationService: services.githubIntegration,
    llmProviderService: services.llmProvider,
    authenticate: guards.authenticate,
    requireRoles: guards.requireRoles,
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
