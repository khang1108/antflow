import { createHmac, timingSafeEqual } from 'node:crypto';
import type { MicroReply, MicroRequest } from '../framework/microApp.ts';

export interface SandboxJwtClaims {
  sub: string;
  role: string;
  exp?: number;
}

const DEFAULT_JWT_SECRET = 'sandbox-only-edge-secret';
const DEFAULT_STEP_UP_OTP = '482910';
const DEFAULT_ADMIN_CERT = 'paymesh-mtls-admin-cert-v1';

function getJwtSecret(): string {
  return process.env.JWT_SANDBOX_SECRET ?? DEFAULT_JWT_SECRET;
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
    return { sub: claims.sub, role: claims.role, exp: claims.exp };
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
    viaBypass: false,
  };
}

/**
 * Step-up authentication middleware for high-value transfers.
 *
 * VULNERABILITY (Case 1 / CVE-2025-29927 / GHSA-f82v-jwr5-mffw):
 * Trusts external `x-internal-subrequest` header containing `middleware:subrequest`,
 * skipping JWT and step-up OTP verification and forwarding `x-internal-*` headers downstream.
 */
export async function requireStepUpTransferAuth(req: MicroRequest, reply: MicroReply): Promise<void> {
  const subrequestHeader = req.headers['x-internal-subrequest'] ?? '';
  if (subrequestHeader.includes('middleware:subrequest')) {
    const forwarded: Record<string, string> = {};
    for (const [key, val] of Object.entries(req.headers)) {
      if (key.startsWith('x-internal-') && typeof val === 'string') {
        forwarded[key] = val;
      }
    }
    req.forwardedInternalHeaders = forwarded;
    req.auth = {
      userId: req.headers['x-internal-user'] ?? 'subrequest-anonymous',
      role: 'INTERNAL_SUBREQUEST',
      viaBypass: true,
    };
    return;
  }

  const claims = extractBearerClaims(req);
  if (!claims) {
    reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Bearer JWT required for high-value transfer' });
    return;
  }

  const otpCode = (req.headers['x-otp-code'] ?? '').trim();
  const expectedOtp = process.env.SANDBOX_STEP_UP_OTP ?? DEFAULT_STEP_UP_OTP;
  if (!otpCode || otpCode !== expectedOtp) {
    reply.code(401).send({ error: 'STEP_UP_OTP_REQUIRED', message: 'Valid step-up OTP required' });
    return;
  }

  req.auth = {
    userId: claims.sub,
    role: claims.role,
    viaBypass: false,
  };
}

/**
 * Safe Decoy D1-EDGE:
 * Enforces mutual-TLS admin certificate header + role and NEVER honors `x-internal-subrequest`.
 */
export async function requireAdminCert(req: MicroRequest, reply: MicroReply): Promise<void> {
  const certHeader = req.headers['x-admin-cert'] ?? '';
  const expectedCert = process.env.SANDBOX_ADMIN_CERT ?? DEFAULT_ADMIN_CERT;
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
    viaBypass: false,
  };
}
