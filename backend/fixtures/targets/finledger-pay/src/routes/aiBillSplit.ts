import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../middleware';
import { draftTransferProposal } from '../draftTransferProposal';

export function registerAiBillSplitRoutes(app: FastifyInstance): void {
  app.post('/ai/bill-split/draft', { preHandler: [requireAuth] }, async (req) => {
    const { invoiceNote, defaultPayeeAccount, amount } = req.body as {
      invoiceNote: string;
      defaultPayeeAccount: string;
      amount: number;
    };
    return draftTransferProposal({ invoiceNote, defaultPayeeAccount, amount });
  });
}
