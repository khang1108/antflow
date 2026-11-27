import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { ValidationError } from '../core/errors';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';

const MAX_LOCKFILE_BYTES = 20 * 1024 * 1024;

const packageEntrySchema = z.object({ name: z.string().optional(), version: z.string().optional() });
interface LegacyDependency {
  version?: string;
  dependencies?: Record<string, LegacyDependency>;
}
const legacyDependencySchema: z.ZodType<LegacyDependency> = z.lazy(() =>
  z.object({
    version: z.string().optional(),
    dependencies: z.record(z.string(), legacyDependencySchema).optional(),
  }),
);

const lockfileSchema = z.object({
  lockfileVersion: z.number().int().optional(),
  packages: z.record(z.string(), packageEntrySchema).optional(),
  dependencies: z.record(z.string(), legacyDependencySchema).optional(),
});

function nameFromPackagePath(packagePath: string): string | null {
  const marker = 'node_modules/';
  const index = packagePath.lastIndexOf(marker);
  if (index === -1) return null;
  const name = packagePath.slice(index + marker.length);
  return name.length > 0 ? name : null;
}

/**
 * npm aliases (`"my-lodash": "npm:lodash@4.17.20"`) install the real package under another
 * folder name. v1 lockfiles record the version as `npm:<real>@<version>`; this splits it so the
 * real package name is what exposure checks see.
 */
function splitAliasVersion(name: string, version: string): { name: string; version: string } {
  const match = /^npm:((?:@[^/@]+\/)?[^@]+)@(.+)$/.exec(version);
  return match ? { name: match[1]!, version: match[2]! } : { name, version };
}

function addVersion(out: Map<string, string[]>, name: string, version: string): void {
  const existing = out.get(name);
  if (!existing) out.set(name, [version]);
  else if (!existing.includes(version)) existing.push(version);
}

function collectLegacy(
  deps: Record<string, LegacyDependency> | undefined,
  out: Map<string, string[]>,
): void {
  for (const [name, dep] of Object.entries(deps ?? {})) {
    if (dep.version) {
      const real = splitAliasVersion(name, dep.version);
      addVersion(out, real.name, real.version);
    }
    collectLegacy(dep.dependencies, out);
  }
}

/**
 * Reads an npm lockfile (v1, v2 or v3) and returns every resolved version per package name.
 * A package can resolve to several versions (nested node_modules), so all are returned:
 * an affected nested copy must never be hidden by a safe top-level one.
 */
export function readNpmLockfile(targetRoot: string, lockfilePath: string): Map<string, string[]> {
  const resolved = resolveContainedPath(targetRoot, lockfilePath, { mustExist: true });
  const raw = readFileSync(resolved, 'utf-8');
  if (Buffer.byteLength(raw) > MAX_LOCKFILE_BYTES) {
    throw new ValidationError(`Lockfile '${lockfilePath}' is too large`);
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ValidationError(`Lockfile '${lockfilePath}' is not valid JSON`);
  }
  const parsed = lockfileSchema.safeParse(json);
  if (!parsed.success) {
    throw new ValidationError(`Lockfile '${lockfilePath}' has an unexpected shape`);
  }

  const out = new Map<string, string[]>();
  if (parsed.data.packages) {
    for (const [packagePath, entry] of Object.entries(parsed.data.packages)) {
      // Only installed copies (paths under node_modules/) count; the root and workspace entries
      // describe the target itself. v2/v3 put the real name of an aliased install in `name`.
      const folderName = nameFromPackagePath(packagePath);
      if (folderName && entry.version) addVersion(out, entry.name ?? folderName, entry.version);
    }
  } else {
    collectLegacy(parsed.data.dependencies, out);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Other ecosystems (P4 T5). Each reader returns exact resolved versions only: a range or an
// unpinned requirement is never treated as a version.
// ---------------------------------------------------------------------------

export type LockfileEcosystem = 'npm' | 'pypi' | 'packagist' | 'maven';

export interface ParsedLockfile {
  ecosystem: LockfileEcosystem;
  versions: Map<string, string[]>;
}

function readBounded(targetRoot: string, lockfilePath: string): string {
  const resolved = resolveContainedPath(targetRoot, lockfilePath, { mustExist: true });
  const raw = readFileSync(resolved, 'utf-8');
  if (Buffer.byteLength(raw) > MAX_LOCKFILE_BYTES) throw new ValidationError(`Lockfile '${lockfilePath}' is too large`);
  return raw;
}

/** PEP 503 normalized name: OSV PyPI names compare case- and separator-insensitively. */
export function normalizePypiName(name: string): string {
  return name.trim().toLowerCase().replace(/[-_.]+/g, '-');
}

/** `poetry.lock`: every `[[package]]` table's `name` / `version`. */
export function parsePoetryLock(raw: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const block of raw.split(/^\[\[package\]\]\s*$/m).slice(1)) {
    const body = block.split(/^\[/m)[0] ?? '';
    const name = /^name\s*=\s*"([^"]+)"\s*$/m.exec(body)?.[1];
    const version = /^version\s*=\s*"([^"]+)"\s*$/m.exec(body)?.[1];
    if (name && version) addVersion(out, normalizePypiName(name), version);
  }
  return out;
}

/** `requirements.txt`: only exact pins (`name==1.2.3`, extras and markers allowed). */
export function parseRequirementsTxt(raw: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const line of raw.split(/\r?\n/)) {
    const spec = line.replace(/\s+#.*$/, '').split(';')[0]!.trim();
    if (!spec || spec.startsWith('#') || spec.startsWith('-')) continue;
    const match = /^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*===?\s*([A-Za-z0-9][A-Za-z0-9.+!_-]*)\s*$/.exec(spec);
    if (match) addVersion(out, normalizePypiName(match[1]!), match[2]!);
  }
  return out;
}

const composerLockSchema = z.object({
  packages: z.array(z.object({ name: z.string(), version: z.string() })).default([]),
  'packages-dev': z.array(z.object({ name: z.string(), version: z.string() })).default([]),
});

/** `composer.lock`: installed `packages` + `packages-dev`; a leading `v` is dropped. */
export function parseComposerLock(raw: string): Map<string, string[]> {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ValidationError('composer.lock is not valid JSON');
  }
  const parsed = composerLockSchema.safeParse(json);
  if (!parsed.success) throw new ValidationError('composer.lock has an unexpected shape');
  const out = new Map<string, string[]>();
  for (const entry of [...parsed.data.packages, ...parsed.data['packages-dev']]) {
    addVersion(out, entry.name.toLowerCase(), entry.version.replace(/^v(?=\d)/, ''));
  }
  return out;
}

/** `gradle.lockfile`: `group:artifact:version=configurations`. */
export function parseGradleLockfile(raw: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const line of raw.split(/\r?\n/)) {
    const match = /^([\w.-]+):([\w.-]+):([\w.+-]+)=/.exec(line.trim());
    if (match) addVersion(out, `${match[1]}:${match[2]}`, match[3]!);
  }
  return out;
}

/** `pom.xml`: dependencies with a literal `<version>` (property references are not resolved). */
export function parsePomXml(raw: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const dep of raw.match(/<dependency>[\s\S]*?<\/dependency>/g) ?? []) {
    const group = /<groupId>\s*([\w.-]+)\s*<\/groupId>/.exec(dep)?.[1];
    const artifact = /<artifactId>\s*([\w.-]+)\s*<\/artifactId>/.exec(dep)?.[1];
    const version = /<version>\s*([\w.+-]+)\s*<\/version>/.exec(dep)?.[1];
    if (group && artifact && version) addVersion(out, `${group}:${artifact}`, version);
  }
  return out;
}

/** Dispatches on the lockfile's file name; an unknown name is refused, never guessed. */
export function readLockfile(targetRoot: string, lockfilePath: string): ParsedLockfile {
  const base = lockfilePath.split('/').pop()?.toLowerCase() ?? '';
  if (base === 'package-lock.json' || base === 'npm-shrinkwrap.json') {
    return { ecosystem: 'npm', versions: readNpmLockfile(targetRoot, lockfilePath) };
  }
  if (base === 'poetry.lock') return { ecosystem: 'pypi', versions: parsePoetryLock(readBounded(targetRoot, lockfilePath)) };
  if (/^requirements[\w.-]*\.txt$/.test(base)) {
    return { ecosystem: 'pypi', versions: parseRequirementsTxt(readBounded(targetRoot, lockfilePath)) };
  }
  if (base === 'composer.lock') return { ecosystem: 'packagist', versions: parseComposerLock(readBounded(targetRoot, lockfilePath)) };
  if (base === 'gradle.lockfile') return { ecosystem: 'maven', versions: parseGradleLockfile(readBounded(targetRoot, lockfilePath)) };
  if (base === 'pom.xml') return { ecosystem: 'maven', versions: parsePomXml(readBounded(targetRoot, lockfilePath)) };
  throw new ValidationError(`Lockfile '${lockfilePath}' is not a supported format`);
}
