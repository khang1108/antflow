import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import semver from 'semver';
import { ValidationError } from '../../../core/errors';
import type { AdvisoryDigest } from '../../../engine/contracts/incident';
import type { TargetManifest } from '../../../engine/contracts/types';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { buildSafeChildEnv, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { CandidateWorkspace } from '../arbiter/engagementLoop';

/**
 * Deterministic dependency upgrade (T7, spec v6.0 §3.5 step 2).
 *
 * When a CVE targets a direct npm dependency and the target declares an `offlinePackageCache` with
 * a safe same-major tarball, the harness upgrades it before Blue runs (0 LLM tokens for patching).
 *
 * The upgrade is done on the host, the same way the bad-patch bench installs its offline tarballs:
 * the tarball is extracted to a scratch dir and checked (name + version), its sha512 becomes the
 * lockfile `integrity`, `package.json` / `package-lock.json` are rewritten with only
 * version/resolved/integrity changes (a clean `stateless` bump for ChangeClassifier), and the
 * package is copied into `node_modules/`. `npm install` inside the sandbox is not used: the
 * sandbox runs as uid 65534 on a read-only rootfs, so it cannot write the host-owned worktree.
 *
 * `node_modules/` is gitignored, so `git reset` never restores it. Every non-success path (and every
 * later worktree reset, via `syncPackageToLockfile`) puts `node_modules/<pkg>` back to exactly what
 * the committed lockfile pins, so gates always grade the committed manifests.
 */

export interface OfflineUpgradeSelection {
  tarballName: string;
  toVersion: string;
}

export type DependencyUpgradeAttemptResult =
  | { applied: true; commitSha: string; diffSha256: string; fromVersion: string; toVersion: string }
  | { applied: false; reason: string };

const DEP_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;
const NPM_PACKAGE_NAME_REGEX = /^(?:@[a-z0-9][a-z0-9._~-]{0,99}\/)?[a-z0-9][a-z0-9._~-]{0,99}$/;
const NPM_REGISTRY = 'https://registry.npmjs.org';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `npm pack` file-name prefix: `@scope/pkg` -> `scope-pkg`. */
function normalizeTarballPrefix(packageName: string): string {
  return packageName.startsWith('@') ? packageName.slice(1).replace(/\//g, '-') : packageName;
}

function assertNpmPackageName(packageName: string): void {
  if (!NPM_PACKAGE_NAME_REGEX.test(packageName)) {
    throw new ValidationError(`Invalid npm package name '${packageName.slice(0, 120)}'`);
  }
}

/**
 * Picks the smallest stable (non-prerelease) semver tarball in `offlineCacheDir` with the same
 * major as `currentVersion` that is outside every `affectedRanges` entry and >= at least one
 * `fixedVersions` entry. Fails closed (null) when neither a fixed version nor any affected range
 * parses — "safe" must be provable from the advisory, never assumed.
 */
export function selectOfflineUpgradeTarball(input: {
  offlineCacheDir: string;
  packageName: string;
  currentVersion: string;
  affectedRanges: readonly string[];
  fixedVersions: readonly string[];
}): OfflineUpgradeSelection | null {
  if (!existsSync(input.offlineCacheDir)) return null;

  const current = semver.parse(input.currentVersion) ?? semver.coerce(input.currentVersion);
  if (!current) return null;

  const parsedFixed = input.fixedVersions
    .map((fv) => semver.parse(fv))
    .filter((v): v is semver.SemVer => v !== null);
  const validRanges = input.affectedRanges.filter((range) => semver.validRange(range) !== null);
  if (parsedFixed.length === 0 && validRanges.length === 0) return null;

  const prefix = normalizeTarballPrefix(input.packageName);
  const pattern = new RegExp(`^${escapeRegex(prefix)}-(\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?)\\.tgz$`);

  const candidates: Array<{ tarballName: string; parsed: semver.SemVer }> = [];
  for (const entry of readdirSync(input.offlineCacheDir)) {
    const match = pattern.exec(entry);
    if (!match?.[1]) continue;
    const parsed = semver.parse(match[1]);
    if (!parsed) continue;
    if (parsed.prerelease.length > 0) continue;
    if (parsed.major !== current.major) continue;
    if (semver.lte(parsed, current)) continue;
    if (validRanges.some((range) => semver.satisfies(parsed, range, { includePrerelease: true }))) continue;
    if (parsedFixed.length > 0 && !parsedFixed.some((fixed) => semver.gte(parsed, fixed))) continue;
    candidates.push({ tarballName: entry, parsed });
  }

  candidates.sort((a, b) => semver.compare(a.parsed, b.parsed));
  const best = candidates[0];
  return best ? { tarballName: best.tarballName, toVersion: best.parsed.version } : null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJsonRecord(file: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf-8')) as unknown;
    return isPlainRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readPackageVersion(packageDir: string): string | null {
  const pkg = readJsonRecord(path.join(packageDir, 'package.json'));
  return pkg && typeof pkg.version === 'string' ? pkg.version : null;
}

function registryTarballUrl(packageName: string, version: string): string {
  const base = packageName.startsWith('@') ? packageName.split('/')[1] ?? packageName : packageName;
  return `${NPM_REGISTRY}/${packageName}/-/${base}-${version}.tgz`;
}

/**
 * Rewrites the lockfile: root dependency spec + every `node_modules/<pkg>` entry's
 * version/resolved/integrity, nothing else (ChangeClassifier's strict lockfile allowlist).
 */
function rewriteNpmLockfile(
  beforeRaw: string,
  packageName: string,
  toVersion: string,
  integrity: string,
): string | null {
  try {
    const lock = JSON.parse(beforeRaw) as unknown;
    if (!isPlainRecord(lock)) return null;

    if (isPlainRecord(lock.packages)) {
      const rootEntry = lock.packages[''];
      if (isPlainRecord(rootEntry)) {
        for (const section of DEP_SECTIONS) {
          const map = rootEntry[section];
          if (isPlainRecord(map) && typeof map[packageName] === 'string') map[packageName] = toVersion;
        }
      }
      for (const [key, entry] of Object.entries(lock.packages)) {
        if (key !== `node_modules/${packageName}` && !key.endsWith(`/node_modules/${packageName}`)) continue;
        if (!isPlainRecord(entry)) continue;
        if (typeof entry.version === 'string') entry.version = toVersion;
        if (typeof entry.integrity === 'string') entry.integrity = integrity;
        if (typeof entry.resolved === 'string') entry.resolved = registryTarballUrl(packageName, toVersion);
      }
    }

    const updateV1Tree = (deps: unknown): void => {
      if (!isPlainRecord(deps)) return;
      for (const [name, node] of Object.entries(deps)) {
        if (!isPlainRecord(node)) continue;
        if (name === packageName) {
          if (typeof node.version === 'string') node.version = toVersion;
          if (typeof node.integrity === 'string') node.integrity = integrity;
          if (typeof node.resolved === 'string') node.resolved = registryTarballUrl(packageName, toVersion);
        }
        updateV1Tree(node.dependencies);
      }
    };
    updateV1Tree(lock.dependencies);

    return `${JSON.stringify(lock, null, 2)}\n`;
  } catch {
    return null;
  }
}

/** The version + integrity the lockfile pins for a top-level package, or null when it is not locked. */
function readLockedEntry(lockfilePath: string, packageName: string): { version: string; integrity: string | null } | null {
  const lock = readJsonRecord(lockfilePath);
  if (!lock) return null;
  const fromPackages = isPlainRecord(lock.packages) ? lock.packages[`node_modules/${packageName}`] : undefined;
  const fromV1 = isPlainRecord(lock.dependencies) ? lock.dependencies[packageName] : undefined;
  const entry = isPlainRecord(fromPackages) ? fromPackages : isPlainRecord(fromV1) ? fromV1 : null;
  if (!entry || typeof entry.version !== 'string') return null;
  return { version: entry.version, integrity: typeof entry.integrity === 'string' ? entry.integrity : null };
}

interface ExtractedTarball {
  packageDir: string;
  integrity: string;
  cleanup: () => void;
}

function assertOnlyRegularEntries(root: string): void {
  for (const entry of readdirSync(root, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() && !entry.isDirectory()) {
      throw new ValidationError(`Offline tarball contains a non-regular entry: ${entry.name}`);
    }
    if (entry.isFile() && lstatSync(path.join(entry.parentPath, entry.name)).nlink > 1) {
      throw new ValidationError(`Offline tarball contains a hard link: ${entry.name}`);
    }
  }
}

/** Extracts an offline tarball to a scratch dir and checks it really is `<name>@<version>`. */
function extractOfflineTarball(file: string, packageName: string, version: string): ExtractedTarball {
  const scratch = mkdtempSync(path.join(tmpdir(), 'antflow-upgrade-pkg-'));
  const cleanup = (): void => rmSync(scratch, { recursive: true, force: true });
  try {
    const integrity = `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`;
    // GNU/bsd tar strip absolute and `..` member paths; archive ownership/permissions are ignored.
    execFileSync('tar', ['-xzf', file, '-C', scratch, '--no-same-owner', '--no-same-permissions'], {
      env: buildSafeChildEnv(),
      timeout: 30_000,
      stdio: 'ignore',
    });
    // The tarball comes from the target repo (untrusted): only regular files and directories may
    // land in node_modules, never symlinks/hardlinks/devices that could point outside the worktree.
    assertOnlyRegularEntries(scratch);
    const packageDir = path.join(scratch, 'package');
    const pkg = readJsonRecord(path.join(packageDir, 'package.json'));
    if (!pkg || pkg.name !== packageName || pkg.version !== version) {
      throw new ValidationError(`Offline tarball ${path.basename(file)} has unexpected contents`);
    }
    return { packageDir, integrity, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function replaceInstalledPackage(appRoot: string, packageName: string, sourceDir: string): void {
  const destination = resolveContainedPath(appRoot, `node_modules/${packageName}`, { mustExist: false, allowRoot: false });
  rmSync(destination, { recursive: true, force: true });
  cpSync(sourceDir, destination, { recursive: true, verbatimSymlinks: true });
}

export interface PackageSyncInput {
  appRoot: string;
  packageName: string;
  /** Lockfile path relative to appRoot. */
  lockfileRelPath: string;
  /** The target's pristine `node_modules` (what the worktree was seeded from). */
  baseModulesDir: string;
  /** `manifest.offlinePackageCache` relative to appRoot, when declared. */
  offlinePackageCache?: string;
}

/**
 * Makes `node_modules/<pkg>` match what the committed lockfile pins, and fails closed (throws
 * ValidationError) when that cannot be guaranteed. Sources, in order: already matching; the base
 * `node_modules` copy; an offline-cache tarball whose sha512 equals the lockfile integrity.
 * A package that is locked but was never installed anywhere (no worktree copy, no base copy) is
 * left alone: nothing the harness did can have changed it.
 */
export function syncPackageToLockfile(input: PackageSyncInput): void {
  assertNpmPackageName(input.packageName);
  const lockfilePath = resolveContainedPath(input.appRoot, input.lockfileRelPath, { mustExist: false, allowRoot: false });
  const locked = readLockedEntry(lockfilePath, input.packageName);
  if (!locked) return;

  const installedDir = resolveContainedPath(input.appRoot, `node_modules/${input.packageName}`, {
    mustExist: false,
    allowRoot: false,
  });
  const installed = readPackageVersion(installedDir);
  if (installed === locked.version) return;

  const baseDir = path.join(input.baseModulesDir, input.packageName);
  const baseVersion = readPackageVersion(baseDir);
  if (installed === null && baseVersion === null) return;

  if (baseVersion === locked.version) {
    replaceInstalledPackage(input.appRoot, input.packageName, baseDir);
  } else {
    const tarballRel = input.offlinePackageCache
      ? `${input.offlinePackageCache}/${normalizeTarballPrefix(input.packageName)}-${locked.version}.tgz`
      : null;
    const tarball = tarballRel ? resolveContainedPath(input.appRoot, tarballRel, { mustExist: false, allowRoot: false }) : null;
    if (!tarball || !existsSync(tarball) || !locked.integrity) {
      throw new ValidationError(
        `node_modules/${input.packageName} (${installed ?? 'missing'}) cannot be matched to the committed lockfile (${locked.version})`,
      );
    }
    const extracted = extractOfflineTarball(tarball, input.packageName, locked.version);
    try {
      if (extracted.integrity !== locked.integrity) {
        throw new ValidationError(`Offline tarball for ${input.packageName}@${locked.version} does not match the lockfile integrity`);
      }
      replaceInstalledPackage(input.appRoot, input.packageName, extracted.packageDir);
    } finally {
      extracted.cleanup();
    }
  }

  if (readPackageVersion(installedDir) !== locked.version) {
    throw new ValidationError(`node_modules/${input.packageName} does not match the committed lockfile (${locked.version})`);
  }
}

export async function attemptDependencyUpgrade(input: {
  appRoot: string;
  advisory: AdvisoryDigest;
  manifest: TargetManifest;
  currentVersion: string;
  workspace: CandidateWorkspace;
  /** The target's pristine `node_modules`, used to restore the package on every non-success path. */
  baseModulesDir: string;
  redactor?: SecretRedactor;
}): Promise<DependencyUpgradeAttemptResult> {
  const { appRoot, advisory, manifest, workspace } = input;
  const redact = (text: string): string => (input.redactor ? input.redactor.redact(text) : text).slice(0, 300);
  if (advisory.ecosystem !== 'npm') {
    return { applied: false, reason: `Offline upgrade is only supported for npm (got ${advisory.ecosystem})` };
  }
  if (!manifest.offlinePackageCache) {
    return { applied: false, reason: 'Target manifest declares no offlinePackageCache' };
  }
  if (!NPM_PACKAGE_NAME_REGEX.test(advisory.package)) {
    return { applied: false, reason: 'Advisory package name is not a valid npm package name' };
  }

  const lockfileRelPath =
    manifest.dependencyManifests.find((m) => m.ecosystem === 'npm')?.lockfilePath ?? 'package-lock.json';
  let cacheDir: string;
  let pkgJsonPath: string;
  let lockfilePath: string;
  try {
    cacheDir = resolveContainedPath(appRoot, manifest.offlinePackageCache, { mustExist: false, allowRoot: false });
    pkgJsonPath = resolveContainedPath(appRoot, 'package.json', { mustExist: true, allowRoot: false });
    lockfilePath = resolveContainedPath(appRoot, lockfileRelPath, { mustExist: true, allowRoot: false });
  } catch (error) {
    return { applied: false, reason: redact(error instanceof Error ? error.message : 'Invalid target paths') };
  }

  const pkgJson = readJsonRecord(pkgJsonPath);
  if (!pkgJson) return { applied: false, reason: 'Could not read package.json' };
  const depSection = DEP_SECTIONS.find((section) => {
    const map = pkgJson[section];
    return isPlainRecord(map) && typeof map[advisory.package] === 'string';
  });
  if (!depSection) {
    return { applied: false, reason: `Package '${advisory.package}' is not a direct dependency in package.json` };
  }

  const selection = selectOfflineUpgradeTarball({
    offlineCacheDir: cacheDir,
    packageName: advisory.package,
    currentVersion: input.currentVersion,
    affectedRanges: advisory.affectedRanges,
    fixedVersions: advisory.fixedVersions,
  });
  if (!selection) {
    return { applied: false, reason: `No compatible offline tarball found for '${advisory.package}' in ${manifest.offlinePackageCache}` };
  }

  const syncInput: PackageSyncInput = {
    appRoot,
    packageName: advisory.package,
    lockfileRelPath,
    baseModulesDir: input.baseModulesDir,
    offlinePackageCache: manifest.offlinePackageCache,
  };
  // Back to the base commit, then node_modules back to what the base lockfile pins.
  const rollback = async (): Promise<void> => {
    await workspace.resetTo(null);
    syncPackageToLockfile(syncInput);
  };

  let mutated = false;
  let extracted: ExtractedTarball | null = null;
  try {
    const beforeLockRaw = readFileSync(lockfilePath, 'utf-8');
    extracted = extractOfflineTarball(path.join(cacheDir, selection.tarballName), advisory.package, selection.toVersion);
    const lockRaw = rewriteNpmLockfile(beforeLockRaw, advisory.package, selection.toVersion, extracted.integrity);
    if (!lockRaw) return { applied: false, reason: 'Failed to rewrite the lockfile for the upgrade' };
    const sectionMap = pkgJson[depSection];
    if (!isPlainRecord(sectionMap)) return { applied: false, reason: 'Invalid package.json dependency section' };
    sectionMap[advisory.package] = selection.toVersion;

    mutated = true;
    writeFileSync(pkgJsonPath, `${JSON.stringify(pkgJson, null, 2)}\n`, 'utf-8');
    writeFileSync(lockfilePath, lockRaw, 'utf-8');
    replaceInstalledPackage(appRoot, advisory.package, extracted.packageDir);

    const commit = await workspace.commitRound(0);
    if (!commit) {
      await rollback();
      return { applied: false, reason: 'Dependency upgrade produced no repository changes' };
    }
    const touchedTests = await workspace.modifiedExistingTests();
    if (touchedTests.length > 0) {
      await rollback();
      return { applied: false, reason: redact(`Upgrade modified pre-existing test files: ${touchedTests.join(', ')}`) };
    }
    // Graded state must be the committed one: installed package == committed lockfile pin.
    syncPackageToLockfile(syncInput);
    const diffSha256 = await workspace.diffSha256();
    return {
      applied: true,
      commitSha: commit.commitSha,
      diffSha256,
      fromVersion: input.currentVersion,
      toVersion: selection.toVersion,
    };
  } catch (error) {
    // A rollback failure propagates: the worktree state is unknown, so nothing may be graded on it.
    if (mutated) await rollback();
    return {
      applied: false,
      reason: redact(`Dependency upgrade failed: ${error instanceof Error ? error.message : 'unknown error'}`),
    };
  } finally {
    extracted?.cleanup();
  }
}
