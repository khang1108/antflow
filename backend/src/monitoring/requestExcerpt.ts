import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { SecretRedactor } from '../engine/guardrails/secretRedactor';
import { maskPii } from '../gateway/piiMasker';

/** Bytes of request body / chars of query kept per request. */
export const EXCERPT_MAX_BYTES = 2048;
const MAX_EXCERPT_HEADERS = 16;
const MAX_HEADER_KEY_CHARS = 80;
const MAX_HEADER_VAL_CHARS = 256;

const EXCLUDED_EXCERPT_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'x-access-token',
  'x-refresh-token',
  'x-csrf-token',
  'x-xsrf-token',
  'x-antflow-probe',
  'x-antflow-demo-actor',
]);

const SECRET_HEADER_KEY_RE =
  /(?:secret|password|passwd|private|api[-_]?key|auth[-_]?token|access[-_]?token|refresh[-_]?token|session[-_]?id|cookie|otp|cert|hmac|signature|(?:^|[-_])(?:token|key)$)/i;

/**
 * What the gateway hot path queues per request: bounded copies only, no parsing, no regexes.
 * The principal is already a salted hash, so no credential sits in the flush queue.
 */
export interface RawRequestSlice {
  query: string;
  contentType: string | null;
  body: Buffer;
  bodyBytes: number;
  principal: string | null;
  headers?: Record<string, string>;
}

export const requestExcerptSchema = z.object({
  v: z.literal(1),
  /** Pseudonymous, per-process salted hash of the Authorization header (or client IP). */
  principal: z.string().max(64).nullable(),
  contentType: z.string().max(200).nullable(),
  query: z.string().max(EXCERPT_MAX_BYTES * 2),
  body: z.string().max(EXCERPT_MAX_BYTES * 2),
  bodyTruncated: z.boolean(),
  headers: z.record(z.string(), z.string()).optional(),
});
export type RequestExcerpt = z.infer<typeof requestExcerptSchema>;

/** Hot path: O(2 KB) copy plus one short hash. */
export function sliceRequest(input: {
  query: string;
  contentType: string | string[] | undefined;
  body: Buffer;
  authorization: string | string[] | undefined;
  headers?: Readonly<Record<string, string | string[] | undefined>>;
  clientIp: string;
  salt: string;
}): RawRequestSlice {
  const contentType = Array.isArray(input.contentType) ? input.contentType[0] : input.contentType;
  const authorization = Array.isArray(input.authorization) ? input.authorization[0] : input.authorization;
  const identity = authorization ? `auth:${authorization}` : `ip:${input.clientIp}`;
  let capturedHeaders: Record<string, string> | undefined;
  if (input.headers) {
    for (const [rawName, rawVal] of Object.entries(input.headers)) {
      if (rawVal === undefined) continue;
      const lower = rawName.trim().toLowerCase();
      if (!lower || lower.length > MAX_HEADER_KEY_CHARS) continue;
      if (EXCLUDED_EXCERPT_HEADERS.has(lower)) continue;
      if (lower !== 'origin' && lower !== 'referer' && !lower.startsWith('x-')) continue;
      const strVal = (Array.isArray(rawVal) ? rawVal.join(', ') : rawVal).slice(0, MAX_HEADER_VAL_CHARS);
      if (!strVal) continue;
      capturedHeaders ??= {};
      if (!(lower in capturedHeaders) && Object.keys(capturedHeaders).length >= MAX_EXCERPT_HEADERS) {
        break;
      }
      capturedHeaders[lower] = strVal;
    }
  }
  return {
    query: input.query.slice(0, EXCERPT_MAX_BYTES),
    contentType: contentType ? contentType.slice(0, 200) : null,
    body: Buffer.from(input.body.subarray(0, EXCERPT_MAX_BYTES)),
    bodyBytes: input.body.length,
    principal: createHash('sha256').update(input.salt).update('\u0000').update(identity).digest('hex').slice(0, 32),
    ...(capturedHeaders ? { headers: capturedHeaders } : {}),
  };
}

const SENSITIVE_KEY = String.raw`(?:pass(?:word|wd|code)?|pwd|secret|token|access_?token|refresh_?token|id_?token|api[_-]?key|auth(?:orization)?|cookie|session(?:_?id)?|otp|pin|cvv|cvc|card_?number|pan)`;
/** "key": "value" in JSON text (value replaced, bytes around it kept). */
const JSON_SENSITIVE = new RegExp(String.raw`("${SENSITIVE_KEY}"\s*:\s*)("(?:[^"\\]|\\.)*"|[^,}\]\s]+)`, 'gi');
/** key=value in form / query text. */
const FORM_SENSITIVE = new RegExp(String.raw`((?:^|[&?;])${SENSITIVE_KEY}=)[^&;]*`, 'gi');
const BEARER = /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]*/g;
const EMAIL = /[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** 13-19 digits, optionally grouped by spaces or dashes (card numbers). */
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;
/** Phone numbers: +84 / 0 prefixed VN numbers and any other 9+ digit run (accounts, national ids). */
const PHONE = /(?:\+|%2B)?\b\d(?:[ .-]?\d){8,}\b/g;

/**
 * Masks credentials and personal data in request text; keeps every other byte as sent. The
 * `[REDACTED]` marker is the one SecretRedactor leaves alone, so it does not swallow the rest of a query.
 */
export function maskRequestText(text: string): string {
  return text
    .replace(JSON_SENSITIVE, '$1"[REDACTED]"')
    .replace(FORM_SENSITIVE, '$1[REDACTED]')
    .replace(BEARER, '$1 [REDACTED]')
    .replace(JWT, '<jwt>')
    .replace(EMAIL, '<email>')
    .replace(CARD, '<card>')
    .replace(PHONE, '<phone>');
}

/**
 * Batch-flush time only (never on the proxy hot path): PII masking, then SecretRedactor.
 * Returns the JSON string stored in `traffic_events.request_excerpt`.
 */
export function buildRequestExcerpt(raw: RawRequestSlice, redactor: SecretRedactor): string {
  const clean = (text: string) => redactor.redact(maskRequestText(text));
  let headers: Record<string, string> | undefined;
  if (raw.headers) {
    for (const [rawName, rawVal] of Object.entries(raw.headers)) {
      const lower = rawName.trim().toLowerCase();
      if (!lower || lower.length > MAX_HEADER_KEY_CHARS || EXCLUDED_EXCERPT_HEADERS.has(lower)) continue;
      if (lower !== 'origin' && lower !== 'referer' && !lower.startsWith('x-')) continue;
      headers ??= {};
      if (!(lower in headers) && Object.keys(headers).length >= MAX_EXCERPT_HEADERS) break;
      headers[lower] = SECRET_HEADER_KEY_RE.test(lower)
        ? '[REDACTED]'
        : redactor.redact(maskPii(maskRequestText(rawVal))).slice(0, MAX_HEADER_VAL_CHARS);
    }
  }
  const excerpt: RequestExcerpt = {
    v: 1,
    principal: raw.principal,
    contentType: raw.contentType ? clean(raw.contentType) : null,
    query: clean(raw.query),
    body: clean(raw.body.toString('utf8')),
    bodyTruncated: raw.bodyBytes > raw.body.length,
    ...(headers && Object.keys(headers).length > 0 ? { headers } : {}),
  };
  return JSON.stringify(excerpt);
}

/** Lenient reader for Hunt / Triage: a malformed or legacy row reads as null. */
export function parseRequestExcerpt(value: string | null | undefined): RequestExcerpt | null {
  if (!value) return null;
  try {
    const parsed = requestExcerptSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
