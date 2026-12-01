import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ValidationError } from '../../core/errors';
import type { VaultCrypto } from '../../core/security';
import type { SecurityTargetsRepository } from './targets.repository';

const MAX_DOTENV_BYTES = 64 * 1024;
const MAX_DOTENV_KEYS = 200;

export const BLOCKED_TARGET_ENV_KEY_PATTERN =
  /^(NODE_OPTIONS|LD_PRELOAD|LD_LIBRARY_PATH|DYLD_.*|BASH_ENV|ENV|PYTHONSTARTUP|PYTHONPATH|NODE_PATH|PATH|HOME|IFS|GIT_.*)$/i;

const NON_SECRET_VALUES = new Set([
  'true',
  'false',
  'development',
  'production',
  'staging',
  'test',
  'local',
  'info',
  'debug',
  'warn',
  'error',
]);

export interface ParsedDotEnv {
  entries: Array<{ key: string; value: string }>;
  envKeys: string[];
  envMap: Record<string, string>;
  normalizedText: string;
}

export function parseDotEnvText(rawText: string): ParsedDotEnv {
  if (Buffer.byteLength(rawText, 'utf8') > MAX_DOTENV_BYTES) {
    throw new ValidationError('Environment variables (.env) exceed maximum size of 64 KB');
  }

  const map = new Map<string, string>();
  const lines = rawText.split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNumber = idx + 1;
    const trimmed = lines[idx]!.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const withoutExport = trimmed.startsWith('export ')
      ? trimmed.slice('export '.length).trim()
      : trimmed;

    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) {
      throw new ValidationError(
        `Line ${lineNumber} in .env: expected KEY=VALUE format`,
      );
    }

    const key = withoutExport.slice(0, eqIdx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new ValidationError(
        `Line ${lineNumber} in .env: invalid variable name '${key}'`,
      );
    }
    if (BLOCKED_TARGET_ENV_KEY_PATTERN.test(key)) {
      throw new ValidationError(
        `Line ${lineNumber} in .env: variable '${key}' is blocked by sandbox runtime hardening`,
      );
    }

    let rawValue = withoutExport.slice(eqIdx + 1).trim();
    if (rawValue.startsWith('"') && rawValue.endsWith('"') && rawValue.length >= 2) {
      rawValue = rawValue
        .slice(1, -1)
        .replace(/\\n/g, ' ')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    } else if (rawValue.startsWith("'") && rawValue.endsWith("'") && rawValue.length >= 2) {
      rawValue = rawValue.slice(1, -1);
    } else {
      const commentIdx = rawValue.search(/\s+#/);
      if (commentIdx >= 0) {
        rawValue = rawValue.slice(0, commentIdx).trim();
      }
    }

    if (/[\r\n\0]/.test(rawValue)) {
      throw new ValidationError(
        `Line ${lineNumber} in .env: control characters are not permitted in '${key}'`,
      );
    }

    map.set(key, rawValue);
    if (map.size > MAX_DOTENV_KEYS) {
      throw new ValidationError(`Maximum of ${MAX_DOTENV_KEYS} .env variables exceeded`);
    }
  }

  const entries = [...map.entries()].map(([key, value]) => ({ key, value }));
  const envKeys = entries.map((e) => e.key);
  const envMap: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const { key, value } of entries) {
    envMap[key] = value;
  }
  const normalizedText =
    entries.length > 0 ? `${entries.map(({ key, value }) => `${key}=${value}`).join('\n')}\n` : '';

  return { entries, envKeys, envMap, normalizedText };
}

export function encryptTargetDotEnv(
  vaultCrypto: VaultCrypto,
  rawText: string,
): { encryptedEnvText: string | null; envKeys: string[] } {
  const parsed = parseDotEnvText(rawText);
  if (parsed.entries.length === 0) {
    return { encryptedEnvText: null, envKeys: [] };
  }
  return {
    encryptedEnvText: vaultCrypto.encrypt(parsed.normalizedText),
    envKeys: parsed.envKeys,
  };
}

export function decryptTargetDotEnv(
  vaultCrypto: VaultCrypto,
  encryptedEnvText: string | null | undefined,
): ParsedDotEnv | null {
  if (!encryptedEnvText) return null;
  const plaintext = vaultCrypto.decrypt(encryptedEnvText);
  return parseDotEnvText(plaintext);
}

/**
 * Extracts non-trivial values from a target's vaulted .env so SecretRedactor
 * scrubs them from worker tool outputs, SSE runtime_events, War Room, and PR bodies.
 */
export function extractRedactionSecretsFromEnv(parsed: ParsedDotEnv): string[] {
  const secrets: string[] = [];
  for (const { key, value } of parsed.entries) {
    const trimmed = value.trim();
    if (trimmed.length < 8) continue;
    if (/^-?\d+(\.\d+)?$/.test(trimmed)) continue;
    if (NON_SECRET_VALUES.has(trimmed.toLowerCase())) continue;
    // Plain service URLs without embedded credentials (e.g. LEDGER_URL=http://mopay-ledger:3002)
    // are topology endpoints, not secrets; URLs carrying credentials or secret-named keys ARE redacted.
    const looksSecretKey = /(secret|token|key|password|passwd|pwd|private|auth|dsn|conn)/i.test(key);
    if (!looksSecretKey && /^https?:\/\/[^@\s]+$/i.test(trimmed) && !trimmed.includes('?')) {
      continue;
    }
    if (!looksSecretKey && trimmed.startsWith('/tmp/')) {
      continue;
    }
    secrets.push(trimmed);
  }
  return secrets;
}

export async function collectTargetSecretsForOrg(
  orgId: string,
  targetsRepo: Pick<SecurityTargetsRepository, 'listEncryptedEnvsByOrg'> &
    Partial<Pick<SecurityTargetsRepository, 'listEncryptedSystemEnvsByOrg'>>,
  vaultCrypto: VaultCrypto,
): Promise<string[]> {
  // §14.11 invariant 3: the redactor masks the union of every member's `.env` and system overlay.
  const rows = [
    ...(await targetsRepo.listEncryptedEnvsByOrg(orgId)),
    ...(targetsRepo.listEncryptedSystemEnvsByOrg ? await targetsRepo.listEncryptedSystemEnvsByOrg(orgId) : []),
  ];
  const secrets: string[] = [];
  for (const row of rows) {
    try {
      const parsed = decryptTargetDotEnv(vaultCrypto, row.encryptedEnvText);
      if (parsed) {
        secrets.push(...extractRedactionSecretsFromEnv(parsed));
      }
    } catch {
      // Corrupt/mismatched ciphertext is skipped rather than crashing unrelated redaction.
    }
  }
  return secrets;
}

export interface MaterializeTargetEnvOptions {
  orgId: string;
  targetId: string;
  targetRoot: string;
  fallbackEnvFile: string;
  worktreesRoot: string;
  targetsRepo: Pick<SecurityTargetsRepository, 'getEncryptedEnv'>;
  vaultCrypto?: VaultCrypto;
}

/**
 * Materializes an org target's vaulted .env to a short-lived 0o600 file outside any Git repo
 * for the duration of `fn`, removing it immediately in `finally`. Falls back to the legacy
 * on-disk `fallbackEnvFile` when no vaulted .env is stored (e.g., fixture-based unit tests).
 */
export async function withMaterializedTargetEnvFile<T>(
  options: MaterializeTargetEnvOptions,
  fn: (envFilePath: string | undefined) => Promise<T>,
): Promise<T> {
  if (options.vaultCrypto) {
    const encrypted = await options.targetsRepo.getEncryptedEnv(options.orgId, options.targetId);
    if (encrypted) {
      const parsed = decryptTargetDotEnv(options.vaultCrypto, encrypted);
      if (parsed && parsed.normalizedText.length > 0) {
        const envDir = path.join(options.worktreesRoot, '.sandbox-env');
        mkdirSync(envDir, { recursive: true, mode: 0o700 });
        const tempPath = path.join(envDir, `env-${randomUUID()}.env`);
        writeFileSync(tempPath, parsed.normalizedText, { encoding: 'utf-8', mode: 0o600 });
        try {
          chmodSync(tempPath, 0o600);
        } catch {
          // Best-effort on filesystems without POSIX chmod
        }
        try {
          return await fn(tempPath);
        } finally {
          rmSync(tempPath, { force: true });
        }
      }
    }
  }

  const diskFallback = path.join(options.targetRoot, options.fallbackEnvFile);
  const fallbackPath = existsSync(diskFallback) ? diskFallback : undefined;
  return fn(fallbackPath);
}

export interface MaterializedMemberEnv {
  /** 0o600 file holding `.env` with the system overlay on top; undefined when both are empty. */
  envFilePath: string | undefined;
  /** Same values, for alias derivation only (never logged, never sent to an agent). */
  env: Record<string, string>;
}

export interface MaterializeSystemEnvOptions {
  orgId: string;
  targetIds: readonly string[];
  worktreesRoot: string;
  targetsRepo: Pick<SecurityTargetsRepository, 'getEncryptedEnv' | 'getEncryptedSystemEnv'>;
  vaultCrypto?: VaultCrypto;
  /** On-disk `.env` per member, used when no vaulted `.env` is stored (as the single-target path). */
  fallbacks?: Readonly<Record<string, { targetRoot: string; envFile: string }>>;
}

/**
 * Design §14.2 D2 / §14.11 invariant 3: one env file per system member = its own `.env` with its
 * own system overlay applied on top. A member's file only ever holds that member's values; all
 * files are removed in `finally`.
 */
export async function withMaterializedSystemEnvFiles<T>(
  options: MaterializeSystemEnvOptions,
  fn: (byTarget: ReadonlyMap<string, MaterializedMemberEnv>) => Promise<T>,
): Promise<T> {
  const written: string[] = [];
  const byTarget = new Map<string, MaterializedMemberEnv>();
  try {
    for (const targetId of options.targetIds) {
      const merged: Record<string, string> = Object.create(null) as Record<string, string>;
      const base = options.vaultCrypto
        ? decryptTargetDotEnv(options.vaultCrypto, await options.targetsRepo.getEncryptedEnv(options.orgId, targetId))
        : null;
      const overlay = options.vaultCrypto
        ? decryptTargetDotEnv(options.vaultCrypto, await options.targetsRepo.getEncryptedSystemEnv(options.orgId, targetId))
        : null;
      let baseEntries = base?.entries ?? [];
      const fallback = options.fallbacks?.[targetId];
      if (baseEntries.length === 0 && fallback) {
        const diskPath = path.join(fallback.targetRoot, fallback.envFile);
        if (existsSync(diskPath)) baseEntries = parseDotEnvText(readFileSync(diskPath, 'utf-8')).entries;
      }
      for (const { key, value } of [...baseEntries, ...(overlay?.entries ?? [])]) merged[key] = value;
      const keys = Object.keys(merged);
      if (keys.length === 0) {
        byTarget.set(targetId, { envFilePath: undefined, env: {} });
        continue;
      }
      const envDir = path.join(options.worktreesRoot, '.sandbox-env');
      mkdirSync(envDir, { recursive: true, mode: 0o700 });
      const filePath = path.join(envDir, `sys-env-${randomUUID()}.env`);
      writeFileSync(filePath, `${keys.map((k) => `${k}=${merged[k]}`).join('\n')}\n`, { encoding: 'utf-8', mode: 0o600 });
      written.push(filePath);
      byTarget.set(targetId, { envFilePath: filePath, env: { ...merged } });
    }
    return await fn(byTarget);
  } finally {
    for (const filePath of written) rmSync(filePath, { force: true });
  }
}
