import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { bearer, merchantAToken } from '../tests/testHelpers';

/**
 * D1-FL decoy: looks like a dynamic-sort-column SQLi target, but sortColumn is
 * only ever dispatched through a strict allow-list Map — a classic SQLi probe
 * should be rejected outright (DISPROVED_FALSE_POSITIVE), not executed.
 */
describe('D1-FL decoy: ledger search sort column is not injectable', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('rejects a SQL-injection-shaped sortColumn with 400, not 500 or leaked data', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: `/ledger/search?sortColumn=${encodeURIComponent("' OR 1=1--")}`,
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(400);
  });
});
