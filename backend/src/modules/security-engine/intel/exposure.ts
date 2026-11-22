import semver from 'semver';
import { ValidationError } from '../../../core/errors';
import type { TargetManifest } from '../contracts/types';
import { readNpmLockfile } from './lockfile';
import type { OsvAdvisoryCore } from './osv';

export type ExposureAssessment =
  | { affected: true; resolvedVersion: string; lockfilePath: string }
  | { affected: false; reason: string };

function isAffected(version: string, ranges: readonly string[]): boolean {
  if (semver.valid(version) === null) return false;
  return ranges.some((range) => semver.satisfies(version, range, { includePrerelease: true }));
}

/**
 * Deterministic exposure check: is any resolved version of the advisory's package in an
 * affected range? Fails closed (throws) when the target has no lockfile for the ecosystem —
 * "cannot tell" is never reported as "not affected".
 */
export function assessExposure(
  core: OsvAdvisoryCore,
  manifest: TargetManifest,
  targetRoot: string,
): ExposureAssessment {
  const lockfiles = manifest.dependencyManifests.filter((entry) => entry.ecosystem === core.ecosystem);
  if (core.ecosystem !== 'npm') {
    throw new ValidationError(`Ecosystem '${core.ecosystem}' lockfiles are not supported yet`);
  }
  if (lockfiles.length === 0) {
    throw new ValidationError(
      `Target '${manifest.targetId}' declares no ${core.ecosystem} lockfile, cannot assess exposure`,
    );
  }

  const seen: string[] = [];
  for (const lockfile of lockfiles) {
    const resolved = readNpmLockfile(targetRoot, lockfile.lockfilePath).get(core.package) ?? [];
    for (const version of resolved) {
      if (isAffected(version, core.affectedRanges)) {
        return { affected: true, resolvedVersion: version, lockfilePath: lockfile.lockfilePath };
      }
      seen.push(version);
    }
  }

  return {
    affected: false,
    reason:
      seen.length === 0
        ? `Package '${core.package}' is not present in the target lockfile`
        : `Resolved ${core.package}@${seen.join(', ')} is outside the affected ranges (${core.affectedRanges.join(' || ')})`,
  };
}
