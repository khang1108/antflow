import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import { resolveContainedPath } from '../guardrails/pathContainment';

const MAX_LOCKFILE_BYTES = 20 * 1024 * 1024;

const packageEntrySchema = z.object({ version: z.string().optional() });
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
    if (dep.version) addVersion(out, name, dep.version);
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
      const name = nameFromPackagePath(packagePath);
      if (name && entry.version) addVersion(out, name, entry.version);
    }
  } else {
    collectLegacy(parsed.data.dependencies, out);
  }
  return out;
}
