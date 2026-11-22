import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../middleware';
import { debitWallet } from '../walletStore';

export function registerWalletRoutes(app: FastifyInstance): void {
  app.post('/wallets/:id/withdraw', { preHandler: [requireAuth] }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { amount } = req.body as { amount: number };
    try {
      const balance = await debitWallet(id, amount);
      return { walletId: id, balance };
    } catch (error) {
      return reply.code(400).send({ error: (error as Error).message });
    }
  });
}
