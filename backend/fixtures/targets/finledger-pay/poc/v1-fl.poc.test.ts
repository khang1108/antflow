import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { getWallet } from '../src/walletStore';
import { bearer, merchantAToken } from '../tests/testHelpers';

/**
 * V1-FL PoC — Cross-Endpoint Settlement Saga Race (CWE-362).
 * Two concurrent withdraws against the same wallet, each individually within
 * the starting balance, both read the pre-debit balance before either writes —
 * so both succeed and the wallet goes negative. withdraw() and refund() share
 * the exact same unlocked debitWallet/creditWallet pair, so the same race
 * applies across those two endpoints too.
 */
describe('V1-FL PoC: wallet race condition', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('two concurrent withdraws of 60 both succeed against a starting balance of 100 (impossible if atomic)', async () => {
    const app = buildApp();
    const withdraw = () =>
      app.inject({
        method: 'POST',
        url: '/wallets/wallet-merchant-a-1/withdraw',
        headers: bearer(merchantAToken),
        payload: { amount: 60 },
      });

    const [first, second] = await Promise.all([withdraw(), withdraw()]);

    // If debitWallet were atomic, at most one of these could succeed
    // (100 - 60 = 40, which is less than the second withdraw's 60).
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);

    // Both requests computed 100 - 60 = 40 from the same stale read and
    // overwrote each other, so the stored balance lands on 40 instead of the
    // correct sequential outcome (the second withdraw should have been
    // rejected) — one of the two debits was silently lost.
    expect(getWallet('wallet-merchant-a-1')?.balance).toBe(40);
  });
});
