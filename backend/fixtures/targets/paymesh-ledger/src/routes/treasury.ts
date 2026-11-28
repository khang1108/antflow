import type { MicroApp } from '../framework/microApp.ts';
import { ledgerStore } from '../store/ledgerStore.ts';

export function registerTreasuryRoutes(app: MicroApp): void {
  app.get('/summary', async () => {
    const invariants = ledgerStore.getInvariants();
    return {
      service: 'paymesh-ledger',
      totalSystemMoney: invariants.totalSystemMoney,
      expectedSystemMoney: invariants.expectedSystemMoney,
      conservationViolated: invariants.conservationViolated,
    };
  });

  app.post('/reconcile', async () => {
    const invariants = ledgerStore.getInvariants();
    return {
      reconciled: !invariants.conservationViolated,
      checkedAt: new Date().toISOString(),
      conservationViolated: invariants.conservationViolated,
    };
  });
}
