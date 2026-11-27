import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { MicroReply, MicroRequest } from '../framework/microApp.ts';

export interface SandboxJwtClaims {
  sub: string;
  role: string;
  walletId?: string;
  exp?: number;
}

const EPHEMERAL_JWT_SECRET = randomBytes(32).toString('hex');
const EPHEMERAL_STEP_UP_OTP = randomBytes(16).toString('hex');
const EPHEMERAL_ADMIN_CERT = randomBytes(32).toString('hex');
const EPHEMERAL_INTERNAL_HMAC_SECRET = randomBytes(32).toString('hex');

function getJwtSecret(): string {
  return process.env.JWT_SANDBOX_SECRET || EPHEMERAL_JWT_SECRET;
}

function getExpectedStepUpOtp(): string {
  return process.env.EDGE_STEP_UP_OTP || process.env.SANDBOX_STEP_UP_OTP || EPHEMERAL_STEP_UP_OTP;
}

function getExpectedAdminCert(): string {
  return process.env.EDGE_ADMIN_CERT || process.env.SANDBOX_ADMIN_CERT || EPHEMERAL_ADMIN_CERT;
}

function getInternalHmacSecret(): string {
  return process.env.INTERNAL_HMAC_SECRET || EPHEMERAL_INTERNAL_HMAC_SECRET;
}

export function signInternalLedgerHmac(method: string, path: string): string {
  return createHmac('sha256', getInternalHmacSecret())
    .update(`${method.toUpperCase()}:${path}`)
    .digest('hex');
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export function signSandboxJwt(claims: SandboxJwtClaims): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify(claims));
  const signingInput = `${header}.${payload}`;
  const sig = createHmac('sha256', getJwtSecret()).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

export function verifySandboxJwt(token: string): SandboxJwtClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, sigPart] = parts;
  if (!headerPart || !payloadPart || !sigPart) return null;

  const signingInput = `${headerPart}.${payloadPart}`;
  const expectedSig = createHmac('sha256', getJwtSecret()).update(signingInput).digest();
  const actualSig = base64UrlDecode(sigPart);
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const header = JSON.parse(base64UrlDecode(headerPart).toString('utf8')) as { alg?: unknown };
    if (header.alg !== 'HS256') return null;

    const claims = JSON.parse(base64UrlDecode(payloadPart).toString('utf8')) as Partial<SandboxJwtClaims>;
    if (typeof claims.sub !== 'string' || claims.sub.length === 0) return null;
    if (typeof claims.role !== 'string' || claims.role.length === 0) return null;
    if (typeof claims.exp === 'number' && claims.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    const walletId = typeof claims.walletId === 'string' && claims.walletId.length > 0 ? claims.walletId : undefined;
    return { sub: claims.sub, role: claims.role, walletId, exp: claims.exp };
  } catch {
    return null;
  }
}

function extractBearerClaims(req: MicroRequest): SandboxJwtClaims | null {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  return verifySandboxJwt(token);
}

export async function requireSessionAuth(req: MicroRequest, reply: MicroReply): Promise<void> {
  const claims = extractBearerClaims(req);
  if (!claims) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Valid Bearer JWT required' });
    return;
  }
  req.auth = {
    userId: claims.sub,
    role: claims.role,
    walletId: claims.walletId,
    stepUpVerified: false,
  };
}

export async function requireStepUpTransferAuth(req: MicroRequest, reply: MicroReply): Promise<void> {
  const claims = extractBearerClaims(req);
  if (!claims) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Bearer JWT required for high-value transfer' });
    return;
  }

  const otpCode = (req.headers['x-otp-code'] ?? '').trim();
  const expectedOtp = getExpectedStepUpOtp();
  const otpBuf = Buffer.from(otpCode, 'utf8');
  const expectedOtpBuf = Buffer.from(expectedOtp, 'utf8');
  const otpValid =
    otpBuf.length === expectedOtpBuf.length &&
    otpBuf.length > 0 &&
    timingSafeEqual(otpBuf, expectedOtpBuf);

  if (!otpValid) {
    reply.code(401).send({ error: 'STEP_UP_OTP_REQUIRED', message: 'Valid step-up OTP required' });
    return;
  }

  req.auth = {
    userId: claims.sub,
    role: claims.role,
    walletId: claims.walletId,
    stepUpVerified: true,
  };
}

export async function requireAdminCert(req: MicroRequest, reply: MicroReply): Promise<void> {
  const certHeader = req.headers['x-admin-cert'] ?? '';
  const expectedCert = getExpectedAdminCert();
  const adminRole = req.headers['x-admin-role'] ?? '';

  const certBuf = Buffer.from(certHeader, 'utf8');
  const expectedBuf = Buffer.from(expectedCert, 'utf8');
  const certValid =
    certBuf.length === expectedBuf.length &&
    certBuf.length > 0 &&
    timingSafeEqual(certBuf, expectedBuf);

  if (!certValid || adminRole !== 'EDGE_SUPER_ADMIN') {
    reply.code(403).send({
      error: 'FORBIDDEN_ADMIN_CERT',
      message: 'Valid client admin certificate and EDGE_SUPER_ADMIN role required',
    });
    return;
  }

  req.auth = {
    userId: req.headers['x-admin-actor'] ?? 'admin-cert-principal',
    role: 'EDGE_SUPER_ADMIN',
    stepUpVerified: true,
  };
}
