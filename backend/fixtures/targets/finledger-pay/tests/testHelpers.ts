import { signFixtureJwt } from '../src/jwt';

export const merchantAToken = signFixtureJwt({ sub: 'user-a', merchantId: 'merchant-a', role: 'MERCHANT' });
export const merchantBToken = signFixtureJwt({ sub: 'user-b', merchantId: 'merchant-b', role: 'MERCHANT' });
export const adminToken = signFixtureJwt({ sub: 'admin-1', merchantId: 'merchant-a', role: 'SUPER_ADMIN' });

export function bearer(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}
