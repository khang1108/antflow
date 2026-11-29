import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';

const MAX_LOCKFILE_BYTES = 20 * 1024 * 1024;
const MAX_IMPORTER_BFS_DEPTH = 10;

const packageEntrySchema = z.object({
  name: z.string().optional(),
  version: z.string().optional(),
  dev: z.boolean().optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  optionalDependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});

interface LegacyDependency {
  version?: string;
  dev?: boolean;
  requires?: Record<string, string>;
  dependencies?: Record<string, LegacyDependency>;
}
const legacyDependencySchema: z.ZodType<LegacyDependency> = z.lazy(() =>
  z.object({
    version: z.string().optional(),
    dev: z.boolean().optional(),
    requires: z.record(z.string(), z.string()).optional(),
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

function extractNpmAliasName(spec: string): string | null {
  const match = /^npm:((?:@[^/@]+\/)?[^@]+)@/.exec(spec.trim());
  return match ? match[1]! : null;
}

function addVersion(out: Map<string, string[]>, name: string, version: string): void {
  const existing = out.get(name);
  if (!existing) out.set(name, [version]);
  else if (!existing.includes(version)) existing.push(version);
}

function addEdge(adj: Map<string, string[]>, from: string, to: string): void {
  if (!from || !to || from === to) return;
  const list = adj.get(from);
  if (!list) adj.set(from, [to]);
  else if (!list.includes(to)) list.push(to);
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
// Other ecosystems (P4 T5) & dependency graph extraction (Contextual Watchdog v2).
// Each reader returns exact resolved versions only: a range or an unpinned
// requirement is never treated as a version.
// ---------------------------------------------------------------------------

export type LockfileEcosystem = 'npm' | 'pypi' | 'packagist' | 'maven';

export type DependencyScope = 'prod' | 'dev_only';

export interface ParsedLockfile {
  ecosystem: LockfileEcosystem;
  versions: Map<string, string[]>;
}

export interface LockfileGraph {
  ecosystem: LockfileEcosystem;
  versions: Map<string, string[]>;
  scopeByPackage: Map<string, DependencyScope>;
  directProdPackages: Set<string>;
  reverseDeps: Map<string, string[]>;
}

function readBounded(targetRoot: string, lockfilePath: string): string {
  const resolved = resolveContainedPath(targetRoot, lockfilePath, { mustExist: true });
  const raw = readFileSync(resolved, 'utf-8');
  if (Buffer.byteLength(raw) > MAX_LOCKFILE_BYTES) {
    throw new ValidationError(`Lockfile '${lockfilePath}' is too large`);
  }
  return raw;
}

/** PEP 503 normalized name: OSV PyPI names compare case- and separator-insensitively. */
export function normalizePypiName(name: string): string {
  return name.trim().toLowerCase().replace(/[-_.]+/g, '-');
}

function canonicalLookupKey(ecosystem: LockfileEcosystem, pkg: string): string {
  if (ecosystem === 'pypi') return normalizePypiName(pkg);
  if (ecosystem === 'packagist') return pkg.trim().toLowerCase();
  return pkg.trim();
}

function forwardReachableSet(
  seeds: ReadonlySet<string>,
  forwardDeps: ReadonlyMap<string, string[]>,
): Set<string> {
  const visited = new Set<string>(seeds);
  const queue = [...seeds];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of forwardDeps.get(cur) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

function buildScopeAndRoots(options: {
  versions: ReadonlyMap<string, string[]>;
  directProd: Set<string>;
  directDev: Set<string>;
  forwardDeps: ReadonlyMap<string, string[]>;
  reverseDeps: ReadonlyMap<string, string[]>;
  explicitDevPackages: ReadonlySet<string>;
  explicitNonDevPackages: ReadonlySet<string>;
  hasExplicitDirectDeclarations: boolean;
}): { scopeByPackage: Map<string, DependencyScope>; directProdPackages: Set<string> } {
  const {
    versions,
    directProd,
    directDev,
    forwardDeps,
    reverseDeps,
    explicitDevPackages,
    explicitNonDevPackages,
    hasExplicitDirectDeclarations,
  } = options;

  const directProdPackages = new Set<string>(directProd);

  if (!hasExplicitDirectDeclarations && directProdPackages.size === 0) {
    for (const pkg of versions.keys()) {
      const isExplicitDevOnly = explicitDevPackages.has(pkg) && !explicitNonDevPackages.has(pkg);
      if (isExplicitDevOnly) continue;
      if ((reverseDeps.get(pkg)?.length ?? 0) === 0) {
        directProdPackages.add(pkg);
      }
    }
  }

  const reachableFromProd = forwardReachableSet(directProdPackages, forwardDeps);
  const reachableFromDev = forwardReachableSet(directDev, forwardDeps);

  const scopeByPackage = new Map<string, DependencyScope>();
  for (const pkg of versions.keys()) {
    if (reachableFromProd.has(pkg)) {
      scopeByPackage.set(pkg, 'prod');
      continue;
    }
    const isExplicitDevOnly = explicitDevPackages.has(pkg) && !explicitNonDevPackages.has(pkg);
    if (isExplicitDevOnly) {
      scopeByPackage.set(pkg, 'dev_only');
      continue;
    }
    if (hasExplicitDirectDeclarations && reachableFromDev.has(pkg)) {
      scopeByPackage.set(pkg, 'dev_only');
      continue;
    }
    scopeByPackage.set(pkg, 'prod');
  }

  return { scopeByPackage, directProdPackages };
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
  }
  return trimmed;
}

function stripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]!;
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle && line[i - 1] !== '\\') {
      inDouble = !inDouble;
      continue;
    }
    if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]!))) {
      return line.slice(0, i);
    }
  }
  return line;
}

function splitTopLevelComma(raw: string): string[] {
  const out: string[] = [];
  let inSingle = false;
  let inDouble = false;
  let start = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && raw[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === ',' && !inSingle && !inDouble) {
      out.push(raw.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = raw.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

function splitKeyColonValue(content: string): { key: string; value: string } | null {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i]!;
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && content[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === ':' && !inSingle && !inDouble) {
      const next = content[i + 1];
      if (next === undefined || /\s/.test(next)) {
        return {
          key: unquote(content.slice(0, i)),
          value: content.slice(i + 1).trim(),
        };
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// npm lockfile graph
// ---------------------------------------------------------------------------

function parseNpmLockGraph(targetRoot: string, lockfilePath: string): LockfileGraph {
  const raw = readBounded(targetRoot, lockfilePath);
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

  const versions = new Map<string, string[]>();
  const directProd = new Set<string>();
  const directDev = new Set<string>();
  const forwardDeps = new Map<string, string[]>();
  const reverseDeps = new Map<string, string[]>();
  const explicitDevPackages = new Set<string>();
  const explicitNonDevPackages = new Set<string>();
  let hasExplicitDirectDeclarations = false;

  if (parsed.data.packages) {
    const pkgs = parsed.data.packages;
    const resolveDepRealName = (parentPkgPath: string, depKey: string): string => {
      const nestedEntry = pkgs[`${parentPkgPath}/node_modules/${depKey}`];
      if (nestedEntry?.name) return nestedEntry.name;
      const topEntry = pkgs[`node_modules/${depKey}`];
      if (topEntry?.name) return topEntry.name;
      return depKey;
    };

    for (const [packagePath, entry] of Object.entries(pkgs)) {
      const folderName = nameFromPackagePath(packagePath);
      if (!folderName) {
        if (entry.dependencies || entry.optionalDependencies || entry.devDependencies) {
          hasExplicitDirectDeclarations = true;
        }
        for (const depKey of Object.keys(entry.dependencies ?? {})) {
          directProd.add(resolveDepRealName(packagePath, depKey));
        }
        for (const depKey of Object.keys(entry.optionalDependencies ?? {})) {
          directProd.add(resolveDepRealName(packagePath, depKey));
        }
        for (const depKey of Object.keys(entry.devDependencies ?? {})) {
          directDev.add(resolveDepRealName(packagePath, depKey));
        }
        continue;
      }

      const realName = entry.name ?? folderName;
      if (entry.version) addVersion(versions, realName, entry.version);
      if (entry.dev === true) explicitDevPackages.add(realName);
      else explicitNonDevPackages.add(realName);

      for (const depKey of Object.keys(entry.dependencies ?? {})) {
        const depReal = resolveDepRealName(packagePath, depKey);
        addEdge(forwardDeps, realName, depReal);
        addEdge(reverseDeps, depReal, realName);
      }
      for (const depKey of Object.keys(entry.optionalDependencies ?? {})) {
        const depReal = resolveDepRealName(packagePath, depKey);
        addEdge(forwardDeps, realName, depReal);
        addEdge(reverseDeps, depReal, realName);
      }
    }
  } else if (parsed.data.dependencies) {
    const rootDeps = parsed.data.dependencies;
    if (Object.keys(rootDeps).length > 0) hasExplicitDirectDeclarations = true;

    const walk = (deps: Record<string, LegacyDependency> | undefined, isRootLevel: boolean) => {
      for (const [depKey, dep] of Object.entries(deps ?? {})) {
        const real = dep.version ? splitAliasVersion(depKey, dep.version) : { name: depKey, version: '' };
        if (real.version) addVersion(versions, real.name, real.version);
        if (dep.dev === true) explicitDevPackages.add(real.name);
        else explicitNonDevPackages.add(real.name);

        if (isRootLevel) {
          if (dep.dev === true) directDev.add(real.name);
          else directProd.add(real.name);
        }

        for (const reqKey of Object.keys(dep.requires ?? {})) {
          const nestedTarget = dep.dependencies?.[reqKey] ?? rootDeps[reqKey];
          const reqReal = nestedTarget?.version
            ? splitAliasVersion(reqKey, nestedTarget.version).name
            : reqKey;
          addEdge(forwardDeps, real.name, reqReal);
          addEdge(reverseDeps, reqReal, real.name);
        }
        for (const [childKey, childDep] of Object.entries(dep.dependencies ?? {})) {
          const childReal = childDep.version
            ? splitAliasVersion(childKey, childDep.version).name
            : childKey;
          addEdge(forwardDeps, real.name, childReal);
          addEdge(reverseDeps, childReal, real.name);
        }
        walk(dep.dependencies, false);
      }
    };
    walk(rootDeps, true);
  }

  const { scopeByPackage, directProdPackages } = buildScopeAndRoots({
    versions,
    directProd,
    directDev,
    forwardDeps,
    reverseDeps,
    explicitDevPackages,
    explicitNonDevPackages,
    hasExplicitDirectDeclarations,
  });

  return {
    ecosystem: 'npm',
    versions,
    scopeByPackage,
    directProdPackages,
    reverseDeps,
  };
}

// ---------------------------------------------------------------------------
// pnpm-lock.yaml
// ---------------------------------------------------------------------------

function stripPnpmPeerSuffix(raw: string): string {
  const parenIdx = raw.indexOf('(');
  return (parenIdx === -1 ? raw : raw.slice(0, parenIdx)).trim();
}

function parsePnpmPackageKey(rawKey: string): { name: string; version: string } | null {
  let s = stripPnpmPeerSuffix(unquote(rawKey));
  if (s.startsWith('/')) s = s.slice(1);
  if (!s || s.startsWith('link:') || s.startsWith('file:') || s.startsWith('workspace:')) {
    return null;
  }

  // v6/v9 format: `name@1.2.3`, `@scope/name@1.2.3`, `alias@npm:real@1.2.3`
  const v6Match = /^(.+?)@(\d[^(_]*)(?:_.*)?$/.exec(s);
  if (v6Match) {
    const rawName = v6Match[1]!;
    const version = v6Match[2]!;
    if (!rawName.includes('@npm:')) {
      if (rawName.startsWith('@') ? /^@[^/]+\/[^/]+$/.test(rawName) : !rawName.includes('/')) {
        return { name: rawName, version };
      }
    } else {
      const aliasTarget = rawName.slice(rawName.indexOf('@npm:') + 5);
      if (aliasTarget) return { name: aliasTarget, version };
    }
  }

  // v5 format: `/name/1.2.3` or `/@scope/name/1.2.3` or `/@scope/name/1.2.3_peer@1.0.0`
  const v5Match = /^((?:@[^/@]+\/)?[^@/]+)\/(\d[^(_]*)(?:_.*)?$/.exec(s);
  if (v5Match) {
    return { name: v5Match[1]!, version: v5Match[2]! };
  }

  return null;
}

function resolvePnpmDepTargetName(depKey: string, depValue: string): string {
  const cleanedVal = stripPnpmPeerSuffix(unquote(depValue));
  if (cleanedVal.startsWith('npm:')) {
    const aliasName = extractNpmAliasName(cleanedVal);
    if (aliasName) return aliasName;
  }
  const keyFromVal = parsePnpmPackageKey(cleanedVal);
  if (keyFromVal) return keyFromVal.name;
  return unquote(depKey);
}

function parseInlineFlowEntries(flowBody: string): Array<[string, string]> {
  const inner = flowBody.trim();
  if (!inner.startsWith('{') || !inner.endsWith('}')) return [];
  const inside = inner.slice(1, -1).trim();
  if (!inside) return [];
  const out: Array<[string, string]> = [];
  for (const part of splitTopLevelComma(inside)) {
    const kv = splitKeyColonValue(part);
    if (kv) out.push([kv.key, unquote(kv.value)]);
  }
  return out;
}

export function parsePnpmLockGraph(raw: string): LockfileGraph {
  const versions = new Map<string, string[]>();
  const directProd = new Set<string>();
  const directDev = new Set<string>();
  const forwardDeps = new Map<string, string[]>();
  const reverseDeps = new Map<string, string[]>();
  const explicitDevPackages = new Set<string>();
  const explicitNonDevPackages = new Set<string>();
  let hasExplicitDirectDeclarations = false;

  const lines = raw.split(/\r?\n/);
  let topSection: string | null = null;
  let importerDepSection: 'dependencies' | 'optionalDependencies' | 'devDependencies' | null = null;
  let importerDepIndent = -1;
  let currentDirectEntry: { key: string; indent: number; section: 'prod' | 'dev'; specifier?: string; version?: string } | null = null;

  let currentPkgName: string | null = null;
  let pkgEntryIndent = -1;
  let pkgSubSection: 'dependencies' | 'optionalDependencies' | 'other' | null = null;
  let pkgSubIndent = -1;

  const flushDirectEntry = () => {
    if (!currentDirectEntry) return;
    const ver = currentDirectEntry.version ?? '';
    if (ver.startsWith('link:') || ver.startsWith('workspace:')) {
      currentDirectEntry = null;
      return;
    }
    const specAlias = currentDirectEntry.specifier ? extractNpmAliasName(currentDirectEntry.specifier) : null;
    const verAlias = ver ? extractNpmAliasName(ver) : null;
    const realName = verAlias ?? specAlias ?? currentDirectEntry.key;
    if (currentDirectEntry.section === 'dev') directDev.add(realName);
    else directProd.add(realName);
    currentDirectEntry = null;
  };

  for (const rawLine of lines) {
    const cleanedLine = stripYamlComment(rawLine);
    if (!cleanedLine.trim()) continue;
    const indent = /^( *)/.exec(cleanedLine)![1]!.length;
    const content = cleanedLine.slice(indent).trim();

    if (indent === 0) {
      flushDirectEntry();
      importerDepSection = null;
      importerDepIndent = -1;
      currentPkgName = null;
      pkgEntryIndent = -1;
      pkgSubSection = null;
      pkgSubIndent = -1;

      const kv = splitKeyColonValue(content);
      topSection = kv ? kv.key : null;
      if (topSection === 'dependencies' || topSection === 'optionalDependencies' || topSection === 'devDependencies') {
        hasExplicitDirectDeclarations = true;
        importerDepSection = topSection;
        importerDepIndent = 0;
      }
      continue;
    }

    if (topSection === 'importers' || topSection === 'dependencies' || topSection === 'optionalDependencies' || topSection === 'devDependencies') {
      if (currentDirectEntry && indent <= currentDirectEntry.indent) {
        flushDirectEntry();
      }
      if (importerDepSection && indent <= importerDepIndent && topSection === 'importers') {
        importerDepSection = null;
        importerDepIndent = -1;
      }

      const kv = splitKeyColonValue(content);
      if (!kv) continue;

      if (topSection === 'importers' && (kv.key === 'dependencies' || kv.key === 'optionalDependencies' || kv.key === 'devDependencies')) {
        hasExplicitDirectDeclarations = true;
        importerDepSection = kv.key;
        importerDepIndent = indent;
        if (kv.value.startsWith('{')) {
          const isDev = kv.key === 'devDependencies';
          for (const [depK, depV] of parseInlineFlowEntries(kv.value)) {
            if (depV.startsWith('link:') || depV.startsWith('workspace:')) continue;
            const realName = extractNpmAliasName(depV) ?? depK;
            if (isDev) directDev.add(realName);
            else directProd.add(realName);
          }
          importerDepSection = null;
        }
        continue;
      }

      if (importerDepSection && indent > importerDepIndent) {
        if (currentDirectEntry && indent > currentDirectEntry.indent) {
          if (kv.key === 'specifier') currentDirectEntry.specifier = unquote(kv.value);
          else if (kv.key === 'version') currentDirectEntry.version = unquote(kv.value);
          continue;
        }

        const sectionKind = importerDepSection === 'devDependencies' ? 'dev' : 'prod';
        if (!kv.value) {
          currentDirectEntry = { key: kv.key, indent, section: sectionKind };
        } else if (kv.value.startsWith('{')) {
          const flow = Object.fromEntries(parseInlineFlowEntries(kv.value));
          currentDirectEntry = {
            key: kv.key,
            indent,
            section: sectionKind,
            specifier: flow.specifier,
            version: flow.version,
          };
          flushDirectEntry();
        } else {
          currentDirectEntry = { key: kv.key, indent, section: sectionKind, version: unquote(kv.value) };
          flushDirectEntry();
        }
      }
      continue;
    }

    if (topSection === 'packages' || topSection === 'snapshots') {
      if (pkgEntryIndent !== -1 && indent <= pkgEntryIndent) {
        currentPkgName = null;
        pkgSubSection = null;
        pkgSubIndent = -1;
      }

      const kv = splitKeyColonValue(content);
      if (!kv) continue;

      if (pkgEntryIndent === -1 || indent === pkgEntryIndent) {
        pkgEntryIndent = indent;
        const parsedPkg = parsePnpmPackageKey(kv.key);
        if (!parsedPkg) {
          currentPkgName = null;
          continue;
        }
        currentPkgName = parsedPkg.name;
        pkgSubSection = null;
        pkgSubIndent = -1;
        addVersion(versions, parsedPkg.name, parsedPkg.version);
        if (kv.value.startsWith('{')) {
          for (const [fk, fv] of parseInlineFlowEntries(kv.value)) {
            if (fk === 'dev' && fv === 'true') explicitDevPackages.add(currentPkgName);
            else if (fk === 'dev' && fv === 'false') explicitNonDevPackages.add(currentPkgName);
          }
        }
        continue;
      }

      if (currentPkgName === null) continue;

      if (pkgSubSection && indent <= pkgSubIndent) {
        pkgSubSection = null;
        pkgSubIndent = -1;
      }

      if ((pkgSubSection === 'dependencies' || pkgSubSection === 'optionalDependencies') && indent > pkgSubIndent) {
        const depReal = resolvePnpmDepTargetName(kv.key, kv.value);
        addEdge(forwardDeps, currentPkgName, depReal);
        addEdge(reverseDeps, depReal, currentPkgName);
        continue;
      }

      if (indent > pkgEntryIndent && pkgSubSection === null) {
        if (kv.key === 'dev') {
          if (kv.value === 'true') explicitDevPackages.add(currentPkgName);
          else if (kv.value === 'false') explicitNonDevPackages.add(currentPkgName);
        } else if (kv.key === 'dependencies' || kv.key === 'optionalDependencies') {
          if (kv.value.startsWith('{')) {
            for (const [depK, depV] of parseInlineFlowEntries(kv.value)) {
              const depReal = resolvePnpmDepTargetName(depK, depV);
              addEdge(forwardDeps, currentPkgName, depReal);
              addEdge(reverseDeps, depReal, currentPkgName);
            }
          } else {
            pkgSubSection = kv.key;
            pkgSubIndent = indent;
          }
        } else if (!kv.value) {
          pkgSubSection = 'other';
          pkgSubIndent = indent;
        }
      }
    }
  }
  flushDirectEntry();

  // For any package not explicitly marked `dev: true`, track it as non-dev unless importers mark it dev.
  for (const pkg of versions.keys()) {
    if (!explicitDevPackages.has(pkg)) explicitNonDevPackages.add(pkg);
  }

  const { scopeByPackage, directProdPackages } = buildScopeAndRoots({
    versions,
    directProd,
    directDev,
    forwardDeps,
    reverseDeps,
    explicitDevPackages,
    explicitNonDevPackages,
    hasExplicitDirectDeclarations,
  });

  return {
    ecosystem: 'npm',
    versions,
    scopeByPackage,
    directProdPackages,
    reverseDeps,
  };
}

// ---------------------------------------------------------------------------
// yarn.lock (Yarn v1 classic & Yarn Berry v2+)
// ---------------------------------------------------------------------------

function extractYarnSelectorName(rawSelector: string): { name: string; isWorkspace: boolean } | null {
  const sel = unquote(rawSelector);
  const atIdx = sel.indexOf('@', 1);
  if (atIdx <= 0) return null;
  const rawName = sel.slice(0, atIdx);
  const spec = sel.slice(atIdx + 1);
  if (spec.startsWith('workspace:')) {
    return { name: rawName, isWorkspace: true };
  }
  if (spec.startsWith('npm:')) {
    const afterNpm = spec.slice(4);
    const innerAt = afterNpm.indexOf('@', 1);
    if (innerAt > 0) {
      return { name: afterNpm.slice(0, innerAt), isWorkspace: false };
    }
  }
  return { name: rawName, isWorkspace: false };
}

function parseYarnDepLine(trimmed: string): { depName: string; spec: string } | null {
  const v2 = /^("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s:]+)\s*:\s*(.+)$/.exec(trimmed);
  if (v2) {
    return { depName: unquote(v2[1]!), spec: unquote(v2[2]!) };
  }
  const v1 = /^("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+)\s+(.+)$/.exec(trimmed);
  if (v1) {
    return { depName: unquote(v1[1]!), spec: unquote(v1[2]!) };
  }
  return null;
}

function resolveYarnDepName(depName: string, spec: string): string {
  if (spec.startsWith('npm:')) {
    const afterNpm = spec.slice(4);
    const innerAt = afterNpm.indexOf('@', 1);
    if (innerAt > 0) return afterNpm.slice(0, innerAt);
  }
  return depName;
}

function readSiblingPackageJson(
  targetRoot: string,
  lockfilePath: string,
): { prod: Set<string>; dev: Set<string> } | null {
  const slashIdx = lockfilePath.lastIndexOf('/');
  const siblingRel = slashIdx === -1 ? 'package.json' : `${lockfilePath.slice(0, slashIdx)}/package.json`;
  try {
    const resolved = resolveContainedPath(targetRoot, siblingRel, { mustExist: false });
    if (!existsSync(resolved)) return null;
    const raw = readFileSync(resolved, 'utf-8');
    if (Buffer.byteLength(raw) > MAX_LOCKFILE_BYTES) return null;
    const parsed = JSON.parse(raw) as {
      dependencies?: Record<string, unknown>;
      optionalDependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };
    if (!parsed || typeof parsed !== 'object') return null;

    const hasDeclared =
      (parsed.dependencies && typeof parsed.dependencies === 'object') ||
      (parsed.optionalDependencies && typeof parsed.optionalDependencies === 'object') ||
      (parsed.devDependencies && typeof parsed.devDependencies === 'object');
    if (!hasDeclared) return null;

    const prod = new Set<string>();
    const dev = new Set<string>();
    const addMap = (rec: Record<string, unknown> | undefined, target: Set<string>) => {
      if (!rec || typeof rec !== 'object') return;
      for (const [k, v] of Object.entries(rec)) {
        const alias = typeof v === 'string' && v.startsWith('npm:') ? resolveYarnDepName(k, v) : k;
        target.add(alias);
      }
    };
    addMap(parsed.dependencies, prod);
    addMap(parsed.optionalDependencies, prod);
    addMap(parsed.devDependencies, dev);
    return { prod, dev };
  } catch {
    return null;
  }
}

export function parseYarnLockGraph(
  raw: string,
  targetRoot?: string,
  lockfilePath?: string,
): LockfileGraph {
  const versions = new Map<string, string[]>();
  const forwardDeps = new Map<string, string[]>();
  const reverseDeps = new Map<string, string[]>();
  const workspaceDirectProd = new Set<string>();

  interface YarnBlock {
    name: string;
    isWorkspace: boolean;
    version: string | null;
    deps: string[];
  }

  const blocks: YarnBlock[] = [];
  let current: YarnBlock | null = null;
  let skipMetadata = false;
  let subSection: 'deps' | 'other' | null = null;
  let subIndent = -1;

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const indent = /^( *)/.exec(rawLine)![1]!.length;

    if (indent === 0) {
      if (current) blocks.push(current);
      current = null;
      subSection = null;
      subIndent = -1;
      skipMetadata = trimmed === '__metadata:';
      if (skipMetadata) continue;

      const headerNoColon = trimmed.endsWith(':') ? trimmed.slice(0, -1) : trimmed;
      const firstSelector = splitTopLevelComma(headerNoColon)[0];
      if (!firstSelector) continue;
      const parsedSel = extractYarnSelectorName(firstSelector);
      if (!parsedSel) continue;
      current = {
        name: parsedSel.name,
        isWorkspace: parsedSel.isWorkspace,
        version: null,
        deps: [],
      };
      continue;
    }

    if (skipMetadata || !current) continue;

    if (subSection && indent <= subIndent) {
      subSection = null;
      subIndent = -1;
    }

    if (subSection === 'deps' && indent > subIndent) {
      const depParsed = parseYarnDepLine(trimmed);
      if (depParsed) {
        current.deps.push(resolveYarnDepName(depParsed.depName, depParsed.spec));
      }
      continue;
    }

    if (trimmed === 'dependencies:' || trimmed === 'optionalDependencies:') {
      subSection = 'deps';
      subIndent = indent;
      continue;
    }
    if (trimmed.endsWith(':')) {
      subSection = 'other';
      subIndent = indent;
      continue;
    }

    const verMatch = /^version(?::|\s+)\s*(.+)$/.exec(trimmed);
    if (verMatch) {
      current.version = unquote(verMatch[1]!);
      continue;
    }

    const resMatch = /^resolution(?::|\s+)\s*(.+)$/.exec(trimmed);
    if (resMatch) {
      const parsedRes = extractYarnSelectorName(resMatch[1]!);
      if (parsedRes) {
        current.name = parsedRes.name;
        if (parsedRes.isWorkspace) current.isWorkspace = true;
      }
    }
  }
  if (current) blocks.push(current);

  for (const block of blocks) {
    if (block.isWorkspace) {
      for (const d of block.deps) workspaceDirectProd.add(d);
      continue;
    }
    if (block.version) addVersion(versions, block.name, block.version);
    for (const dep of block.deps) {
      addEdge(forwardDeps, block.name, dep);
      addEdge(reverseDeps, dep, block.name);
    }
  }

  const siblingPkg =
    targetRoot && lockfilePath ? readSiblingPackageJson(targetRoot, lockfilePath) : null;
  const directProd = new Set<string>(siblingPkg ? siblingPkg.prod : workspaceDirectProd);
  const directDev = new Set<string>(siblingPkg ? siblingPkg.dev : []);
  const hasExplicitDirectDeclarations = siblingPkg !== null || workspaceDirectProd.size > 0;

  const { scopeByPackage, directProdPackages } = buildScopeAndRoots({
    versions,
    directProd,
    directDev,
    forwardDeps,
    reverseDeps,
    explicitDevPackages: new Set(),
    explicitNonDevPackages: new Set(versions.keys()),
    hasExplicitDirectDeclarations,
  });

  return {
    ecosystem: 'npm',
    versions,
    scopeByPackage,
    directProdPackages,
    reverseDeps,
  };
}

// ---------------------------------------------------------------------------
// PyPI: uv.lock, Pipfile.lock, poetry.lock, requirements.txt
// ---------------------------------------------------------------------------

function extractTomlInlineNames(sectionText: string): string[] {
  const names: string[] = [];
  for (const m of sectionText.matchAll(/\bname\s*=\s*"([^"]+)"/g)) {
    names.push(normalizePypiName(m[1]!));
  }
  return names;
}

function extractTomlArrayBlock(text: string, key: string): string {
  const startRe = new RegExp(`^${key}\\s*=\\s*\\[`, 'm');
  const startMatch = startRe.exec(text);
  if (!startMatch) return '';
  let depth = 0;
  for (let i = startMatch.index + startMatch[0].length - 1; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return text.slice(startMatch.index, i + 1);
    }
  }
  return text.slice(startMatch.index);
}

export function parseUvLockGraph(raw: string): LockfileGraph {
  const versions = new Map<string, string[]>();
  const directProd = new Set<string>();
  const directDev = new Set<string>();
  const forwardDeps = new Map<string, string[]>();
  const reverseDeps = new Map<string, string[]>();
  let hasExplicitDirectDeclarations = false;

  for (const block of raw.split(/^\[\[package\]\]\s*$/m).slice(1)) {
    const sections = block.split(/^(?=\[[^\]]+\]\s*$)/m);
    const header = sections[0] ?? '';
    const rawName = /^name\s*=\s*"([^"]+)"\s*$/m.exec(header)?.[1];
    const version = /^version\s*=\s*"([^"]+)"\s*$/m.exec(header)?.[1];
    if (!rawName) continue;
    const pkgName = normalizePypiName(rawName);

    const isLocalRoot =
      /^source\s*=\s*\{\s*(?:virtual|editable)\s*=/m.test(header) ||
      sections.some((s) => /^\[package\.source\]\s*$/m.test(s) && /^(?:virtual|editable)\s*=/m.test(s));

    const prodDepsBlock = extractTomlArrayBlock(header, 'dependencies');
    const prodDeps = extractTomlInlineNames(prodDepsBlock);

    const devDeps: string[] = [];
    let hasDevSubtable = false;
    for (const sub of sections.slice(1)) {
      if (
        /^\[package\.(?:dev-dependencies|dependency-groups)(?:\.[^\]]+)?\]\s*$/m.test(sub) ||
        /^\[package\.metadata\.requires-dev\]\s*$/m.test(sub)
      ) {
        hasDevSubtable = true;
        devDeps.push(...extractTomlInlineNames(sub));
      } else if (/^\[package\.metadata\]\s*$/m.test(sub)) {
        const reqDev = extractTomlArrayBlock(sub, 'requires-dev');
        if (reqDev) {
          hasDevSubtable = true;
          devDeps.push(...extractTomlInlineNames(reqDev));
        }
      }
    }

    if (isLocalRoot || hasDevSubtable) {
      hasExplicitDirectDeclarations = true;
      for (const dep of prodDeps) directProd.add(dep);
      for (const dep of devDeps) directDev.add(dep);
    }

    if (!isLocalRoot && version) {
      addVersion(versions, pkgName, version);
      for (const dep of prodDeps) {
        addEdge(forwardDeps, pkgName, dep);
        addEdge(reverseDeps, dep, pkgName);
      }
    }
  }

  const { scopeByPackage, directProdPackages } = buildScopeAndRoots({
    versions,
    directProd,
    directDev,
    forwardDeps,
    reverseDeps,
    explicitDevPackages: new Set(),
    explicitNonDevPackages: new Set(versions.keys()),
    hasExplicitDirectDeclarations,
  });

  return {
    ecosystem: 'pypi',
    versions,
    scopeByPackage,
    directProdPackages,
    reverseDeps,
  };
}

const pipfileEntrySchema = z.object({
  version: z.string().optional(),
});
const pipfileLockSchema = z.object({
  default: z.record(z.string(), pipfileEntrySchema).optional(),
  develop: z.record(z.string(), pipfileEntrySchema).optional(),
});

export function parsePipfileLockGraph(raw: string): LockfileGraph {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ValidationError('Pipfile.lock is not valid JSON');
  }
  const parsed = pipfileLockSchema.safeParse(json);
  if (!parsed.success) {
    throw new ValidationError('Pipfile.lock has an unexpected shape');
  }

  const versions = new Map<string, string[]>();
  const directProd = new Set<string>();
  const directDev = new Set<string>();
  const explicitDevPackages = new Set<string>();
  const explicitNonDevPackages = new Set<string>();

  const extractPin = (rawVer: string | undefined): string | null => {
    if (!rawVer) return null;
    const match = /^===?\s*([A-Za-z0-9][A-Za-z0-9.+!_-]*)\s*$/.exec(rawVer.trim());
    return match ? match[1]! : null;
  };

  for (const [name, entry] of Object.entries(parsed.data.default ?? {})) {
    const ver = extractPin(entry.version);
    const norm = normalizePypiName(name);
    if (ver) addVersion(versions, norm, ver);
    directProd.add(norm);
    explicitNonDevPackages.add(norm);
  }
  for (const [name, entry] of Object.entries(parsed.data.develop ?? {})) {
    const ver = extractPin(entry.version);
    const norm = normalizePypiName(name);
    if (ver) addVersion(versions, norm, ver);
    directDev.add(norm);
    explicitDevPackages.add(norm);
  }

  const { scopeByPackage, directProdPackages } = buildScopeAndRoots({
    versions,
    directProd,
    directDev,
    forwardDeps: new Map(),
    reverseDeps: new Map(),
    explicitDevPackages,
    explicitNonDevPackages,
    hasExplicitDirectDeclarations: true,
  });

  return {
    ecosystem: 'pypi',
    versions,
    scopeByPackage,
    directProdPackages,
    reverseDeps: new Map(),
  };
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

function parsePoetryLockGraph(raw: string): LockfileGraph {
  const versions = new Map<string, string[]>();
  const forwardDeps = new Map<string, string[]>();
  const reverseDeps = new Map<string, string[]>();
  const explicitDevPackages = new Set<string>();
  const explicitNonDevPackages = new Set<string>();

  for (const block of raw.split(/^\[\[package\]\]\s*$/m).slice(1)) {
    const sections = block.split(/^(?=\[[^\]]+\]\s*$)/m);
    const body = sections[0] ?? '';
    const name = /^name\s*=\s*"([^"]+)"\s*$/m.exec(body)?.[1];
    const version = /^version\s*=\s*"([^"]+)"\s*$/m.exec(body)?.[1];
    if (!name || !version) continue;

    const norm = normalizePypiName(name);
    addVersion(versions, norm, version);

    const category = /^category\s*=\s*"([^"]+)"\s*$/m.exec(body)?.[1]?.toLowerCase();
    const groupsRaw = /^groups\s*=\s*\[([^\]]*)\]/m.exec(body)?.[1];
    const groups = groupsRaw
      ? groupsRaw
          .split(',')
          .map((g) => unquote(g).toLowerCase())
          .filter(Boolean)
      : null;

    const isDevBlock =
      category === 'dev' ||
      (groups !== null && groups.length > 0 && groups.includes('dev') && !groups.includes('main'));

    if (isDevBlock) explicitDevPackages.add(norm);
    else explicitNonDevPackages.add(norm);

    for (const sub of sections.slice(1)) {
      if (!/^\[package\.dependencies\]\s*$/m.test(sub)) continue;
      for (const line of sub.split(/\r?\n/).slice(1)) {
        const depMatch = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(line.trim());
        if (!depMatch) continue;
        const depNorm = normalizePypiName(depMatch[1]!);
        addEdge(forwardDeps, norm, depNorm);
        addEdge(reverseDeps, depNorm, norm);
      }
    }
  }

  const { scopeByPackage, directProdPackages } = buildScopeAndRoots({
    versions,
    directProd: new Set(),
    directDev: new Set(),
    forwardDeps,
    reverseDeps,
    explicitDevPackages,
    explicitNonDevPackages,
    hasExplicitDirectDeclarations: false,
  });

  return {
    ecosystem: 'pypi',
    versions,
    scopeByPackage,
    directProdPackages,
    reverseDeps,
  };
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

const composerEntrySchema = z.object({
  name: z.string(),
  version: z.string(),
  require: z.record(z.string(), z.string()).optional(),
});

const composerLockSchema = z.object({
  packages: z.array(composerEntrySchema).default([]),
  'packages-dev': z.array(composerEntrySchema).default([]),
});

/** `composer.lock`: installed `packages` + `packages-dev`; a leading `v` is dropped. */
export function parseComposerLock(raw: string): Map<string, string[]> {
  return parseComposerLockGraph(raw).versions;
}

function parseComposerLockGraph(raw: string): LockfileGraph {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ValidationError('composer.lock is not valid JSON');
  }
  const parsed = composerLockSchema.safeParse(json);
  if (!parsed.success) throw new ValidationError('composer.lock has an unexpected shape');

  const versions = new Map<string, string[]>();
  const forwardDeps = new Map<string, string[]>();
  const reverseDeps = new Map<string, string[]>();
  const explicitDevPackages = new Set<string>();
  const explicitNonDevPackages = new Set<string>();

  const recordEntries = (entries: z.infer<typeof composerEntrySchema>[], isDev: boolean) => {
    for (const entry of entries) {
      const name = entry.name.toLowerCase();
      addVersion(versions, name, entry.version.replace(/^v(?=\d)/, ''));
      if (isDev) explicitDevPackages.add(name);
      else explicitNonDevPackages.add(name);
      for (const reqName of Object.keys(entry.require ?? {})) {
        if (!reqName.includes('/')) continue;
        const depLower = reqName.toLowerCase();
        addEdge(forwardDeps, name, depLower);
        addEdge(reverseDeps, depLower, name);
      }
    }
  };

  recordEntries(parsed.data.packages, false);
  recordEntries(parsed.data['packages-dev'], true);

  const { scopeByPackage, directProdPackages } = buildScopeAndRoots({
    versions,
    directProd: new Set(),
    directDev: new Set(),
    forwardDeps,
    reverseDeps,
    explicitDevPackages,
    explicitNonDevPackages,
    hasExplicitDirectDeclarations: false,
  });

  return {
    ecosystem: 'packagist',
    versions,
    scopeByPackage,
    directProdPackages,
    reverseDeps,
  };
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

function flatProdGraph(ecosystem: LockfileEcosystem, versions: Map<string, string[]>): LockfileGraph {
  const scopeByPackage = new Map<string, DependencyScope>();
  const directProdPackages = new Set<string>();
  for (const pkg of versions.keys()) {
    scopeByPackage.set(pkg, 'prod');
    directProdPackages.add(pkg);
  }
  return {
    ecosystem,
    versions,
    scopeByPackage,
    directProdPackages,
    reverseDeps: new Map(),
  };
}

/** Reads a supported lockfile and returns versions, prod/dev scope, direct prod roots, and reverse dependency edges. */
export function readLockfileGraph(targetRoot: string, lockfilePath: string): LockfileGraph {
  const base = lockfilePath.split('/').pop()?.toLowerCase() ?? '';
  if (base === 'package-lock.json' || base === 'npm-shrinkwrap.json') {
    return parseNpmLockGraph(targetRoot, lockfilePath);
  }
  if (base === 'pnpm-lock.yaml') {
    return parsePnpmLockGraph(readBounded(targetRoot, lockfilePath));
  }
  if (base === 'yarn.lock') {
    return parseYarnLockGraph(readBounded(targetRoot, lockfilePath), targetRoot, lockfilePath);
  }
  if (base === 'uv.lock') {
    return parseUvLockGraph(readBounded(targetRoot, lockfilePath));
  }
  if (base === 'pipfile.lock') {
    return parsePipfileLockGraph(readBounded(targetRoot, lockfilePath));
  }
  if (base === 'poetry.lock') {
    return parsePoetryLockGraph(readBounded(targetRoot, lockfilePath));
  }
  if (/^requirements[\w.-]*\.txt$/.test(base)) {
    return flatProdGraph('pypi', parseRequirementsTxt(readBounded(targetRoot, lockfilePath)));
  }
  if (base === 'composer.lock') {
    return parseComposerLockGraph(readBounded(targetRoot, lockfilePath));
  }
  if (base === 'gradle.lockfile') {
    return flatProdGraph('maven', parseGradleLockfile(readBounded(targetRoot, lockfilePath)));
  }
  if (base === 'pom.xml') {
    return flatProdGraph('maven', parsePomXml(readBounded(targetRoot, lockfilePath)));
  }
  throw new ValidationError(`Lockfile '${lockfilePath}' is not a supported format`);
}

/** Bounded BFS over `reverseDeps` from `targetPkg` up to `directProdPackages` (max depth 10, cycle-safe). */
export function traceDirectImporters(graph: LockfileGraph, targetPkg: string): string[] {
  const start = canonicalLookupKey(graph.ecosystem, targetPkg);
  if (!start) return [];

  const importers = new Set<string>();
  const visited = new Set<string>([start]);
  const queue: Array<{ pkg: string; depth: number }> = [{ pkg: start, depth: 0 }];

  while (queue.length > 0) {
    const { pkg, depth } = queue.shift()!;
    if (depth >= MAX_IMPORTER_BFS_DEPTH) continue;
    for (const parent of graph.reverseDeps.get(pkg) ?? []) {
      if (visited.has(parent)) continue;
      visited.add(parent);
      if (graph.directProdPackages.has(parent)) {
        importers.add(parent);
      }
      queue.push({ pkg: parent, depth: depth + 1 });
    }
  }

  return [...importers].sort();
}

/** Dispatches on the lockfile's file name; an unknown name is refused, never guessed. */
export function readLockfile(targetRoot: string, lockfilePath: string): ParsedLockfile {
  const graph = readLockfileGraph(targetRoot, lockfilePath);
  return { ecosystem: graph.ecosystem, versions: graph.versions };
}
