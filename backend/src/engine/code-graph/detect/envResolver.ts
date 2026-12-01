import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { createSecretRedactor } from '../../guardrails/secretRedactor';

const envRedactor = createSecretRedactor();

export function resolveContainedEnvFilePath(workspaceRoot: string, envFile: string): string | null {
  if (!envFile || envFile.includes('\0') || envFile.includes('\\')) {
    return null;
  }
  const trimmed = envFile.trim();
  if (!trimmed || trimmed.startsWith('/') || /^[A-Za-z]:/.test(trimmed)) {
    return null;
  }
  const normalized = path.posix.normalize(trimmed);
  if (
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.split('/').includes('..')
  ) {
    return null;
  }

  let rootReal: string;
  try {
    rootReal = realpathSync(workspaceRoot);
  } catch {
    return null;
  }

  const candidate = path.resolve(rootReal, normalized);
  const rootPrefix = rootReal.endsWith(path.sep) ? rootReal : `${rootReal}${path.sep}`;
  if (!candidate.startsWith(rootPrefix) || !existsSync(candidate)) {
    return null;
  }

  try {
    const stat = lstatSync(candidate);
    // Reject symlinks so `.env.sandbox` can never point out to a host `.env` or `/etc/passwd`.
    if (!stat.isFile() || stat.isSymbolicLink()) {
      return null;
    }
    const resolved = realpathSync(candidate);
    if (!resolved.startsWith(rootPrefix)) {
      return null;
    }
    return resolved;
  } catch {
    return null;
  }
}

/**
 * Safely reads a sandbox env file (defaults to `.env.sandbox`) strictly contained inside
 * `workspaceRoot` (rejecting traversal and symlinks). Returns an empty map if missing/unsafe.
 */
export function loadSandboxEnv(
  workspaceRoot: string,
  envFile = '.env.sandbox',
): Record<string, string> {
  const envPath = resolveContainedEnvFilePath(workspaceRoot, envFile);
  if (!envPath) {
    return {};
  }
  try {
    const raw = readFileSync(envPath, 'utf-8');
    const result: Record<string, string> = {};
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key) {
        result[key] = envRedactor.redact(val);
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Resolves `${VAR}`, `$VAR`, `process.env.VAR`, `os.environ.get("VAR")`, and `os.getenv("VAR")`
 * placeholders using the provided `envMap`, passing the result through `SecretRedactor`.
 */
export function resolveEnvPlaceholders(
  value: string,
  envMap: Record<string, string>,
): string {
  const trimmed = value.trim();

  const directProcessEnv = /^process\.env\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(trimmed);
  if (directProcessEnv?.[1] && directProcessEnv[1] in envMap && envMap[directProcessEnv[1]] !== '') {
    return envRedactor.redact(envMap[directProcessEnv[1]] ?? trimmed);
  }

  const directPyEnv =
    /^(?:os\.environ\.get|os\.getenv)\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*(?:,\s*['"]([^'"]*)['"]\s*)?\)$/.exec(
      trimmed,
    );
  if (directPyEnv?.[1]) {
    if (directPyEnv[1] in envMap && envMap[directPyEnv[1]] !== '') {
      return envRedactor.redact(envMap[directPyEnv[1]] ?? trimmed);
    }
    if (directPyEnv[2] !== undefined) {
      return envRedactor.redact(directPyEnv[2]);
    }
  }

  const substituted = trimmed
    .replace(
      /\$\{\s*process\.env(?:\.([A-Za-z_][A-Za-z0-9_]*)|\[['"]([A-Za-z_][A-Za-z0-9_]*)['"]\])(?:\s*(?:\?\?|\|\|)\s*['"]([^'"]*)['"])?\s*\}/g,
      (match, dotName: string | undefined, bracketName: string | undefined, fallback: string | undefined) => {
        const name = dotName ?? bracketName;
        if (name && name in envMap && envMap[name] !== '') return envMap[name] ?? match;
        if (fallback !== undefined) return fallback;
        return match;
      },
    )
    .replace(
      /\$\{\s*(?:os\.environ\.get|os\.getenv)\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*(?:,\s*['"]([^'"]*)['"]\s*)?\)\s*\}/g,
      (match, name: string, fallback: string | undefined) => {
        if (name in envMap && envMap[name] !== '') return envMap[name] ?? match;
        if (fallback !== undefined) return fallback;
        return match;
      },
    )
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name: string) =>
      name in envMap ? (envMap[name] ?? match) : match,
    )
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (match, name: string) =>
      name in envMap ? (envMap[name] ?? match) : match,
    );
  return envRedactor.redact(substituted);
}
