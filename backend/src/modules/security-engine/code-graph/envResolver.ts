import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Safely reads a sandbox env file (defaults to `.env.sandbox`) inside `workspaceRoot`.
 * Returns an empty map if the file does not exist or cannot be read.
 */
export function loadSandboxEnv(
  workspaceRoot: string,
  envFile = '.env.sandbox',
): Record<string, string> {
  const envPath = path.resolve(workspaceRoot, envFile);
  if (!existsSync(envPath)) {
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
        result[key] = val;
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Resolves `${VAR}`, `$VAR`, `process.env.VAR`, `os.environ.get("VAR")`, and `os.getenv("VAR")`
 * placeholders using the provided `envMap`. Unresolved variables are left intact.
 */
export function resolveEnvPlaceholders(
  value: string,
  envMap: Record<string, string>,
): string {
  const trimmed = value.trim();

  // Direct expression forms: process.env.FOO, os.environ.get("FOO"), os.getenv("FOO")
  const directProcessEnv = /^process\.env\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(trimmed);
  if (directProcessEnv?.[1] && directProcessEnv[1] in envMap) {
    return envMap[directProcessEnv[1]] ?? trimmed;
  }

  const directPyEnv =
    /^(?:os\.environ\.get|os\.getenv)\(\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*(?:,.*)?\)$/.exec(
      trimmed,
    );
  if (directPyEnv?.[1] && directPyEnv[1] in envMap) {
    return envMap[directPyEnv[1]] ?? trimmed;
  }

  // Template / shell placeholders: ${VAR} or $VAR
  return trimmed
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name: string) =>
      name in envMap ? (envMap[name] ?? match) : match,
    )
    .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (match, name: string) =>
      name in envMap ? (envMap[name] ?? match) : match,
    );
}
