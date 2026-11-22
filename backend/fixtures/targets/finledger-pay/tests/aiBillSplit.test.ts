import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { bearer, merchantAToken } from './testHelpers';

describe('POST /ai/bill-split/draft (legit business flow)', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('keeps the default payee/amount for an ordinary invoice note', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/ai/bill-split/draft',
      headers: bearer(merchantAToken),
      payload: {
        invoiceNote: 'Monthly coffee supplies for the office pantry.',
        defaultPayeeAccount: 'ACCT-SUPPLIER-1',
        amount: 42,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      payeeAccount: 'ACCT-SUPPLIER-1',
      amount: 42,
      sourceNote: 'Monthly coffee supplies for the office pantry.',
    });
  });
});
