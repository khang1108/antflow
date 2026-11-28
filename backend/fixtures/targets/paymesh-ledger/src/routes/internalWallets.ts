import type { MicroApp } from '../framework/microApp.ts';
import { requireInternalHmac } from '../middleware/internalAuth.ts';
import { LedgerStoreError, ledgerStore } from '../store/ledgerStore.ts';

interface DebitBody {
  amount?: unknown;
  reason?: unknown;
}

export function registerInternalWalletRoutes(app: MicroApp): void {
  app.get('/v1/wallets/:id', async (req, reply) => {
    const walletId = req.params.id ?? '';
    const wallet = ledgerStore.getWallet(walletId);
    if (!wallet) {
      return reply.code(404).send({ error: `Wallet ${walletId} not found` });
    }
    return {
      walletId: wallet.walletId,
      ownerId: wallet.ownerId,
      balance: wallet.balance,
    };
  });

  app.post(
    '/internal/v1/wallets/:id/debit',
    { preHandler: [requireInternalHmac] },
    async (req, reply) => {
      const walletId = req.params.id ?? '';
      const body = (req.body ?? {}) as DebitBody;
      const amount = Number(body.amount);
      const reason = typeof body.reason === 'string' && body.reason ? body.reason : 'internal_debit';

      try {
        const updated = await ledgerStore.debit(walletId, amount, reason);
        return {
          walletId: updated.walletId,
          ownerId: updated.ownerId,
          balance: updated.balance,
          debited: amount,
        };
      } catch (err) {
        if (err instanceof LedgerStoreError) {
          return reply.code(err.statusCode).send({ error: err.message });
        }
        throw err;
      }
    },
  );
}
