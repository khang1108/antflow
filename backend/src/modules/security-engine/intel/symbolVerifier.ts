import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { resolveContainedPath } from '../guardrails/pathContainment';

const PACKAGE_NAME_REGEX = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i;
const SCANNED_EXTENSIONS = new Set(['.js', '.cjs', '.mjs']);
const MAX_FILES = 600;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

export interface SymbolVerification {
  verified: string[];
  unverified: string[];
}

function collectSourceFiles(dir: string, out: string[]): void {
  if (out.length >= MAX_FILES) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (out.length >= MAX_FILES) return;
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collectSourceFiles(full, out);
    else if (entry.isFile() && SCANNED_EXTENSIONS.has(path.extname(entry.name))) out.push(full);
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Statically checks that an LLM-proposed symbol really exists in the installed package.
 * Never `require()`s package code (that would execute untrusted code in the control plane);
 * it only searches the package's source text for the identifier.
 */
export function verifyPackageSymbols(
  targetRoot: string,
  packageName: string,
  symbols: readonly string[],
): SymbolVerification {
  const none: SymbolVerification = { verified: [], unverified: [...symbols] };
  if (!PACKAGE_NAME_REGEX.test(packageName) || symbols.length === 0) return none;

  let packageDir: string;
  try {
    packageDir = resolveContainedPath(targetRoot, `node_modules/${packageName}`, {
      mustExist: true,
      allowRoot: false,
    });
  } catch {
    return none;
  }
  if (!existsSync(packageDir) || !statSync(packageDir).isDirectory()) return none;

  const files: string[] = [];
  collectSourceFiles(packageDir, files);
  const sources = files.flatMap((file) => {
    try {
      return statSync(file).size <= MAX_FILE_BYTES ? [readFileSync(file, 'utf-8')] : [];
    } catch {
      return [];
    }
  });

  const verified: string[] = [];
  const unverified: string[] = [];
  for (const symbol of symbols) {
    const leaf = symbol.split('.').pop() ?? symbol;
    const pattern = new RegExp(`(^|[^\\w$])${escapeRegExp(leaf)}([^\\w$]|$)`);
    (sources.some((source) => pattern.test(source)) ? verified : unverified).push(symbol);
  }
  return { verified, unverified };
}
