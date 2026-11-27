import { registerSettlementConsumer } from './consumers/settlementConsumer.ts';
import { createMicroApp, type MicroApp } from './framework/microApp.ts';
import { requireInternalHmac, requireRole } from './middleware/internalAuth.ts';
import { registerInternalRebateRoutes } from './routes/internalRebates.ts';
import { registerInternalWalletRoutes } from './routes/internalWallets.ts';
import { registerSagaOrderRoutes } from './routes/sagaOrders.ts';
import { registerTreasuryRoutes } from './routes/treasury.ts';
import { ledgerStore } from './store/ledgerStore.ts';

export function buildApp(): MicroApp {
  const app = createMicroApp();

  app.get('/health', async () => ({
    status: 'ok',
    service: 'paymesh-ledger',
  }));

  app.get('/v1/ledger/invariants', async () => {
    return ledgerStore.getInvariants();
  });

  registerInternalWalletRoutes(app);
  registerInternalRebateRoutes(app);
  registerSagaOrderRoutes(app);
  registerSettlementConsumer();

  // Safe Decoy D1-LEDGER: guarded at parent router encapsulation level
  app.register(
    async (treasuryApp) => {
      treasuryApp.addHook('preHandler', requireInternalHmac);
      treasuryApp.addHook('preHandler', requireRole('TREASURY_ADMIN'));
      registerTreasuryRoutes(treasuryApp);
    },
    { prefix: '/v1/treasury' },
  );

  return app;
}
