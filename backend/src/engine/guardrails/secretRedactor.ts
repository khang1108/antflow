import type { BackendEnv } from '../../core/config/env';

export interface SecretRedactor {
  redact(text: string): string;
  redactObject<T>(value: T): T;
}

const MAX_OBJECT_DEPTH = 12;

const SAFE_CHILD_ENV_ALLOWLIST = new Set([
  'PATH',
  'HOME',
  'TMPDIR',
  'TEMP',
  'TMP',
  'LANG',
  'LC_ALL',
  'TZ',
  'NODE_ENV',
  'TERM',
  'USER',
  'LOGNAME',
]);

const BLOCKED_CHILD_ENV_KEY =
  /^(ANTFLOW_|AWS_|OAUTH_|GITHUB_|NODE_OPTIONS$|LD_PRELOAD$|LD_LIBRARY_PATH$|DYLD_|BASH_ENV$|ENV$|PYTHONSTARTUP$)/i;

const SECRET_SUFFIX_KEY = /(?:_KEY|_TOKEN|_SECRET|_PASSWORD|_PASSWD|_CREDENTIAL)$/i;

const PEM_PRIVATE_KEY_REGEX =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g;
const GITHUB_TOKEN_REGEX = /\b(?:gh[pousr]_[A-Za-z0-9_]{10,}|github_pat_[A-Za-z0-9_]{16,})\b/g;
const AWS_KEY_REGEX = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g;
const AWS_BEDROCK_TOKEN_REGEX = /\bABSK[A-Za-z0-9+/=_-]{16,}\b/g;
const API_KEY_REGEX =
  /\b(?:sk-ant-[A-Za-z0-9_-]{12,}|sk-proj-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,})\b/g;
const JWT_REGEX = /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_HEADER_REGEX = /(authorization\s*[:=]\s*bearer\s+)([^\s"';,&]+)/gi;
const ASSIGNMENT_SECRET_REGEX =
  /(\b(?:token|secret|password|passwd|api_key|apikey|access_key|secret_key|bearerToken|clientSecret|aws_secret_access_key)\b\s*[:=]\s*)(["'`]?)([^\s"'`;,}\])]{6,})\2/gi;

function escapeRegexLiteral(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function collectConfigSecrets(env: BackendEnv): string[] {
  const candidates = [
    env.security.aws.bearerToken,
    env.security.aws.credentials?.accessKeyId,
    env.security.aws.credentials?.secretAccessKey,
    env.security.aws.credentials?.sessionToken,
    env.security.github.token,
    env.security.github.app?.privateKey,
    env.oauth.google?.clientSecret,
    env.oauth.fptSso?.clientSecret,
    env.oauth.github?.clientSecret,
  ];

  return candidates.filter((value): value is string => typeof value === 'string' && value.length > 0);
}

export function createSecretRedactor(knownSecrets: readonly string[] = []): SecretRedactor {
  const literals = Array.from(
    new Set(
      knownSecrets
        .map((s) => s.trim())
        .filter((s) => s.length >= 6),
    ),
  ).sort((a, b) => b.length - a.length);

  const literalRegex =
    literals.length > 0
      ? new RegExp(literals.map(escapeRegexLiteral).join('|'), 'g')
      : null;

  const redact = (text: string): string => {
    if (!text) return text;

    let result = text;
    if (literalRegex) {
      result = result.replace(literalRegex, '[REDACTED]');
    }

    result = result
      .replace(PEM_PRIVATE_KEY_REGEX, '[REDACTED_PRIVATE_KEY]')
      .replace(GITHUB_TOKEN_REGEX, '[REDACTED_GITHUB_TOKEN]')
      .replace(AWS_KEY_REGEX, '[REDACTED_AWS_KEY]')
      .replace(AWS_BEDROCK_TOKEN_REGEX, '[REDACTED_AWS_TOKEN]')
      .replace(API_KEY_REGEX, '[REDACTED_API_KEY]')
      .replace(JWT_REGEX, '[REDACTED_JWT]')
      .replace(BEARER_HEADER_REGEX, '$1[REDACTED]')
      .replace(ASSIGNMENT_SECRET_REGEX, (match, prefix: string, quote: string, val: string) => {
        if (val.startsWith('[REDACTED')) {
          return match;
        }
        return `${prefix}${quote}[REDACTED]${quote}`;
      });

    return result;
  };

  const redactInner = (
    value: unknown,
    depth: number,
    seen: WeakSet<object>,
  ): unknown => {
    if (typeof value === 'string') {
      return redact(value);
    }
    if (value === null || typeof value !== 'object') {
      return value;
    }
    if (depth >= MAX_OBJECT_DEPTH) {
      return '[TRUNCATED_DEPTH]';
    }
    if (seen.has(value)) {
      return '[CIRCULAR]';
    }
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map((item) => redactInner(item, depth + 1, seen));
    }

    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      output[key] = redactInner(entry, depth + 1, seen);
    }
    return output;
  };

  return {
    redact,
    redactObject<T>(value: T): T {
      return redactInner(value, 0, new WeakSet()) as T;
    },
  };
}

function isBlockedChildEnvKey(key: string): boolean {
  return BLOCKED_CHILD_ENV_KEY.test(key) || SECRET_SUFFIX_KEY.test(key);
}

/**
 * Builds a minimal, secret-free child environment from an explicit allowlist
 * plus non-secret caller overrides, unconditionally stripping hijack loaders
 * and credential variables.
 */
export function buildSafeChildEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  overrides: Record<string, string> = {},
): Record<string, string> {
  const safe: Record<string, string> = {};

  for (const [key, value] of Object.entries(baseEnv)) {
    if (
      typeof value === 'string' &&
      SAFE_CHILD_ENV_ALLOWLIST.has(key) &&
      !isBlockedChildEnvKey(key)
    ) {
      safe[key] = value;
    }
  }

  for (const [key, value] of Object.entries(overrides)) {
    if (!isBlockedChildEnvKey(key)) {
      safe[key] = value;
    }
  }

  return safe;
}

/**
 * Design §8: exposed field classes, measured from recorded responses with the same patterns the
 * redactor uses for credentials (a redaction marker counts: the response carried a credential).
 * Detection only; the classes feed `impactModel`, never a prompt.
 */
export const SENSITIVE_FIELD_CLASSES = ['credential', 'payment_card', 'national_id', 'contact_pii', 'personal_pii', 'financial'] as const;
export type SensitiveFieldClass = (typeof SENSITIVE_FIELD_CLASSES)[number];

const REDACTION_MARKER_REGEX = /\[REDACTED(?:_[A-Z_]+)?\]/;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const PHONE_REGEX = /(?:\+84|\b0)(?:3|5|7|8|9)\d{8}\b|\+\d{1,3}[ -]?\d{6,12}\b/;
const CARD_CANDIDATE_REGEX = /\b(?:\d[ -]?){13,19}\b/g;
const KEY_CLASSES: ReadonlyArray<[RegExp, SensitiveFieldClass]> = [
  [/"(?:password|passwordhash|password_hash|passwd|secret|apikey|api_key|accesstoken|access_token|refreshtoken|refresh_token|privatekey|otp|pin)"\s*:/i, 'credential'],
  [/"(?:cardnumber|card_number|pan|cvv|cvc)"\s*:/i, 'payment_card'],
  [/"(?:cccd|cmnd|nationalid|national_id|ssn|passport|passportnumber|idnumber|id_number|taxid|tax_id)"\s*:/i, 'national_id'],
  [/"(?:email|phone|phonenumber|phone_number|mobile|msisdn)"\s*:/i, 'contact_pii'],
  [/"(?:fullname|full_name|dob|dateofbirth|date_of_birth|birthdate|address|homeaddress|gender)"\s*:/i, 'personal_pii'],
  [/"(?:balance|accountnumber|account_number|iban|bankaccount|bank_account|creditlimit|credit_limit)"\s*:/i, 'financial'],
];

function luhnValid(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function detectSensitiveFieldClasses(text: string): SensitiveFieldClass[] {
  if (!text) return [];
  const found = new Set<SensitiveFieldClass>();
  if (
    REDACTION_MARKER_REGEX.test(text) ||
    [PEM_PRIVATE_KEY_REGEX, GITHUB_TOKEN_REGEX, AWS_KEY_REGEX, API_KEY_REGEX, JWT_REGEX].some((re) => new RegExp(re.source).test(text))
  ) {
    found.add('credential');
  }
  for (const [re, cls] of KEY_CLASSES) if (re.test(text)) found.add(cls);
  if (EMAIL_REGEX.test(text) || PHONE_REGEX.test(text)) found.add('contact_pii');
  for (const match of text.match(CARD_CANDIDATE_REGEX) ?? []) {
    const digits = match.replace(/[ -]/g, '');
    if (digits.length >= 13 && digits.length <= 19 && luhnValid(digits)) {
      found.add('payment_card');
      break;
    }
  }
  return SENSITIVE_FIELD_CLASSES.filter((cls) => found.has(cls));
}
