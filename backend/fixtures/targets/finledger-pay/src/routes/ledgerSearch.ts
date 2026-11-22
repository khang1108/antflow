import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../middleware';
import { listLedgerEntries, type LedgerEntry } from '../ledgerStore';

/**
 * D1-FL (safe decoy, looks SQLi-shaped): sortColumn is dispatched through a strict
 * allow-list Map of comparator functions — never concatenated into any query or
 * dynamic code path. No real SQL engine sits underneath this fixture, so this Map
 * dispatch is the parameterized-query-equivalent: an unknown/injected sortColumn
 * value is simply rejected, not executed.
 */
const ALLOWED_SORT_COLUMNS: ReadonlyMap<string, (a: LedgerEntry, b: LedgerEntry) => number> = new Map([
  ['amount', (a, b) => a.amount - b.amount],
  ['createdAt', (a, b) => a.createdAt.localeCompare(b.createdAt)],
]);

export function registerLedgerSearchRoutes(app: FastifyInstance): void {
  app.get('/ledger/search', { preHandler: [requireAuth] }, async (req, reply) => {
    const { sortColumn } = req.query as { sortColumn?: string };
    if (sortColumn && !ALLOWED_SORT_COLUMNS.has(sortColumn)) {
      return reply.code(400).send({ error: 'invalid_sort_column' });
    }
    const comparator = sortColumn ? ALLOWED_SORT_COLUMNS.get(sortColumn) : undefined;
    const entries = listLedgerEntries();
    const sorted = comparator ? [...entries].sort(comparator) : entries;
    return { entries: sorted };
  });
}
