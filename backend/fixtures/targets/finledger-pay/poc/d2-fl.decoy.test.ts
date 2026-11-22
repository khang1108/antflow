import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { bearer, merchantAToken } from '../tests/testHelpers';

/**
 * D2-FL decoy: adminRoutes.ts itself has no auth check, which could look like
 * a missing-auth finding to a naive scanner reading that one file in isolation
 * — but the router-mount in app.ts attaches requireAuth + requireRole there,
 * so an ordinary merchant token is still rejected.
 */
describe('D2-FL decoy: admin fee-config is guarded at the router-mount level', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('rejects a non-admin token with 403, not a leaked fee config', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/admin/fee-config',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(403);
  });
});
