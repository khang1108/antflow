import path from 'node:path';
import semver from 'semver';
import type { AutonomyLevel, ChangeClass } from '../../contracts/incident';

/**
 * ChangeClassifier + autonomy level decision (spec v6.0 §3.7, AC-08).
 *
 * Runs on the committed diff the Trust Gate graded. A file is `stateless` only when it positively
 * matches ONE allowlist rule (dependency version bump of the advisory package, or a source file in
 * the target's source dir outside statePaths/protectedPaths with no data-touching marker in its
 * changed lines). Anything else, including anything the classifier cannot read, is `stateful`, and
 * one stateful file makes the whole patch stateful. Blue's self-declared changeKind is never an input
 * to the classification; a mismatch only becomes a warning on the Trust Report.
 *
 * Honest limit: this reads the diff, not semantics (a serialization change before a DB write in
 * `src/` can pass). `statePaths`, canary and `invariantProbes` compensate.
 */

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

/** git status letter of a changed file (`git diff --name-status`); `X` = unknown / outside the app root. */
export type DiffFileStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U' | 'X';

/** One changed file of the graded commit, derived from git only (never from LLM output). */
export interface DiffFile {
  /** Path relative to the target app root, POSIX separators. */
  path: string;
  status: DiffFileStatus;
  /** Previous path for renames/copies. */
  oldPath?: string;
  /** git file mode at HEAD (old mode for deletions), e.g. `100644`; anything but a regular file is stateful. */
  mode: string;
  /** git file mode at the base (`000000` for added files). */
  oldMode?: string;
  binary: boolean;
  /** Unified diff text of this file (hunks). */
  patch: string;
  /** Full content at the base / at HEAD; provided for dependency manifests only. */
  before?: string | null;
  after?: string | null;
}

export interface ClassifierManifestView {
  statePaths: readonly string[];
  /** Explicit source roots (e.g. `["app/"]` for FastAPI or `["packages/api/src/"]` for monorepos). Defaults to `SOURCE_ROOTS` (`["src/"]`). */
  sourceRoots?: readonly string[];
}

export interface ChangeClassification {
  changeClass: ChangeClass;
  reasons: string[];
}

/**
 * Built-in protectedPaths used while no AutonomyPolicy declares its own (P2): DB migrations and
 * schema, env files, container/infra/CI files, and the money/auth areas of spec §3.7 ("vùng tiền bạc
 * luôn ở mức 3"). A policy's own list is added on top, never replaces these.
 */
export const DEFAULT_PROTECTED_PATHS: readonly string[] = [
  'migrations/**',
  '**/migrations/**',
  'db/**',
  'src/db/**',
  '**/*.sql',
  '**/schema.prisma',
  '.env',
  '.env*',
  '**/.env',
  '**/.env*',
  'Dockerfile',
  '**/Dockerfile*',
  '**/docker-compose*',
  '**/compose.y*ml',
  '.github/**',
  '.gitlab-ci.yml',
  '.circleci/**',
  'Jenkinsfile',
  'infra/**',
  'deploy/**',
  'k8s/**',
  'helm/**',
  'terraform/**',
  '**/*.tf',
  'antflow.target.json',
  'src/ledger/**',
  'src/auth/**',
  'src/transfer/**',
];

/** Default source directories (relative to the app root) when `manifest.sourceRoots` is omitted. */
export const SOURCE_ROOTS: readonly string[] = ['src/'];

const SOURCE_FILE_REGEX = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs|py)$/;

/**
 * Resolves explicit source directory prefixes for stateless Level-2 classification.
 * Wildcard roots (`"."`, `"/"`), dot-segments, or traversal fall closed back to `SOURCE_ROOTS`
 * so arbitrary top-level scripts (`scripts/fix.ts`) are never silently treated as stateless source.
 */
export function resolveClassifierSourceRoots(sourceRoots?: readonly string[]): readonly string[] {
  if (!sourceRoots || sourceRoots.length === 0) return SOURCE_ROOTS;
  const resolved: string[] = [];
  for (const raw of sourceRoots) {
    const clean = raw.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (!clean || clean === '.') continue;
    const segments = clean.split('/');
    if (segments.some((s) => !s || s === '.' || s === '..' || s.startsWith('.'))) continue;
    resolved.push(`${clean}/`);
  }
  return resolved.length > 0 ? resolved : SOURCE_ROOTS;
}
const REGULAR_FILE_MODES: ReadonlySet<string> = new Set(['100644', '100755']);
/** Paths a newly added, data-free test file may live in to be `neutral` (never under SOURCE_ROOTS). */
const NEUTRAL_TEST_GLOBS: readonly string[] = ['tests/**', 'test/**', '__tests__/**', '**/*.test.*', '**/*.spec.*'];
const PACKAGE_JSON_REGEX = /(?:^|\/)package\.json$/;
const NPM_LOCKFILE_REGEX = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json)$/;
const VERSION_FIELDS: ReadonlySet<string> = new Set(['version', 'resolved', 'integrity']);
const DEPENDENCY_MAPS: ReadonlySet<string> = new Set([
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
]);

/**
 * Markers that a change touches data, schema or storage; the file is then stateful. Matched against
 * the changed lines joined with newlines, so a statement split across lines (`DELETE\nFROM`) is still
 * caught. Broad on purpose: a false positive only fails closed.
 */
const DATA_MARKERS: readonly RegExp[] = [
  // SQL (case-insensitive).
  /\b(?:CREATE|ALTER|DROP|TRUNCATE|RENAME)\s+(?:TABLE|(?:UNIQUE\s+)?INDEX|SCHEMA|DATABASE|VIEW|COLUMN|TRIGGER|SEQUENCE)\b/i,
  /\bALTER\b/i,
  /\bINSERT\s+(?:OR\s+\w+\s+)?INTO\b/i,
  /\bREPLACE\s+INTO\b/i,
  /\bDELETE\s+FROM\b/i,
  /\bUPDATE\s+[\w."`[\]]+\s+SET\b/i,
  /\bMERGE\s+INTO\b/i,
  /\bUPSERT\b/i,
  // ORM / query-builder schema definitions.
  /\b(?:sqliteTable|pgTable|mysqlTable|pgEnum|pgSchema|mysqlSchema)\s*\(/,
  /\b(?:createTable|alterTable|dropTable|renameTable|addColumn|removeColumn|renameColumn|changeColumn|dropColumn|createIndex|dropIndex)\s*\(/,
  /\b(?:add_column|drop_column|alter_column|create_table|drop_table|create_index)\b/,
  /\bknex\.schema\b/,
  /\bnew\s+(?:mongoose\.)?Schema\s*\(/,
  /\b(?:mongoose\.model|sequelize\.define)\s*\(/,
  /@(?:Entity|Column|PrimaryColumn|PrimaryGeneratedColumn|ManyToOne|OneToMany|ManyToMany|OneToOne|JoinColumn|Table)\s*\(/,
  /\bmodels\.(?:Model|\w+Field)\b/,
  /\b(?:db\.)?Column\s*\(/,
  /\$executeRaw(?:Unsafe)?\b/,
  /\bmigrations\.\w+\s*\(/,
  // ORM / query writes and raw statement execution.
  /\.\s*(?:insert|update|delete|upsert|create|createMany|updateMany|deleteMany|save|remove|destroy)\s*\(/,
  /\.\s*(?:run|exec|query|execute|prepare)\s*\(/,
  // Redis / Mongo writes.
  /\.\s*(?:set|hset|del|incr|lpush|rpush|insertOne|insertMany|updateOne|replaceOne|deleteOne)\s*\(/,
  // File system writes.
  /\b(?:writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|unlink(?:Sync)?|rmSync|rename(?:Sync)?)\s*\(/,
  /\brm\s*\(/,
];

const MAX_REASONS = 20;
const REASON_MAX = 300;
const MAX_JSON_CHANGES = 2000;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clip(text: string): string {
  return text.length > REASON_MAX ? `${text.slice(0, REASON_MAX - 1)}…` : text;
}

/**
 * True when `filePath` matches any glob (case-insensitive); an invalid glob counts as a match (fail
 * closed). `**` does not cross dot segments here, which is why classifyFile rejects those first.
 */
export function matchesAnyGlob(filePath: string, globs: readonly string[]): boolean {
  return globs.some((glob) => {
    try {
      // Case-insensitive: `src/Ledger/x.ts` must not slip past `src/ledger/**`.
      return path.posix.matchesGlob(filePath.toLowerCase(), glob.toLowerCase());
    } catch {
      return true;
    }
  });
}

function isSafeRelativePath(filePath: string): boolean {
  if (!filePath || filePath.startsWith('/') || filePath.includes('\\') || filePath.includes('\0')) return false;
  return !filePath.split('/').some((segment) => segment === '..' || segment === '');
}

/** Lines added or removed inside hunks (`@@` onwards); file headers are never counted. */
export function changedLines(patch: string): string[] {
  const out: string[] = [];
  let inHunk = false;
  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith('@@')) {
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    if (line.startsWith('+') || line.startsWith('-')) out.push(line.slice(1));
  }
  return out;
}

interface JsonChange {
  path: string[];
  kind: 'added' | 'removed' | 'changed';
  before: unknown;
  after: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Leaf-level structural diff; returns null when it exceeds the change cap. */
function diffJson(before: unknown, after: unknown): JsonChange[] | null {
  const out: JsonChange[] = [];
  const walk = (a: unknown, b: unknown, at: string[]): boolean => {
    if (out.length > MAX_JSON_CHANGES) return false;
    if (isPlainObject(a) && isPlainObject(b)) {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const inA = Object.hasOwn(a, key);
        const inB = Object.hasOwn(b, key);
        if (!inA) out.push({ path: [...at, key], kind: 'added', before: undefined, after: b[key] });
        else if (!inB) out.push({ path: [...at, key], kind: 'removed', before: a[key], after: undefined });
        else if (!walk(a[key], b[key], [...at, key])) return false;
      }
      return true;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path: at, kind: 'changed', before: a, after: b });
    return true;
  };
  return walk(before, after, []) && out.length <= MAX_JSON_CHANGES ? out : null;
}

function isStringChange(change: JsonChange): boolean {
  return change.kind === 'changed' && typeof change.before === 'string' && typeof change.after === 'string';
}

/**
 * A plain registry semver range (`^1.2.3`, `~1.2.3`, `1.2.3`, `>=1.2.3 <2`). Protocol specs such as
 * `github:`, `file:`, `link:`, `workspace:`, `npm:` aliases, URLs and git refs are rejected.
 */
export function isSemverRange(value: unknown): boolean {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100) return false;
  if (!/\d/.test(value) || /[:/#@\\]/.test(value)) return false;
  return semver.validRange(value) !== null;
}

function isAllowedRangeChange(change: JsonChange): boolean {
  return isSemverRange(change.before) && isSemverRange(change.after);
}

function isAdvisoryPackageKey(key: string, advisoryPackage: string): boolean {
  return key === `node_modules/${advisoryPackage}` || key.endsWith(`/node_modules/${advisoryPackage}`);
}

/** package-lock v2/v3 `packages` map and v1 `dependencies` tree: only the advisory package's version fields. */
function isAllowedLockfileChange(change: JsonChange, advisoryPackage: string): boolean {
  if (!isStringChange(change)) return false;
  const p = change.path;
  if (p[0] === 'packages') {
    if (p.length === 3) return isAdvisoryPackageKey(p[1]!, advisoryPackage) && VERSION_FIELDS.has(p[2]!);
    // Root entry's declared range for the advisory package (mirrors package.json).
    if (p.length === 4) {
      return p[1] === '' && DEPENDENCY_MAPS.has(p[2]!) && p[3] === advisoryPackage && isAllowedRangeChange(change);
    }
    return false;
  }
  if (p[0] === 'dependencies') {
    // v1: dependencies.<name>(.dependencies.<name>)*.<field> or ….<name>.requires.<advisory>
    let i = 0;
    let lastName: string | null = null;
    while (i + 1 < p.length && p[i] === 'dependencies') {
      lastName = p[i + 1]!;
      i += 2;
    }
    const rest = p.slice(i);
    if (lastName === null) return false;
    if (rest.length === 1) return lastName === advisoryPackage && VERSION_FIELDS.has(rest[0]!);
    if (rest.length === 2) return rest[0] === 'requires' && rest[1] === advisoryPackage;
    return false;
  }
  return false;
}

function isAllowedPackageJsonChange(change: JsonChange, advisoryPackage: string): boolean {
  return (
    isStringChange(change) &&
    change.path.length === 2 &&
    DEPENDENCY_MAPS.has(change.path[0]!) &&
    change.path[1] === advisoryPackage &&
    isAllowedRangeChange(change)
  );
}

function parseJson(text: string | null | undefined): { ok: true; value: unknown } | { ok: false } {
  if (typeof text !== 'string') return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

/**
 * `neutral` = a newly added, data-free test file outside SOURCE_ROOTS: it cannot change production
 * state, so it neither makes a patch stateful nor counts as the stateless change itself.
 */
type FileVerdict = { kind: 'stateless' | 'stateful' | 'neutral'; reason: string };

/** First data marker found in the changed lines, joined so multi-line statements are caught. */
function findDataMarker(lines: readonly string[]): RegExp | undefined {
  const text = lines.join('\n');
  return DATA_MARKERS.find((regex) => regex.test(text));
}

function classifyDependencyFile(file: DiffFile, advisoryPackage: string | null, kind: 'package.json' | 'lockfile'): FileVerdict {
  const label = `${file.path}: dependency file`;
  if (!advisoryPackage) return { kind: 'stateful', reason: `${label} changed but no advisory package is known` };
  const before = parseJson(file.before);
  const after = parseJson(file.after);
  if (!before.ok || !after.ok) return { kind: 'stateful', reason: `${label} could not be read or parsed as JSON` };
  const changes = diffJson(before.value, after.value);
  if (changes === null) return { kind: 'stateful', reason: `${label} has too many changes to verify` };
  const allowed = kind === 'lockfile' ? isAllowedLockfileChange : isAllowedPackageJsonChange;
  const offending = changes.filter((change) => !allowed(change, advisoryPackage));
  if (offending.length > 0) {
    const shown = offending
      .slice(0, 3)
      .map((change) => `${change.kind} ${change.path.join('.') || '(root)'}`)
      .join(', ');
    return {
      kind: 'stateful',
      reason: `${label} changes more than version/resolved/integrity of '${advisoryPackage}' (${shown}${offending.length > 3 ? ', …' : ''})`,
    };
  }
  return { kind: 'stateless', reason: `${label} only bumps version fields of advisory package '${advisoryPackage}'` };
}

function classifyFile(
  file: DiffFile,
  manifest: ClassifierManifestView,
  advisoryPackage: string | null,
  protectedPaths: readonly string[],
): FileVerdict {
  const where = file.path || '(empty path)';
  if (!isSafeRelativePath(file.path)) return { kind: 'stateful', reason: `${where}: path is not a plain relative path` };
  // Globs' `**` does not cross dot segments, so hidden dirs/files could dodge protectedPaths: reject them all.
  if (file.path.split('/').some((segment) => segment.startsWith('.'))) {
    return { kind: 'stateful', reason: `${where}: path has a dot segment (hidden file or directory)` };
  }
  if (file.binary) return { kind: 'stateful', reason: `${where}: binary change` };
  if (file.status === 'R' || file.status === 'C') {
    return { kind: 'stateful', reason: `${where}: ${file.status === 'R' ? 'renamed' : 'copied'} from ${file.oldPath ?? 'unknown'}` };
  }
  if (file.status === 'D') return { kind: 'stateful', reason: `${where}: file deleted` };
  if (file.status !== 'M' && file.status !== 'A') return { kind: 'stateful', reason: `${where}: unsupported change status '${file.status}'` };
  if (!REGULAR_FILE_MODES.has(file.mode)) return { kind: 'stateful', reason: `${where}: not a regular file (mode ${file.mode || 'unknown'})` };
  if (file.status === 'M' && (file.oldMode === undefined || !REGULAR_FILE_MODES.has(file.oldMode))) {
    return { kind: 'stateful', reason: `${where}: base version is not a regular file (mode ${file.oldMode ?? 'unknown'})` };
  }
  if (matchesAnyGlob(file.path, protectedPaths)) return { kind: 'stateful', reason: `${where}: matches protectedPaths` };
  if (matchesAnyGlob(file.path, manifest.statePaths)) return { kind: 'stateful', reason: `${where}: matches manifest statePaths` };

  // Rule 1: dependency manifests (modify only; a new package.json/lockfile is not a version bump).
  const isPackageJson = PACKAGE_JSON_REGEX.test(file.path);
  const isLockfile = NPM_LOCKFILE_REGEX.test(file.path);
  if (isPackageJson || isLockfile) {
    if (file.status !== 'M') return { kind: 'stateful', reason: `${where}: dependency file added, not a version bump` };
    return classifyDependencyFile(file, advisoryPackage, isLockfile ? 'lockfile' : 'package.json');
  }

  if (!SOURCE_FILE_REGEX.test(file.path)) return { kind: 'stateful', reason: `${where}: file type matches no stateless rule` };
  const lines = changedLines(file.patch);
  if (lines.length === 0) return { kind: 'stateful', reason: `${where}: no changed lines could be read from the diff` };
  const marker = findDataMarker(lines);
  if (marker) return { kind: 'stateful', reason: `${where}: changed lines touch data, schema or storage (${marker.source.slice(0, 60)})` };
  const effectiveSourceRoots = resolveClassifierSourceRoots(manifest.sourceRoots);
  const inSourceRoot = effectiveSourceRoots.some((root) => file.path.startsWith(root));

  // Neutral: a new regular test file outside the source dir with no data markers.
  if (!inSourceRoot && file.status === 'A' && file.mode === '100644' && matchesAnyGlob(file.path, NEUTRAL_TEST_GLOBS)) {
    return { kind: 'neutral', reason: `${where}: added test file outside the source dir with no data markers` };
  }

  // Rule 2: source file in the target's source dir.
  if (!inSourceRoot) {
    return { kind: 'stateful', reason: `${where}: source file outside the target source dir (${effectiveSourceRoots.join(', ')})` };
  }
  return { kind: 'stateless', reason: `${where}: source change outside statePaths/protectedPaths with no data markers` };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function classifyChange(input: {
  files: readonly DiffFile[];
  manifest: ClassifierManifestView;
  advisoryPackage: string | null;
  protectedPaths: readonly string[];
}): ChangeClassification {
  if (input.files.length === 0) return { changeClass: 'stateful', reasons: ['Empty diff: nothing to prove stateless'] };
  const verdicts = input.files.map((file) => classifyFile(file, input.manifest, input.advisoryPackage, input.protectedPaths));
  const failing = verdicts.filter((verdict) => verdict.kind === 'stateful');
  const stateless = verdicts.filter((verdict) => verdict.kind === 'stateless');
  // Neutral test files alone prove nothing: at least one positively stateless change is required.
  const testOnly = failing.length === 0 && stateless.length === 0;
  const shown = [
    ...(testOnly ? ['Only neutral test files changed: no stateless code change to classify'] : []),
    ...(failing.length > 0 ? failing : verdicts).map((verdict) => clip(verdict.reason)),
  ];
  const reasons = shown.length > MAX_REASONS ? [...shown.slice(0, MAX_REASONS), `… ${shown.length - MAX_REASONS} more`] : shown;
  return { changeClass: failing.length > 0 || testOnly ? 'stateful' : 'stateless', reasons };
}

/** What P2 needs from a (P3) AutonomyPolicy. */
export interface AutonomyPolicyView {
  policyId: string;
  level2Enabled: boolean;
  effectiveFrom: string;
  expiresAt: string;
  revokedAt: string | null;
  /** Added on top of DEFAULT_PROTECTED_PATHS. */
  protectedPaths: readonly string[];
}

export interface AutonomyPolicyReader {
  findActiveForTarget(orgId: string, targetId: string, nowIso: string): Promise<AutonomyPolicyView | null>;
}

/** P2: no autonomy policy exists yet, so every patch ends at level 3. P3 replaces this. */
export function createNullAutonomyPolicyReader(): AutonomyPolicyReader {
  return {
    async findActiveForTarget() {
      return null;
    },
  };
}

/** Effective protectedPaths and where they came from (recorded on the Trust Report). */
export function resolveProtectedPaths(policy: AutonomyPolicyView | null): { paths: string[]; source: string } {
  if (!policy || policy.protectedPaths.length === 0) {
    return { paths: [...DEFAULT_PROTECTED_PATHS], source: 'protectedPaths: built-in defaults (changeClassifier.ts); no AutonomyPolicy list' };
  }
  return {
    paths: [...new Set([...DEFAULT_PROTECTED_PATHS, ...policy.protectedPaths])],
    source: `protectedPaths: built-in defaults + AutonomyPolicy ${policy.policyId}`,
  };
}

export function decideAutonomyLevel(input: {
  verified: boolean;
  changeClass: ChangeClass | null;
  policy: AutonomyPolicyView | null;
  /** `deployment` is the (P3) manifest block that makes a canary possible. */
  manifest: ClassifierManifestView & { deployment?: unknown };
  nowIso: string;
}): { level: AutonomyLevel; reason: string } {
  const level3 = (reason: string) => ({ level: 3 as const, reason });
  if (input.verified !== true) return level3('Trust Gate verdict is not verified; propose only (Draft PR)');
  if (input.changeClass !== 'stateless') {
    return level3(input.changeClass === 'stateful' ? 'Change is stateful; propose only (Draft PR)' : 'Change is not classified; propose only');
  }
  const { policy } = input;
  if (!policy) return level3('No active AutonomyPolicy for this target; level 2 is not enabled');
  if (policy.level2Enabled !== true) return level3(`AutonomyPolicy ${policy.policyId} does not enable level 2`);
  const now = Date.parse(input.nowIso);
  const from = Date.parse(policy.effectiveFrom);
  const until = Date.parse(policy.expiresAt);
  if (Number.isNaN(now) || Number.isNaN(from) || Number.isNaN(until)) {
    return level3(`AutonomyPolicy ${policy.policyId} validity window could not be evaluated`);
  }
  if (policy.revokedAt !== null) return level3(`AutonomyPolicy ${policy.policyId} is revoked`);
  if (now < from || now >= until) return level3(`AutonomyPolicy ${policy.policyId} is outside its validity window`);
  if (input.manifest.deployment === undefined || input.manifest.deployment === null) {
    return level3('Target manifest has no deployment block; canary is not possible');
  }
  return { level: 2, reason: `verified + stateless + AutonomyPolicy ${policy.policyId} level 2 + deployment block: canary deploy` };
}

export interface ChangeAssessment {
  changeClass: ChangeClass;
  changeClassReasons: string[];
  autonomyLevel: AutonomyLevel;
  autonomyReason: string;
  warnings: string[];
}

/** Classification + level + the declared-vs-actual warning. `declaredChangeKind` never feeds the class. */
export function assessChange(input: {
  files: readonly DiffFile[];
  manifest: ClassifierManifestView & { deployment?: unknown };
  advisoryPackage: string | null;
  protectedPaths: readonly string[];
  declaredChangeKind: ChangeClass | null;
  verified: boolean;
  policy: AutonomyPolicyView | null;
  nowIso: string;
}): ChangeAssessment {
  const classification = classifyChange({
    files: input.files,
    manifest: input.manifest,
    advisoryPackage: input.advisoryPackage,
    protectedPaths: input.protectedPaths,
  });
  const decision = decideAutonomyLevel({
    verified: input.verified,
    changeClass: classification.changeClass,
    policy: input.policy,
    manifest: input.manifest,
    nowIso: input.nowIso,
  });
  const warnings =
    input.declaredChangeKind !== null && input.declaredChangeKind !== classification.changeClass
      ? [`Blue declared changeKind '${input.declaredChangeKind}' but the deterministic classifier found '${classification.changeClass}'`]
      : [];
  return {
    changeClass: classification.changeClass,
    changeClassReasons: classification.reasons,
    autonomyLevel: decision.level,
    autonomyReason: decision.reason,
    warnings,
  };
}
