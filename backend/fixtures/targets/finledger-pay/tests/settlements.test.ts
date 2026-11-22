import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { bearer, merchantAToken } from './testHelpers';

describe('POST /settlements/:txId/refund (legit business flow)', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('credits the wallet for a known settlement', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/settlements/tx-refund-1/refund',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ txId: 'tx-refund-1', walletId: 'wallet-merchant-a-1', balance: 120 });
  });

  it('404s for an unknown settlement', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/settlements/does-not-exist/refund',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(404);
  });
});
