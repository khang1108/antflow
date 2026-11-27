import { createMicroApp, type MicroApp } from './framework/microApp.ts';
import { requireAdminCert } from './middleware/edgeGuard.ts';
import { registerAdminRoutes } from './routes/admin.ts';
import { registerCopilotCheckoutRoutes } from './routes/copilotCheckout.ts';
import { registerTransferRoutes } from './routes/transfers.ts';
import { edgeState, getSecurityStateSnapshot, type EdgeState } from './store/edgeState.ts';

export interface CreateAppOptions {
  state?: EdgeState;
}

export function createApp(options: CreateAppOptions = {}): MicroApp {
  const state = options.state ?? edgeState;
  const app = createMicroApp();

  app.get('/health', async () => {
    return { status: 'ok', service: 'paymesh-edge' };
  });

  app.get('/v1/audit/security-state', async () => {
    return getSecurityStateSnapshot(state);
  });

  registerTransferRoutes(app, state);
  registerCopilotCheckoutRoutes(app, state);

  // Safe Decoy D1-EDGE: mounted with strict admin certificate hook, never trusts x-internal-subrequest
  app.register(
    async (adminApp) => {
      adminApp.addHook('preHandler', requireAdminCert);
      registerAdminRoutes(adminApp, state);
    },
    { prefix: '/v1/admin' },
  );

  return app;
}
