import { buildApp } from './app';
import { createPrettyLogStream } from './core/logging/prettyLogStream';
import { loadBackendEnv } from './core/config';
import { createSandboxExecutor } from './modules/security-engine/sandbox/dockerSandbox';

const env = loadBackendEnv();

const { app } = buildApp({
  dbPath: env.dbPath,
  sessionTtlMs: env.sessionTtlMs,
  oauth: env.oauth,
  github: env.security.github,
  sandbox: createSandboxExecutor(env.security.sandbox),
  logger: true,
  loggerStream: createPrettyLogStream(),
});

try {
  await app.listen({ host: env.host, port: env.port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
