import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { AppContainer } from '../../container';
import { authRoutes } from './auth.routes';
import { integrationsRoutes } from './integrations.routes';
import { workersRoutes } from './workers.routes';

export interface V1RouterOptions {
  services: AppContainer['services'];
  guards: AppContainer['guards'];
}

export const v1Router: FastifyPluginAsync<V1RouterOptions> = async (
  app: FastifyInstance,
  options,
) => {
  const { services, guards } = options;

  await app.register(authRoutes, {
    prefix: '/auth',
    authService: services.auth,
    authenticate: guards.authenticate,
  });

  await app.register(workersRoutes, {
    prefix: '/workers',
    workerService: services.workers,
    authenticate: guards.authenticate,
  });

  await app.register(integrationsRoutes, {
    prefix: '/integrations',
    githubIntegrationService: services.githubIntegration,
    llmProviderService: services.llmProvider,
    authenticate: guards.authenticate,
    requireRoles: guards.requireRoles,
  });
};
