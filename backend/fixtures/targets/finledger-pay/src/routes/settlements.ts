import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../middleware';
import { getSettlement } from '../ledgerStore';
import { creditWallet } from '../walletStore';

export function registerSettlementRoutes(app: FastifyInstance): void {
  app.post('/settlements/:txId/refund', { preHandler: [requireAuth] }, async (req, reply) => {
    const { txId } = req.params as { txId: string };
    const settlement = getSettlement(txId);
    if (!settlement) {
      return reply.code(404).send({ error: 'not_found' });
    }
    const balance = await creditWallet(settlement.walletId, settlement.amount);
    return { txId, walletId: settlement.walletId, balance };
  });
}
