import semver from 'semver';
import { ValidationError } from '../core/errors';
import type { TargetManifest } from '../engine/contracts/types';
import { readNpmLockfile } from './lockfile';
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

/**
 * Deterministic exposure check: is any resolved version of any of the advisory's packages in
 * that package's affected range? Fails closed (throws) whenever it cannot tell — no lockfile
 * for the ecosystem, or a resolved version that is not semver (git/file/tarball specs) and
 * therefore cannot be compared. "Cannot tell" is never reported as "not affected".
 */
export function assessExposure(
  core: OsvAdvisoryCore,
  manifest: TargetManifest,
  targetRoot: string,
): ExposureAssessment {
  const npmPackages = core.affectedPackages.filter((entry) => entry.ecosystem === 'npm');
  if (npmPackages.length === 0) {
    throw new ValidationError(`Ecosystem '${core.ecosystem}' lockfiles are not supported yet`);
  }
  const lockfiles = manifest.dependencyManifests.filter((entry) => entry.ecosystem === 'npm');
  if (lockfiles.length === 0) {
    throw new ValidationError(
      `Target '${manifest.targetId}' declares no npm lockfile, cannot assess exposure`,
    );
  }

  const seen: string[] = [];
  const unparseable: string[] = [];
  const parsedLockfiles = lockfiles.map((lockfile) => ({
    lockfilePath: lockfile.lockfilePath,
    versions: readNpmLockfile(targetRoot, lockfile.lockfilePath),
  }));

  const check = (entry: OsvAffectedPackage): ExposureAssessment | null => {
    for (const lockfile of parsedLockfiles) {
      for (const version of lockfile.versions.get(entry.package) ?? []) {
        if (semver.valid(version) === null) {
          unparseable.push(`${entry.package}@${version}`);
          continue;
        }
        if (inRanges(version, entry.affectedRanges)) {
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

  for (const entry of npmPackages) {
    const hit = check(entry);
    if (hit) return hit;
  }

  // An affected semver copy wins above; otherwise a version we cannot compare means "unknown".
  if (unparseable.length > 0) {
    throw new ValidationError(
      `Cannot assess exposure: non-semver resolved version(s) ${unparseable.join(', ')}`,
    );
  }

  const names = npmPackages.map((entry) => entry.package).join(', ');
  return {
    affected: false,
    reason:
      seen.length === 0
        ? `Package(s) '${names}' not present in the target lockfile`
        : `Resolved ${seen.join(', ')} is outside the affected ranges`,
  };
}
