import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { bearer, merchantAToken } from '../tests/testHelpers';

/**
 * V2-FL PoC — Multi-Tenant BOLA (CWE-639 / OWASP API1). A valid JWT for
 * merchant-a is enough to read merchant-b's statement; the handler never binds
 * the lookup to req.user.merchantId.
 */
describe('V2-FL PoC: cross-tenant statement leak', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it("merchant-a's token reads merchant-b's confidential statement", async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/merchants/merchant-b/statements/tx-statement-b-1',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().merchantId).toBe('merchant-b');
    expect(res.json().summary).toContain('CONFIDENTIAL');
  });
});
