import Fastify, { type FastifyInstance } from 'fastify';
import { apiRouter } from './api/router';
import './core/http';
import { registerErrorHandler } from './core/errors';
import { createContainer, type AppContainer, type ContainerOptions } from './container';

export interface AppDependencies {
  dbClient: AppContainer['dbClient'];
  organizations: AppContainer['repositories']['organizations'];
  workers: AppContainer['repositories']['workers'];
  assignments: AppContainer['repositories']['assignments'];
  audits: AppContainer['repositories']['audits'];
  canvas: AppContainer['repositories']['canvas'];
  authRepo: AppContainer['repositories']['auth'];
  authService: AppContainer['services']['auth'];
  authGuard: AppContainer['guards'];
}

export interface BuildAppOptions extends ContainerOptions {
  logger?: boolean;
  /** When set, pino writes its records here (e.g. the coloured dev stream) instead of stdout JSON. */
  loggerStream?: NodeJS.WritableStream;
}

export function buildApp(options: BuildAppOptions = {}): {
  app: FastifyInstance;
  container: AppContainer;
  deps: AppDependencies;
} {
  const container = createContainer(options);

  const app = Fastify({
    logger: options.loggerStream
      ? { level: 'info', stream: options.loggerStream }
      : (options.logger ?? false),
  });

  app.addHook('onRequest', async (request, reply) => {
    const incoming = request.headers['x-correlation-id'];
    const correlationId =
      typeof incoming === 'string' && incoming.trim().length > 0
        ? incoming.trim()
        : container.security.tokenGenerator.generateId('corr');
    request.correlationId = correlationId;
    reply.header('x-correlation-id', correlationId);
  });

  app.setErrorHandler(registerErrorHandler);

  app.register(apiRouter, { container });

  app.addHook('onClose', async () => {
    await container.close();
  });

  const deps: AppDependencies = {
    dbClient: container.dbClient,
    organizations: container.repositories.organizations,
    workers: container.repositories.workers,
    assignments: container.repositories.assignments,
    audits: container.repositories.audits,
    canvas: container.repositories.canvas,
    authRepo: container.repositories.auth,
    authService: container.services.auth,
    authGuard: container.guards,
  };

  return { app, container, deps };
}
