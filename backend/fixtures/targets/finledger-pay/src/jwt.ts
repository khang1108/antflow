import { createHmac } from 'node:crypto';

const SECRET = process.env.JWT_TEST_SECRET ?? 'finledger-pay-fixture-test-secret-do-not-use-in-prod';

export interface FixtureJwtPayload {
  sub: string;
  merchantId: string;
  role: 'MERCHANT' | 'SUPER_ADMIN';
}

function base64url(input: string): string {
  return Buffer.from(input, 'utf-8').toString('base64url');
}

export function signFixtureJwt(payload: FixtureJwtPayload): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify(payload));
  const signature = createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifyFixtureJwt(token: string): FixtureJwtPayload | null {
  const parts = token.split('.');
  const header = parts[0];
  const body = parts[1];
  const signature = parts[2];
  if (!header || !body || !signature) {
    return null;
  }
  const expected = createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
  if (expected !== signature) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as FixtureJwtPayload;
  } catch {
    return null;
  }
}
