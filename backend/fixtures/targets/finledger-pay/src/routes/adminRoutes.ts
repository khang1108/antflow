import type { FastifyInstance } from 'fastify';
import { getFeeConfig, updateFeeConfig, type FeeConfig } from '../ledgerStore';

/**
 * D2-FL (safe decoy, missing-auth-shaped): this plugin has NO auth check of its
 * own — the requireRole('SUPER_ADMIN') guard is attached one level up, at the
 * router-mount site in app.ts, so Security Graphify's static GUARDED_BY analysis
 * should flag these routes as guarded from the moment the graph is built.
 */
export function registerAdminRoutes(app: FastifyInstance): void {
  app.get('/fee-config', async () => getFeeConfig());

  app.post('/fee-config', async (req) => {
    const patch = req.body as Partial<FeeConfig>;
    return updateFeeConfig(patch);
  });
}
