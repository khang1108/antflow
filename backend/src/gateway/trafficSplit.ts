import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { DeploymentVariant } from '../modules/security-engine/contracts/incident';

/** Resolution of the split: weightPct is applied in 0.01% buckets. */
const BUCKETS = 10_000;

/**
 * Sticky principal key: sha256(salt || identity). The identity is the Authorization header when
 * present, otherwise the client IP. The raw value is never stored or logged; the per-rollout salt
 * means the same user lands in independent buckets across rollouts.
 */
export function derivePrincipalKey(salt: string, authorization: string | undefined, ip: string): string {
  const identity = authorization && authorization.length > 0 ? `auth:${authorization}` : `ip:${ip}`;
  return createHash('sha256').update(salt).update('\u0000').update(identity).digest('hex');
}

/**
 * Deterministic weighted split. Same key + same weight -> same variant (sticky). Monotonic in
 * weight: a principal on candidate at weight w stays on candidate for every w' >= w.
 */
export function pickVariant(principalKey: string, weightPct: number): DeploymentVariant {
  if (!Number.isFinite(weightPct) || weightPct <= 0) return 'stable';
  if (weightPct >= 100) return 'candidate';
  const bucket = createHash('sha256').update(principalKey).digest().readUInt32BE(0) % BUCKETS;
  return bucket < Math.round(weightPct * (BUCKETS / 100)) ? 'candidate' : 'stable';
}

interface ProbePayload {
  rolloutId: string;
  nonce: string;
  exp: number;
}

export interface ProbeTokenSigner {
  /** Issues a short-lived token bound to the rollout; creates the rollout key on first use. */
  issue(rolloutId: string, nowMs: number, ttlMs?: number): string;
  verify(token: string, rolloutId: string, nowMs: number): boolean;
  /** Drops the rollout key: every token issued for it stops verifying. */
  revoke(rolloutId: string): void;
}

const DEFAULT_PROBE_TTL_MS = 60_000;

/** HMAC probe tokens (`x-antflow-probe`) with a fresh random key per rollout, held only in memory. */
export function createProbeTokenSigner(): ProbeTokenSigner {
  const keys = new Map<string, Buffer>();

  function sign(key: Buffer, body: string): string {
    return createHmac('sha256', key).update(body).digest('base64url');
  }

  return {
    issue(rolloutId, nowMs, ttlMs = DEFAULT_PROBE_TTL_MS) {
      let key = keys.get(rolloutId);
      if (!key) {
        key = randomBytes(32);
        keys.set(rolloutId, key);
      }
      const payload: ProbePayload = { rolloutId, nonce: randomBytes(12).toString('base64url'), exp: nowMs + ttlMs };
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      return `${body}.${sign(key, body)}`;
    },
    verify(token, rolloutId, nowMs) {
      const key = keys.get(rolloutId);
      if (!key || token.length > 1024) return false;
      const dot = token.indexOf('.');
      if (dot <= 0 || dot === token.length - 1) return false;
      const body = token.slice(0, dot);
      const given = Buffer.from(token.slice(dot + 1), 'base64url');
      const expected = Buffer.from(sign(key, body), 'base64url');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
      let payload: unknown;
      try {
        payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
      } catch {
        return false;
      }
      if (typeof payload !== 'object' || payload === null) return false;
      const p = payload as Partial<ProbePayload>;
      return p.rolloutId === rolloutId && typeof p.exp === 'number' && p.exp > nowMs;
    },
    revoke(rolloutId) {
      keys.delete(rolloutId);
    },
  };
}
