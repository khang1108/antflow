import { buildApp } from './app';
import { createPrettyLogStream } from './core/logging/prettyLogStream';
import { loadBackendEnv } from './core/config';
import { createGatewayServer } from './gateway/gatewayServer';
import { createSandboxExecutor } from './modules/security-engine/sandbox/dockerSandbox';

const env = loadBackendEnv();

const { app, container } = buildApp({
  dbPath: env.dbPath,
  sessionTtlMs: env.sessionTtlMs,
  oauth: env.oauth,
  github: env.security.github,
  sandbox: createSandboxExecutor(env.security.sandbox),
  logger: true,
  loggerStream: createPrettyLogStream(),
});

// Shield Gateway: separate Fastify instance, loopback only, closed before the container.
const gateway = createGatewayServer({ control: container.gateway });
app.addHook('preClose', async () => {
  await gateway.close();
});

try {
  await gateway.listen({ host: env.gateway.host, port: env.gateway.port });
  app.log.info(`Shield Gateway listening on http://${env.gateway.host}:${env.gateway.port}`);
  await app.listen({ host: env.host, port: env.port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
