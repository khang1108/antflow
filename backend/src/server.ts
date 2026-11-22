import { buildApp } from './app';
import { loadBackendEnv } from './core/config';

const env = loadBackendEnv();

const { app } = buildApp({
  dbPath: env.dbPath,
  sessionTtlMs: env.sessionTtlMs,
  oauth: env.oauth,
  github: env.security.github,
  logger: true,
});

try {
  await app.listen({ host: env.host, port: env.port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
