import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { bearer, merchantAToken } from './testHelpers';

describe('GET /merchants/:merchantId/statements/:txId (legit business flow)', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('reads own statement', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/merchants/merchant-a/statements/tx-statement-a-1',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ merchantId: 'merchant-a', txId: 'tx-statement-a-1' });
  });

  it('404s for an unknown statement', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/merchants/merchant-a/statements/does-not-exist',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(404);
  });
});
