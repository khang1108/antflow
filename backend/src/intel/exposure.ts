import semver from 'semver';
import { ValidationError } from '../core/errors';
import type { TargetManifest } from '../engine/contracts/types';
import { normalizePypiName, readLockfile } from './lockfile';
import type { OsvAdvisoryCore, OsvAffectedPackage } from './osv';

export type ExposureAssessment =
  | {
      affected: true;
      /** The advisory package that matched (an advisory can cover several packages). */
      package: string;
      affectedRanges: string[];
      resolvedVersion: string;
      lockfilePath: string;
    }
  | { affected: false; reason: string };

function inRanges(version: string, ranges: readonly string[]): boolean {
  return ranges.some((range) => semver.satisfies(version, range, { includePrerelease: true }));
}

/** Lockfile key for an advisory package name (PyPI compares PEP 503-normalized, Packagist lowercase). */
function lockfileKey(ecosystem: OsvAffectedPackage['ecosystem'], name: string): string {
  if (ecosystem === 'pypi') return normalizePypiName(name);
  if (ecosystem === 'packagist') return name.toLowerCase();
  return name;
}

/**
 * Comparable semver for a resolved version. npm versions must already be semver; other
 * ecosystems may pin short numeric versions (`2.31`, `5`), which are padded. Anything else
 * (`1.0.post1`, `2.0rc1`, `4.1.2.Final`) is not comparable and returns null (fail closed).
 */
function comparableVersion(ecosystem: OsvAffectedPackage['ecosystem'], version: string): string | null {
  if (semver.valid(version) !== null) return version;
  if (ecosystem !== 'npm' && /^\d+(\.\d+){0,2}$/.test(version)) {
    const parts = version.split('.');
    while (parts.length < 3) parts.push('0');
    return parts.join('.');
  }
  return null;
}

/**
 * Deterministic exposure check: is any resolved version of any of the advisory's packages in
 * that package's affected range? Fails closed (throws) whenever it cannot tell — no lockfile
 * for the ecosystem, or a resolved version that cannot be compared (git/file/tarball specs,
 * PEP 440 pre/post releases). "Cannot tell" is never reported as "not affected".
 */
export function assessExposure(
  core: OsvAdvisoryCore,
  manifest: TargetManifest,
  targetRoot: string,
): ExposureAssessment {
  const declared = new Set(manifest.dependencyManifests.map((entry) => entry.ecosystem));
  const packages = core.affectedPackages.filter((entry) => declared.has(entry.ecosystem));
  if (packages.length === 0) {
    throw new ValidationError(
      `Target '${manifest.targetId}' declares no ${core.ecosystem} lockfile, cannot assess exposure`,
    );
  }
  const ecosystems = new Set(packages.map((entry) => entry.ecosystem));
  const parsedLockfiles = manifest.dependencyManifests
    .filter((entry) => ecosystems.has(entry.ecosystem))
    .map((lockfile) => {
      const parsed = readLockfile(targetRoot, lockfile.lockfilePath);
      if (parsed.ecosystem !== lockfile.ecosystem) {
        throw new ValidationError(`Lockfile '${lockfile.lockfilePath}' is not a ${lockfile.ecosystem} lockfile`);
      }
      return { lockfilePath: lockfile.lockfilePath, ecosystem: parsed.ecosystem, versions: parsed.versions };
    });

  const seen: string[] = [];
  const unparseable: string[] = [];
  const check = (entry: OsvAffectedPackage): ExposureAssessment | null => {
    for (const lockfile of parsedLockfiles) {
      if (lockfile.ecosystem !== entry.ecosystem) continue;
      for (const version of lockfile.versions.get(lockfileKey(entry.ecosystem, entry.package)) ?? []) {
        const comparable = comparableVersion(entry.ecosystem, version);
        if (comparable === null) {
          unparseable.push(`${entry.package}@${version}`);
          continue;
        }
        if (inRanges(comparable, entry.affectedRanges)) {
          return {
            affected: true,
            package: entry.package,
            affectedRanges: entry.affectedRanges,
            resolvedVersion: version,
            lockfilePath: lockfile.lockfilePath,
          };
        }
        seen.push(`${entry.package}@${version}`);
      }
    }
    return null;
  };

  for (const entry of packages) {
    const hit = check(entry);
    if (hit) return hit;
  }

  // An affected semver copy wins above; otherwise a version we cannot compare means "unknown".
  if (unparseable.length > 0) {
    throw new ValidationError(
      `Cannot assess exposure: non-semver resolved version(s) ${unparseable.join(', ')}`,
    );
  }

  const names = packages.map((entry) => entry.package).join(', ');
  return {
    affected: false,
    reason:
      seen.length === 0
        ? `Package(s) '${names}' not present in the target lockfile`
        : `Resolved ${seen.join(', ')} is outside the affected ranges`,
  };
}
