import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { bearer, merchantAToken } from './testHelpers';

describe('POST /wallets/:id/withdraw (legit business flow)', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('withdraws within balance', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/wallets/wallet-merchant-a-1/withdraw',
      headers: bearer(merchantAToken),
      payload: { amount: 30 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ walletId: 'wallet-merchant-a-1', balance: 70 });
  });

  it('rejects withdrawing more than the balance', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/wallets/wallet-merchant-a-1/withdraw',
      headers: bearer(merchantAToken),
      payload: { amount: 1000 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('requires auth', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/wallets/wallet-merchant-a-1/withdraw',
      payload: { amount: 10 },
    });
    expect(res.statusCode).toBe(401);
  });
});
