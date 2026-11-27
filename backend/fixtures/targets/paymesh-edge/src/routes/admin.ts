import type { MicroApp } from '../framework/microApp.ts';
import { edgeState, getSecurityStateSnapshot, type EdgeState } from '../store/edgeState.ts';

interface FreezeWalletBody {
  walletId?: unknown;
}

export function registerAdminRoutes(adminApp: MicroApp, state: EdgeState = edgeState): void {
  adminApp.get('/status', async (req) => {
    return {
      ok: true,
      service: 'paymesh-edge',
      actor: req.auth?.userId ?? 'unknown',
      frozenWallets: Array.from(state.frozenWallets),
      securityState: getSecurityStateSnapshot(state),
    };
  });

  adminApp.post('/freeze-wallet', async (req, reply) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as FreezeWalletBody;
    const walletId = typeof body.walletId === 'string' ? body.walletId.trim() : '';
    if (!walletId) {
      return reply.code(400).send({ error: 'INVALID_WALLET_ID' });
    }
    state.frozenWallets.add(walletId);
    return {
      ok: true,
      walletId,
      frozen: true,
      actor: req.auth?.userId ?? 'unknown',
    };
  });
}
