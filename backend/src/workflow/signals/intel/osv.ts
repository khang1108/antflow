import semver from 'semver';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import {
  advisoryEcosystemSchema,
  type AdvisoryEcosystem,
  type AdvisorySeverity,
} from '../../../contracts/incident';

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
    .array(z.object({ type: z.string(), score: z.union([z.string().max(200), z.number()]) }))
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

export interface ParseOsvAdvisoryOptions {
  fallbackSeverity?: AdvisorySeverity;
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

const CVSS2_WEIGHTS = {
  AV: { L: 0.395, A: 0.646, N: 1.0 },
  AC: { H: 0.35, M: 0.61, L: 0.71 },
  Au: { M: 0.45, S: 0.56, N: 0.704 },
  CIA: { N: 0.0, P: 0.275, C: 0.66 },
} as const;

const CVSS4_WEIGHTS = {
  AV: { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC: { L: 0.77, H: 0.44 },
  AT: { N: 1.0, P: 0.75 },
  UI: { N: 0.85, P: 0.72, A: 0.62 },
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

function cvss2BaseScore(vector: string): number | null {
  const cleaned = vector
    .trim()
    .replace(/^CVSS:2\.0\//, '')
    .replace(/^\((.*)\)$/, '$1');
  const metrics = new Map(
    cleaned.split('/').map((part) => part.split(':') as [string, string]),
  );
  const av = CVSS2_WEIGHTS.AV[metrics.get('AV') as keyof typeof CVSS2_WEIGHTS.AV];
  const ac = CVSS2_WEIGHTS.AC[metrics.get('AC') as keyof typeof CVSS2_WEIGHTS.AC];
  const au = CVSS2_WEIGHTS.Au[metrics.get('Au') as keyof typeof CVSS2_WEIGHTS.Au];
  const c = CVSS2_WEIGHTS.CIA[metrics.get('C') as keyof typeof CVSS2_WEIGHTS.CIA];
  const i = CVSS2_WEIGHTS.CIA[metrics.get('I') as keyof typeof CVSS2_WEIGHTS.CIA];
  const a = CVSS2_WEIGHTS.CIA[metrics.get('A') as keyof typeof CVSS2_WEIGHTS.CIA];
  if ([av, ac, au, c, i, a].some((v) => v === undefined)) return null;
  const impact = 10.41 * (1 - (1 - c!) * (1 - i!) * (1 - a!));
  if (impact === 0) return 0;
  const exploitability = 20 * av! * ac! * au!;
  const score = (0.6 * impact + 0.4 * exploitability - 1.5) * 1.176;
  return Math.max(0, Math.min(10, Math.round(score * 10) / 10));
}

function cvss4BaseScore(vector: string): number | null {
  if (!/^CVSS:4\.0\//.test(vector)) return null;
  const metrics = new Map(
    vector
      .split('/')
      .slice(1)
      .map((part) => part.split(':') as [string, string]),
  );
  const av = CVSS4_WEIGHTS.AV[metrics.get('AV') as keyof typeof CVSS4_WEIGHTS.AV];
  const ac = CVSS4_WEIGHTS.AC[metrics.get('AC') as keyof typeof CVSS4_WEIGHTS.AC];
  const at = CVSS4_WEIGHTS.AT[metrics.get('AT') as keyof typeof CVSS4_WEIGHTS.AT];
  const ui = CVSS4_WEIGHTS.UI[metrics.get('UI') as keyof typeof CVSS4_WEIGHTS.UI];
  const vc = CVSS4_WEIGHTS.CIA[metrics.get('VC') as keyof typeof CVSS4_WEIGHTS.CIA];
  const vi = CVSS4_WEIGHTS.CIA[metrics.get('VI') as keyof typeof CVSS4_WEIGHTS.CIA];
  const va = CVSS4_WEIGHTS.CIA[metrics.get('VA') as keyof typeof CVSS4_WEIGHTS.CIA];
  const sc = CVSS4_WEIGHTS.CIA[metrics.get('SC') as keyof typeof CVSS4_WEIGHTS.CIA];
  const si = CVSS4_WEIGHTS.CIA[metrics.get('SI') as keyof typeof CVSS4_WEIGHTS.CIA];
  const sa = CVSS4_WEIGHTS.CIA[metrics.get('SA') as keyof typeof CVSS4_WEIGHTS.CIA];
  const prKey = metrics.get('PR');
  if ([av, ac, at, ui, vc, vi, va, sc, si, sa].some((v) => v === undefined)) return null;

  const hasSubsequent = sc! > 0 || si! > 0 || sa! > 0;
  const pr =
    prKey === 'N'
      ? 0.85
      : prKey === 'L'
        ? hasSubsequent
          ? 0.68
          : 0.62
        : prKey === 'H'
          ? hasSubsequent
            ? 0.5
            : 0.27
          : undefined;
  if (pr === undefined) return null;

  if (vc === 0 && vi === 0 && va === 0 && !hasSubsequent) return 0;
  const issV = 1 - (1 - vc!) * (1 - vi!) * (1 - va!);
  const issS = 1 - (1 - sc!) * (1 - si!) * (1 - sa!);
  const iss = Math.min(1, issV + 0.5 * issS * (1 - issV));
  const impact = hasSubsequent
    ? 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15
    : 6.42 * iss;
  const exploitability = 8.22 * av! * ac! * at! * pr * ui!;
  if (impact <= 0) return 0;
  return hasSubsequent
    ? roundUp1(Math.min(1.08 * (impact + exploitability), 10))
    : roundUp1(Math.min(impact + exploitability, 10));
}

function scoreFromSeverityEntry(entry: { type: string; score: string | number }): number | null {
  if (typeof entry.score === 'number') {
    if (Number.isFinite(entry.score) && entry.score >= 0 && entry.score <= 10) {
      return Math.round(entry.score * 10) / 10;
    }
    return null;
  }
  const trimmed = entry.score.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 && n <= 10 ? Math.round(n * 10) / 10 : null;
  }
  if (/^CVSS:3\.[01]\//.test(trimmed)) return cvss3BaseScore(trimmed);
  if (/^CVSS:4\.0\//.test(trimmed) || entry.type.toUpperCase() === 'CVSS_V4') {
    return cvss4BaseScore(trimmed);
  }
  if (
    entry.type.toUpperCase() === 'CVSS_V2' ||
    /^CVSS:2\.0\//.test(trimmed) ||
    /^\(?AV:[LAN]\/AC:[HML]\/Au:[MSN]\//.test(trimmed)
  ) {
    return cvss2BaseScore(trimmed);
  }
  return null;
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

/**
 * Normalizes ecosystem versions (PEP 440, Maven, Packagist qualifiers like `1.0.post1`,
 * `2.0rc1`, `1.2.3a1`, `4.1.2.Final`, short numeric `2.31`, `v7.4.1`) into comparable semver
 * strings. Strict semver stays enforced for `npm`, and VCS/file/tarball specs return `null`.
 */
export function normalizeEcosystemVersion(
  ecosystem: AdvisoryEcosystem,
  raw: string,
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (ecosystem === 'npm') {
    return semver.valid(trimmed);
  }
  if (
    /^(?:git\+|\.?\.?\/|https?:|file:|github:|gitlab:|bitbucket:|workspace:)/i.test(trimmed) ||
    /[\s@:/\\*<>=~^!,;]/.test(trimmed)
  ) {
    return null;
  }

  const withoutLeadingV = trimmed.replace(/^[vV](?=\d)/, '');
  if (!withoutLeadingV.includes('+') && semver.valid(withoutLeadingV) !== null) {
    return semver.valid(withoutLeadingV);
  }

  const m = /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?(.*)$/.exec(withoutLeadingV);
  if (!m) return null;
  const major = m[1]!;
  const minor = m[2] ?? '0';
  const patch = m[3] ?? '0';
  const fourth = m[4];
  let rest = m[5] ?? '';

  if (rest && !/^[A-Za-z0-9._+-]+$/.test(rest)) return null;

  let localMeta = '';
  const plusIdx = rest.indexOf('+');
  if (plusIdx !== -1) {
    localMeta = rest.slice(plusIdx + 1).replace(/[^A-Za-z0-9.-]/g, '.');
    rest = rest.slice(0, plusIdx);
  }

  let preTag = '';
  let postTag = fourth ? [fourth] : [];

  const postMatch = /^(.*?)[._-]?(post|sp)(\d+)$/i.exec(rest);
  if (postMatch) {
    rest = postMatch[1] ?? '';
    postTag = [...postTag, 'post', postMatch[3]!];
  }

  const qual = rest.replace(/^[._-]+/, '');
  if (qual) {
    if (/^(?:final|release|ga)$/i.test(qual)) {
      // Maven final/release/GA qualifiers denote the base release itself.
    } else if (/^snapshot$/i.test(qual)) {
      preTag = '0.snapshot';
    } else {
      const preMatch = /^(dev|a|alpha|b|beta|c|cr|rc|m)[._-]?(\d+)?$/i.exec(qual);
      if (!preMatch) return null;
      const tagRaw = preMatch[1]!.toLowerCase();
      const num = preMatch[2] ?? '0';
      const tagNorm =
        tagRaw === 'a' || tagRaw === 'alpha'
          ? 'alpha'
          : tagRaw === 'b' || tagRaw === 'beta'
            ? 'beta'
            : tagRaw === 'c' || tagRaw === 'cr' || tagRaw === 'rc'
              ? 'rc'
              : tagRaw === 'dev'
                ? '0.dev'
                : '0.m';
      preTag = `${tagNorm}.${num}`;
    }
  }

  const buildParts = [...postTag, ...(localMeta ? [localMeta] : [])].filter(Boolean);
  const candidate = `${major}.${minor}.${patch}${preTag ? `-${preTag}` : ''}${
    buildParts.length > 0 ? `+${buildParts.join('.')}` : ''
  }`;
  return semver.parse(candidate) ? candidate : null;
}

function normalizeVersion(raw: string, ecosystem?: AdvisoryEcosystem): string {
  if (raw === '0') return '0.0.0';
  if (ecosystem && ecosystem !== 'npm') {
    return normalizeEcosystemVersion(ecosystem, raw) ?? raw;
  }
  return raw;
}

function rangesFromEvents(
  events: z.infer<typeof osvEventSchema>[],
  ecosystem: AdvisoryEcosystem,
): string[] {
  const ranges: string[] = [];
  let introduced: string | null = null;
  for (const event of events) {
    if (event.introduced !== undefined) {
      introduced = normalizeVersion(event.introduced, ecosystem);
    } else if (event.fixed !== undefined && introduced !== null) {
      ranges.push(`>=${introduced} <${normalizeVersion(event.fixed, ecosystem)}`);
      introduced = null;
    } else if (event.last_affected !== undefined && introduced !== null) {
      ranges.push(`>=${introduced} <=${normalizeVersion(event.last_affected, ecosystem)}`);
      introduced = null;
    }
  }
  if (introduced !== null) ranges.push(`>=${introduced}`);
  return ranges;
}

/** Extracts the normalized ISO `modified` timestamp from an OSV JSON record without altering `OsvAdvisoryCore`. */
export function extractOsvModifiedAt(json: unknown): string | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const raw = (json as { modified?: unknown }).modified;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const ts = Date.parse(raw);
  return Number.isNaN(ts) ? null : new Date(ts).toISOString();
}

/** Parses untrusted OSV JSON into the deterministic fields we trust. Unknown fields are dropped. */
export function parseOsvAdvisory(
  json: unknown,
  options?: ParseOsvAdvisoryOptions,
): OsvAdvisoryCore {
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
      .flatMap((range) => rangesFromEvents(range.events, ecosystem));
    const affectedRanges =
      rangeStrings.length > 0
        ? rangeStrings
        : entry.versions.map((version) => `=${normalizeVersion(version, ecosystem)}`);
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
    if (typeof entry.score === 'string' && /^CVSS:3\.[01]\//.test(entry.score.trim())) {
      const score = cvss3BaseScore(entry.score.trim());
      if (score !== null) {
        cvss = score;
        break;
      }
    }
  }
  if (cvss === undefined) {
    for (const entry of osv.severity) {
      const score = scoreFromSeverityEntry(entry);
      if (score !== null) {
        cvss = score;
        break;
      }
    }
  }

  const severity =
    severityFromLabel(osv.database_specific?.severity) ??
    (cvss !== undefined ? severityFromScore(cvss) : null) ??
    options?.fallbackSeverity ??
    null;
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
