import { buildApp } from './app';
import type { AppContainer } from './container';
import { createPrettyLogStream } from './core/prettyLogStream';
import { loadBackendEnv } from './core/config';
import { createGatewayServer } from './shield/gateway/gatewayServer';
import { createLocalDockerDeployment } from './shield/deployment/localDockerDeployment';
import { createSandboxExecutor } from './engine/sandbox/dockerSandbox';
import { TargetSandboxImageBuilder } from './engine/sandbox/targetImageBuilder';

const env = loadBackendEnv();
const targetImageBuilder = new TargetSandboxImageBuilder({ baseImage: env.security.sandbox.image });
let containerRef: AppContainer | undefined;
const deployment = createLocalDockerDeployment({
  defaultImage: env.security.sandbox.image,
  targetImageBuilder,
  targetsRepo: {
    getByTargetId: (orgId, targetId) =>
      containerRef ? containerRef.repositories.securityTargets.getByTargetId(orgId, targetId) : Promise.resolve(null),
    getEncryptedEnv: (orgId, targetId) =>
      containerRef ? containerRef.repositories.securityTargets.getEncryptedEnv(orgId, targetId) : Promise.resolve(null),
  },
  vaultCrypto: {
    encrypt: (plaintext) => {
      if (!containerRef) throw new Error('Container not initialized');
      return containerRef.security.vaultCrypto.encrypt(plaintext);
    },
    decrypt: (ciphertext) => {
      if (!containerRef) throw new Error('Container not initialized');
      return containerRef.security.vaultCrypto.decrypt(ciphertext);
    },
  },
});
// Containers left by a previous process would hold ports and serve stale code.
await deployment.cleanupOrphans();
// Design §14.4: system networks and exploration containers never outlive their process.
const sandbox = createSandboxExecutor(env.security.sandbox);
await sandbox.sweepOrphans?.();

const { app, container } = buildApp({
  dbPath: env.dbPath,
  targetsRoot: env.targetsRoot,
  sessionTtlMs: env.sessionTtlMs,
  oauth: env.oauth,
  github: env.security.github,
  sandbox,
  campaign: env.security.campaign,
  sandboxMaxConcurrent: env.security.sandbox.maxConcurrent,
  targetImageBuilder,
  deployment,
  gatewayPort: env.gateway.port,
  anomalyEnabled: env.anomalyEnabled,
  watchdog: env.watchdog,
  slackWebhookUrl: env.slackWebhookUrl,
  logger: true,
  loggerStream: createPrettyLogStream(),
});
containerRef = container;
// Plan §3.5: campaign runners live in this process, so an agent run left open by a previous process
// can never report its end. Close those rows before any new campaign starts.
const interruptedRuns = await container.repositories.campaignAgentRuns.closeAllOpen(container.security.clock.now().toISOString());
if (interruptedRuns > 0) app.log.warn(`Closed ${interruptedRuns} agent run(s) left open by a previous process as interrupted`);

// Shield Gateway: separate Fastify instance, loopback only, closed before the container.
const gateway = createGatewayServer({ control: container.gateway });
app.addHook('preClose', async () => {
  container.setGatewayListening(false);
  await gateway.close();
});

try {
  await gateway.listen({ host: env.gateway.host, port: env.gateway.port });
  container.setGatewayListening(true);
  app.log.info(`Shield Gateway listening on http://${env.gateway.host}:${env.gateway.port}`);
  await app.listen({ host: env.host, port: env.port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}

// Ctrl+C / tsx watch restarts: close the app so deployment containers stop cleanly.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().finally(() => process.exit(0));
  });
}
