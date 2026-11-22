import type { FastifyInstance, FastifyPluginAsync } from 'fastify';
import type { AppContainer } from '../container';
import { v1Router } from './v1/router';

export interface ApiRouterOptions {
  container: AppContainer;
}

export const apiRouter: FastifyPluginAsync<ApiRouterOptions> = async (
  app: FastifyInstance,
  options,
) => {
  const { container } = options;

  app.get('/health', async () => {
    return {
      ok: true,
      service: 'antflow-local-api',
      persistenceMode: 'sqlite',
      version: '0.2.0',
    };
  });

  await app.register(v1Router, {
    prefix: '/api/v1',
    services: container.services,
    guards: container.guards,
    container,
  });
};
