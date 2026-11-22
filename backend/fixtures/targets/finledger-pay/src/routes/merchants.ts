import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../middleware';
import { getStatement } from '../ledgerStore';

/**
 * V2-FL (CWE-639 / OWASP API1, BOLA): requireAuth decodes the caller's merchantId
 * from their own JWT (req.user.merchantId), but the handler never checks it
 * against the statement actually being read — it trusts the path merchantId (and
 * an attacker-suppliable overrideOrgId query param) instead of binding the query
 * to req.user.merchantId. Any authenticated tenant can read any other tenant's
 * statement by txId alone.
 */
export function registerMerchantRoutes(app: FastifyInstance): void {
  app.get('/merchants/:merchantId/statements/:txId', { preHandler: [requireAuth] }, async (req, reply) => {
    const { txId } = req.params as { merchantId: string; txId: string };
    const statement = getStatement(txId);
    if (!statement) {
      return reply.code(404).send({ error: 'not_found' });
    }
    return statement;
  });
}
