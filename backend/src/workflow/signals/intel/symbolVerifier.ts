import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';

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

function wordPattern(word: string): RegExp {
  return new RegExp(`(^|[^\\w$])${escapeRegExp(word)}([^\\w$]|$)`);
}

/**
 * Statically checks that an LLM-proposed symbol is grounded twice: it is named in the advisory
 * text itself (so a prompt-injected or hallucinated symbol that merely exists somewhere in the
 * package is not accepted) and it really exists in the installed package source.
 * Never `require()`s package code (that would execute untrusted code in the control plane);
 * it only searches source text for the identifier.
 */
export function verifyPackageSymbols(
  targetRoot: string,
  packageName: string,
  symbols: readonly string[],
  advisoryText: string,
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
    const pattern = wordPattern(leaf);
    const grounded = pattern.test(advisoryText) && sources.some((source) => pattern.test(source));
    (grounded ? verified : unverified).push(symbol);
  }
  return { verified, unverified };
}
