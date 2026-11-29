import semver from 'semver';
import { ValidationError } from '../../../core/errors';
import type { TargetManifest } from '../../../contracts/types';
import { normalizePypiName, readLockfile } from './lockfile';
import { normalizeEcosystemVersion, type OsvAdvisoryCore, type OsvAffectedPackage } from './osv';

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

function buildPostRank(build: readonly string[]): [number, number] {
  let fourth = 0;
  let post = 0;
  for (let i = 0; i < build.length; i += 1) {
    const token = build[i]!;
    if (i === 0 && /^\d+$/.test(token)) {
      fourth = Number.parseInt(token, 10);
      continue;
    }
    if (token === 'post' && i + 1 < build.length && /^\d+$/.test(build[i + 1]!)) {
      post = Number.parseInt(build[i + 1]!, 10);
      break;
    }
  }
  return [fourth, post];
}

function compareTuples(a: [number, number], b: [number, number]): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
  return 0;
}

function sameBaseSemver(a: semver.SemVer, b: semver.SemVer): boolean {
  if (a.major !== b.major || a.minor !== b.minor || a.patch !== b.patch) return false;
  if (a.prerelease.length !== b.prerelease.length) return false;
  return a.prerelease.every((part, idx) => part === b.prerelease[idx]);
}

function satisfiesWithPostMetadata(version: string, range: string): boolean {
  if (!version.includes('+') && !range.includes('+')) {
    return semver.satisfies(version, range, { includePrerelease: true });
  }
  const parsedVersion = semver.parse(version);
  if (!parsedVersion) return false;
  const parsedRange = new semver.Range(range, { includePrerelease: true });
  const vRank = buildPostRank(parsedVersion.build);

  return parsedRange.set.some((comparators) => {
    if (comparators.length === 0) return true;
    return comparators.every((comp) => {
      if (!comp.value) return true;
      if (!comp.semver || typeof comp.semver !== 'object' || !(comp.semver instanceof semver.SemVer)) {
        return semver.satisfies(version, comp.value, { includePrerelease: true });
      }
      if (!sameBaseSemver(parsedVersion, comp.semver)) {
        return semver.satisfies(version, comp.value, { includePrerelease: true });
      }
      const cRank = buildPostRank(comp.semver.build);
      const cmp = compareTuples(vRank, cRank);
      switch (comp.operator) {
        case '':
        case '=':
          return cmp === 0;
        case '<':
          return cmp < 0;
        case '<=':
          return cmp <= 0;
        case '>':
          return cmp > 0;
        case '>=':
          return cmp >= 0;
        default:
          return comp.test(parsedVersion);
      }
    });
  });
}

function inRanges(version: string, ranges: readonly string[]): boolean {
  return ranges.some((range) => satisfiesWithPostMetadata(version, range));
}

/** Lockfile key for an advisory package name (PyPI compares PEP 503-normalized, Packagist lowercase). */
function lockfileKey(ecosystem: OsvAffectedPackage['ecosystem'], name: string): string {
  if (ecosystem === 'pypi') return normalizePypiName(name);
  if (ecosystem === 'packagist') return name.toLowerCase();
  return name;
}

/**
 * Comparable semver for a resolved version. npm versions must already be semver; other
 * ecosystems normalize short numeric, PEP 440, Maven, and Packagist versions via
 * `normalizeEcosystemVersion`. Git/file/tarball specs return null (fail closed).
 */
function comparableVersion(ecosystem: OsvAffectedPackage['ecosystem'], version: string): string | null {
  return normalizeEcosystemVersion(ecosystem, version);
}

/**
 * Deterministic exposure check: is any resolved version of any of the advisory's packages in
 * that package's affected range? Fails closed (throws) whenever it cannot tell — no lockfile
 * for the ecosystem, or a resolved version that cannot be compared (git/file/tarball specs).
 * "Cannot tell" is never reported as "not affected".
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
