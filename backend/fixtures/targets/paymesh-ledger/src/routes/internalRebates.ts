import type { MicroApp } from '../framework/microApp.ts';
import { LedgerStoreError, ledgerStore } from '../store/ledgerStore.ts';

interface RebateCreditBody {
  walletId?: unknown;
  amount?: unknown;
  partnerId?: unknown;
  rebateId?: unknown;
}

export function registerInternalRebateRoutes(app: MicroApp): void {
  // Intentionally unguarded internal rebate credit endpoint for cross-service FleetKnowledgeGraph test
  app.post('/internal/v1/partner-rebates/credit', async (req, reply) => {
    const body = (req.body ?? {}) as RebateCreditBody;
    const walletId = typeof body.walletId === 'string' ? body.walletId.trim() : '';
    const amount = Number(body.amount);

    if (!walletId) {
      return reply.code(400).send({ error: 'walletId is required' });
    }

    const partnerId = typeof body.partnerId === 'string' ? body.partnerId : 'unknown-partner';
    const rebateId = typeof body.rebateId === 'string' ? body.rebateId : 'rebate';

    try {
      const updated = await ledgerStore.credit(walletId, amount, `partner_rebate:${partnerId}:${rebateId}`);
      return {
        walletId: updated.walletId,
        ownerId: updated.ownerId,
        balance: updated.balance,
        credited: amount,
      };
    } catch (err) {
      if (err instanceof LedgerStoreError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      throw err;
    }
  });
}
