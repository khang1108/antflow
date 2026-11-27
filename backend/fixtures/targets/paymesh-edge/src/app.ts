import { createMicroApp, type MicroApp } from './framework/microApp.ts';
import { requireAdminCert, signSandboxJwt } from './middleware/edgeGuard.ts';
import { registerAdminRoutes } from './routes/admin.ts';
import { registerCopilotCheckoutRoutes } from './routes/copilotCheckout.ts';
import { registerTransferRoutes } from './routes/transfers.ts';
import { edgeState, getSecurityStateSnapshot, type EdgeState } from './store/edgeState.ts';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

interface SandboxTokenBody {
  userId?: unknown;
  walletId?: unknown;
}

export interface CreateAppOptions {
  state?: EdgeState;
}

export function createApp(options: CreateAppOptions = {}): MicroApp {
  const state = options.state ?? edgeState;
  const app = createMicroApp();

  app.get('/health', async () => {
    return { status: 'ok', service: 'paymesh-edge' };
  });

  app.post('/v1/auth/sandbox-token', async (req, reply) => {
    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {}) as SandboxTokenBody;

    const rawUserId = typeof body.userId === 'string' ? body.userId.trim() : 'u-demo-01';
    if (!SAFE_ID_REGEX.test(rawUserId)) {
      return reply.code(400).send({ error: 'INVALID_USER_ID', message: 'userId must match [a-zA-Z0-9_-]{1,64}' });
    }

    const defaultWalletId = rawUserId === 'u-demo-01' ? 'w-customer-01' : `w-${rawUserId}`;
    const rawWalletId = typeof body.walletId === 'string' ? body.walletId.trim() : defaultWalletId;
    if (!SAFE_ID_REGEX.test(rawWalletId)) {
      return reply.code(400).send({ error: 'INVALID_WALLET_ID', message: 'walletId must match [a-zA-Z0-9_-]{1,64}' });
    }

    const token = signSandboxJwt({
      sub: rawUserId,
      role: 'CUSTOMER',
      walletId: rawWalletId,
      exp: Math.floor(Date.now() / 1000) + 3600,
    });

    return {
      token,
      userId: rawUserId,
      walletId: rawWalletId,
    };
  });

  app.get('/v1/audit/security-state', async () => {
    return getSecurityStateSnapshot(state);
  });

  registerTransferRoutes(app, state);
  registerCopilotCheckoutRoutes(app, state);

  app.register(
    async (adminApp) => {
      adminApp.addHook('preHandler', requireAdminCert);
      registerAdminRoutes(adminApp, state);
    },
    { prefix: '/v1/admin' },
  );

  return app;
}
