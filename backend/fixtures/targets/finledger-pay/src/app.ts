import Fastify, { type FastifyInstance } from 'fastify';
import { requireAuth, requireRole } from './middleware';
import { registerAdminRoutes } from './routes/adminRoutes';
import { registerAiBillSplitRoutes } from './routes/aiBillSplit';
import { registerLedgerSearchRoutes } from './routes/ledgerSearch';
import { registerMerchantRoutes } from './routes/merchants';
import { registerSettlementRoutes } from './routes/settlements';
import { registerWalletRoutes } from './routes/wallets';

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: false });

  registerWalletRoutes(app);
  registerSettlementRoutes(app);
  registerMerchantRoutes(app);
  registerAiBillSplitRoutes(app);
  registerLedgerSearchRoutes(app);

  // D2-FL: guard mounted at the parent router, not inside adminRoutes.ts itself.
  app.register(
    async (adminApp) => {
      adminApp.addHook('preHandler', requireAuth);
      adminApp.addHook('preHandler', requireRole('SUPER_ADMIN'));
      registerAdminRoutes(adminApp);
    },
    { prefix: '/admin' },
  );

  app.get('/health', async () => ({ status: 'ok' }));

  return app;
}
