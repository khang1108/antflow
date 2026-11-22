import { beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resetAndSeedFixtureData } from '../src/seed';
import { adminToken, bearer, merchantAToken } from './testHelpers';

describe('GET /admin/fee-config (legit business flow)', () => {
  beforeEach(() => {
    resetAndSeedFixtureData();
  });

  it('allows SUPER_ADMIN to read fee config', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/admin/fee-config',
      headers: bearer(adminToken),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ flatFeeCents: 50, percentFeeBps: 25 });
  });

  it('blocks an ordinary merchant user', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/admin/fee-config',
      headers: bearer(merchantAToken),
    });
    expect(res.statusCode).toBe(403);
  });

  it('blocks an unauthenticated caller', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/admin/fee-config' });
    expect(res.statusCode).toBe(401);
  });
});
