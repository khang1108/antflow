import semver from 'semver';
import { z } from 'zod';
import { ValidationError } from '../core/errors';
import {
  advisoryEcosystemSchema,
  type AdvisoryEcosystem,
  type AdvisorySeverity,
} from '../engine/contracts/incident';

const osvEventSchema = z.object({
  introduced: z.string().optional(),
  fixed: z.string().optional(),
  last_affected: z.string().optional(),
});

// Zod object schemas strip unknown keys, so any field outside this list (including
// prompt-shaped injected fields) never reaches the digest.
const osvAdvisorySchema = z.object({
  id: z.string().trim().min(1).max(120),
  aliases: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  summary: z.string().max(2000).optional(),
  details: z.string().max(100_000).optional(),
  published: z.string().optional(),
  modified: z.string().optional(),
  severity: z
    .array(z.object({ type: z.string(), score: z.string().max(200) }))
    .max(10)
    .default([]),
  affected: z
    .array(
      z.object({
        package: z.object({ ecosystem: z.string().max(40), name: z.string().trim().min(1).max(214) }),
        ranges: z
          .array(
            z.object({
              type: z.string().max(40),
              events: z.array(osvEventSchema).max(100),
            }),
          )
          .default([]),
        versions: z.array(z.string().max(100)).max(5000).default([]),
      }),
    )
    .min(1)
    .max(50),
  database_specific: z.object({ severity: z.string().max(40).optional() }).optional(),
});

export interface OsvAffectedPackage {
  ecosystem: AdvisoryEcosystem;
  package: string;
  affectedRanges: string[];
  fixedVersions: string[];
}

export interface OsvAdvisoryCore {
  advisoryId: string;
  aliases: string[];
  /** Primary package (the first supported `affected` entry); mirrors affectedPackages[0]. */
  ecosystem: AdvisoryEcosystem;
  package: string;
  affectedRanges: string[];
  fixedVersions: string[];
  /**
   * Every supported affected package, merged per (ecosystem, name). One advisory can cover
   * several packages (e.g. `lodash` and `lodash.merge`); exposure checks all of them.
   */
  affectedPackages: OsvAffectedPackage[];
  severity: AdvisorySeverity;
  cvss?: number;
  publishedAt: string;
  summary: string;
  /** Free text, only ever handed to the LLM inside an untrusted-data boundary. */
  details: string;
}

const ECOSYSTEM_MAP: Record<string, AdvisoryEcosystem> = {
  npm: 'npm',
  pypi: 'pypi',
  maven: 'maven',
  packagist: 'packagist',
};

const CVSS3_WEIGHTS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  UI: { N: 0.85, R: 0.62 },
  CIA: { H: 0.56, L: 0.22, N: 0 },
} as const;

function roundUp1(value: number): number {
  const intInput = Math.round(value * 100_000);
  return intInput % 10_000 === 0 ? intInput / 100_000 : (Math.floor(intInput / 10_000) + 1) / 10;
}

/** CVSS v3.x base score from a vector string, or null if the vector is malformed. */
export function cvss3BaseScore(vector: string): number | null {
  if (!/^CVSS:3\.[01]\//.test(vector)) return null;
  const metrics = new Map(
    vector
      .split('/')
      .slice(1)
      .map((part) => part.split(':') as [string, string]),
  );
  const av = CVSS3_WEIGHTS.AV[metrics.get('AV') as keyof typeof CVSS3_WEIGHTS.AV];
  const ac = CVSS3_WEIGHTS.AC[metrics.get('AC') as keyof typeof CVSS3_WEIGHTS.AC];
  const ui = CVSS3_WEIGHTS.UI[metrics.get('UI') as keyof typeof CVSS3_WEIGHTS.UI];
  const c = CVSS3_WEIGHTS.CIA[metrics.get('C') as keyof typeof CVSS3_WEIGHTS.CIA];
  const i = CVSS3_WEIGHTS.CIA[metrics.get('I') as keyof typeof CVSS3_WEIGHTS.CIA];
  const a = CVSS3_WEIGHTS.CIA[metrics.get('A') as keyof typeof CVSS3_WEIGHTS.CIA];
  const scope = metrics.get('S');
  const prKey = metrics.get('PR');
  if ([av, ac, ui, c, i, a].some((v) => v === undefined) || (scope !== 'U' && scope !== 'C')) {
    return null;
  }
  const changed = scope === 'C';
  const pr =
    prKey === 'N' ? 0.85 : prKey === 'L' ? (changed ? 0.68 : 0.62) : prKey === 'H' ? (changed ? 0.5 : 0.27) : undefined;
  if (pr === undefined) return null;

  const iss = 1 - (1 - c!) * (1 - i!) * (1 - a!);
  const impact = changed ? 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 : 6.42 * iss;
  const exploitability = 8.22 * av! * ac! * pr * ui!;
  if (impact <= 0) return 0;
  return changed
    ? roundUp1(Math.min(1.08 * (impact + exploitability), 10))
    : roundUp1(Math.min(impact + exploitability, 10));
}

function severityFromScore(score: number): AdvisorySeverity {
  if (score >= 9) return 'CRITICAL';
  if (score >= 7) return 'HIGH';
  if (score >= 4) return 'MEDIUM';
  return 'LOW';
}

function severityFromLabel(label: string | undefined): AdvisorySeverity | null {
  switch (label?.toUpperCase()) {
    case 'CRITICAL':
      return 'CRITICAL';
    case 'HIGH':
      return 'HIGH';
    case 'MODERATE':
    case 'MEDIUM':
      return 'MEDIUM';
    case 'LOW':
      return 'LOW';
    default:
      return null;
  }
}

function normalizeVersion(raw: string): string {
  return raw === '0' ? '0.0.0' : raw;
}

function rangesFromEvents(events: z.infer<typeof osvEventSchema>[]): string[] {
  const ranges: string[] = [];
  let introduced: string | null = null;
  for (const event of events) {
    if (event.introduced !== undefined) {
      introduced = normalizeVersion(event.introduced);
    } else if (event.fixed !== undefined && introduced !== null) {
      ranges.push(`>=${introduced} <${event.fixed}`);
      introduced = null;
    } else if (event.last_affected !== undefined && introduced !== null) {
      ranges.push(`>=${introduced} <=${event.last_affected}`);
      introduced = null;
    }
  }
  if (introduced !== null) ranges.push(`>=${introduced}`);
  return ranges;
}

/** Parses untrusted OSV JSON into the deterministic fields we trust. Unknown fields are dropped. */
export function parseOsvAdvisory(json: unknown): OsvAdvisoryCore {
  const parsed = osvAdvisorySchema.safeParse(json);
  if (!parsed.success) {
    throw new ValidationError('Advisory is not a valid OSV record', parsed.error.issues);
  }
  const osv = parsed.data;

  const supported = osv.affected.filter(
    (entry) => ECOSYSTEM_MAP[entry.package.ecosystem.toLowerCase()] !== undefined,
  );
  if (supported.length === 0) {
    throw new ValidationError(
      'Advisory has no affected package in a supported ecosystem (npm, PyPI, Maven, Packagist)',
    );
  }

  const merged = new Map<string, OsvAffectedPackage>();
  for (const entry of supported) {
    const ecosystem = advisoryEcosystemSchema.parse(
      ECOSYSTEM_MAP[entry.package.ecosystem.toLowerCase()],
    );
    const rangeStrings = entry.ranges
      .filter((range) => range.type === 'SEMVER' || range.type === 'ECOSYSTEM')
      .flatMap((range) => rangesFromEvents(range.events));
    const affectedRanges =
      rangeStrings.length > 0 ? rangeStrings : entry.versions.map((version) => `=${version}`);
    if (affectedRanges.length === 0) {
      throw new ValidationError(
        `Advisory does not declare any affected version range for '${entry.package.name}'`,
      );
    }
    for (const range of affectedRanges) {
      if (semver.validRange(range) === null) {
        throw new ValidationError(`Advisory contains an unparseable semver range: '${range}'`);
      }
    }
    const fixedVersions = entry.ranges
      .flatMap((range) => range.events)
      .flatMap((event) => (event.fixed !== undefined ? [event.fixed] : []));

    const key = `${ecosystem}:${entry.package.name}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ecosystem, package: entry.package.name, affectedRanges, fixedVersions });
    } else {
      existing.affectedRanges = [...new Set([...existing.affectedRanges, ...affectedRanges])];
      existing.fixedVersions = [...new Set([...existing.fixedVersions, ...fixedVersions])];
    }
  }
  const affectedPackages = [...merged.values()];
  const primary = affectedPackages[0]!;

  let cvss: number | undefined;
  for (const entry of osv.severity) {
    const score = cvss3BaseScore(entry.score);
    if (score !== null) {
      cvss = score;
      break;
    }
  }
  const severity =
    severityFromLabel(osv.database_specific?.severity) ??
    (cvss !== undefined ? severityFromScore(cvss) : null);
  if (!severity) {
    throw new ValidationError(
      'Advisory severity cannot be determined (no database_specific.severity or CVSS v3 vector)',
    );
  }

  const publishedRaw = osv.published ?? osv.modified;
  const publishedAt =
    publishedRaw && !Number.isNaN(Date.parse(publishedRaw))
      ? new Date(publishedRaw).toISOString()
      : new Date(0).toISOString();

  const details = osv.details ?? '';
  return {
    advisoryId: osv.id,
    aliases: osv.aliases,
    ecosystem: primary.ecosystem,
    package: primary.package,
    affectedRanges: primary.affectedRanges,
    fixedVersions: primary.fixedVersions,
    affectedPackages,
    severity,
    ...(cvss !== undefined ? { cvss } : {}),
    publishedAt,
    summary: (osv.summary ?? details.slice(0, 300)) || osv.id,
    details: details.slice(0, 4000),
  };
}
