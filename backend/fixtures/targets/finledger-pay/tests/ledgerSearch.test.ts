import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { bearer, merchantAToken } from './testHelpers';

describe('GET /ledger/search (legit business flow)', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('sorts by an allowed column', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/ledger/search?sortColumn=amount',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().entries.map((e: { id: string }) => e.id)).toEqual(['le-2', 'le-1']);
  });

  it('returns unsorted entries when no sortColumn is given', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/ledger/search',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().entries).toHaveLength(2);
  });
});
