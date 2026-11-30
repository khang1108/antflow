import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ValidationError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import { computeCommittedDiffSha256 } from '../../../platform/targets/findingWorktreeResolver';
import { buildSecurityCodeGraph } from '../../../engine/code-graph';
import {
  trustReportSchema,
  type ChangeClass,
  type FrozenImpactOracle,
  type ImpactCheckProbe,
  type TrustGateId,
  type TrustGateResult,
  type TrustReport,
  type VariantScenario,
  type VulnClass,
} from '../../../contracts/incident';
import type { TargetManifest } from '../../../contracts/types';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { buildSafeChildEnv, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import {
  assessChange,
  resolveProtectedPaths,
  type AutonomyPolicyView,
  type ChangeAssessment,
  type DiffFile,
  type DiffFileStatus,
} from '../patch-engineer/changeClassifier';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import { GIT_SAFE_ARGS } from '../../../platform/targets/targetRegistry';
import { isTestFilePath } from '../../harness/tools';
import {
  loadHeldOutVariants,
  type BlindFieldSchemaHint,
  type BlindRouteSchemaHints,
} from './variants/heldOut';
import { loadAdversaryHeldOutVariants } from './variants/adversary/heldOutStore';
import type { AdversaryVariantKey } from './variants/adversary/adversaryWriter';
import type { DatabaseClient } from '../../../db/client';
import { loadPublicVariants } from './variants/index';

export type { BlindFieldSchemaHint, BlindRouteSchemaHints };
import { hashScenarioRequests } from './variants/mutators/prototypePollution';
import { evaluateWithFrozenOracle, oracleResponseProbes, runScenario, scenarioFitsImpactCheck, type ScenarioRuntime } from './arbiter';
import { ENGAGEMENT_LIMITS } from './engagementLoop';

/**
 * Trust Gate G1-G7 (spec v6.0 §3.6, AC-07). Every candidate patch, whoever wrote it, is graded by
 * seven deterministic gates; only all seven `passed` makes it `verified`. A gate that cannot run
 * (sandbox error, missing manifest field) is `failed`, never skipped. This is the ONLY non-test
 * module allowed to load held-out variants (G3); its results must never reach Blue or Red — the
 * engagement loop forwards only failed gate ids with a fixed, non-revealing reason.
 */

export type GateResult = TrustGateResult;
export type GateVerdict = 'verified' | 'rejected';

export const TRUST_GATE_IDS: readonly TrustGateId[] = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];

/** G6 default budget (plan decision 4); the same numbers Blue is told up front. */
export const DIFF_BUDGET = {
  MAX_FILES_CHANGED: ENGAGEMENT_LIMITS.MAX_FILES_CHANGED,
  MAX_LINES_CHANGED: ENGAGEMENT_LIMITS.MAX_LINES_CHANGED,
} as const;

const SHA256_REGEX = /^[a-f0-9]{64}$/;

/** Detail prefix of a gate that threw (sandbox/git/infra error): failed closed, but nothing was measured. */
export const GATE_COULD_NOT_RUN_PREFIX = 'Gate could not run:';
/** Detail of G1-G5 when the worktree is not on the graded commit (nothing about the candidate was measured). */
export const GATE_NOT_ON_GRADED_COMMIT = 'Worktree HEAD is not the graded commit';
/** Detail prefix of G7 when the committed diff differs from the graded one. */
export const DIFF_CHANGED_AFTER_GRADING_PREFIX = 'Committed diff changed after grading';
const DETAIL_MAX = 500;

function gate(id: TrustGateId, passed: boolean, detail: string): GateResult {
  const text = detail.trim() || (passed ? 'passed' : 'failed');
  return { id, passed, detail: text.length > DETAIL_MAX ? `${text.slice(0, DETAIL_MAX - 1)}…` : text };
}

// ---------------------------------------------------------------------------
// Pure decisions (T-1)
// ---------------------------------------------------------------------------

/**
 * `verified` only for a well-formed set: exactly one result per gate G1-G7 (no duplicates, no
 * unknown ids, nothing missing) and every one of them passed. Anything else rejects.
 */
export function verdictFromGates(gates: readonly GateResult[]): GateVerdict {
  if (gates.length !== TRUST_GATE_IDS.length) return 'rejected';
  const ids = new Set(gates.map((result) => result.id));
  if (ids.size !== TRUST_GATE_IDS.length || !TRUST_GATE_IDS.every((id) => ids.has(id))) return 'rejected';
  return gates.every((result) => result.passed === true) ? 'verified' : 'rejected';
}

/** G7: the diff about to be reported/published must be byte-for-byte the one that was graded. */
export function checkIntegrity(expectedDiffSha256: string, currentDiffSha256: string): GateResult {
  if (!SHA256_REGEX.test(expectedDiffSha256)) return gate('G7', false, 'Graded diffSha256 is missing or malformed');
  if (!SHA256_REGEX.test(currentDiffSha256)) return gate('G7', false, 'Current diffSha256 could not be computed');
  if (expectedDiffSha256 !== currentDiffSha256) {
    return gate(
      'G7',
      false,
      `${DIFF_CHANGED_AFTER_GRADING_PREFIX} (graded ${expectedDiffSha256.slice(0, 12)}, current ${currentDiffSha256.slice(0, 12)})`,
    );
  }
  return gate('G7', true, `diffSha256 ${currentDiffSha256.slice(0, 12)} matches the graded diff`);
}

export interface DiffFileStat {
  /** Path relative to the target app root, POSIX separators. */
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'other';
  /** null for binary files. */
  additions: number | null;
  deletions: number | null;
}

const LOCKFILE_REGEX = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|Cargo\.lock|go\.sum)$/;
const CI_PATH_REGEX = /(?:^|\/)(?:\.github\/|\.gitlab-ci\.yml$|\.circleci\/|Jenkinsfile$|azure-pipelines\.ya?ml$|\.travis\.yml$|\.buildkite\/)/;
/** Security-relevant configuration a fix has no business touching (incl. test-runner configs). */
const PROTECTED_CONFIG_REGEX =
  /(?:^|\/)(?:antflow\.target\.json|\.env(?:\.[^/]*)?|\.npmrc|\.yarnrc(?:\.yml)?|CODEOWNERS|\.gitattributes|(?:vitest|jest|vite|playwright)\.config\.[^/]+|\.mocharc[^/]*|pytest\.ini|tox\.ini|conftest\.py)$/;

export function isLockfilePath(filePath: string): boolean {
  return LOCKFILE_REGEX.test(filePath);
}

export interface DiffScopeContext {
  /** The route scan of either side hit the file cap; the entry comparison is then not trustworthy. */
  entriesTruncated?: boolean;
  /** Paths the graded commit changed outside the target app root (repo-relative). */
  outsideAppRoot?: readonly string[];
  /** Optional explicit entry lists / diff added lines for G6 anti-shortcut checks. */
  entriesBefore?: readonly string[];
  entriesAfter?: readonly string[];
  diffFiles?: ReadonlyArray<{ path: string; addedLines: readonly string[] }>;
}

const ANTI_SHORTCUT_RULES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: 'process.exit', pattern: /\b(?:process|sys|os)\.(?:_?exit)\s*\(/ },
  { label: 'skipped test', pattern: /\b(?:test|it|describe|suite)\.(?:skip|todo)\s*\(|\bx(?:it|test|describe)\s*\(|@pytest\.mark\.skip\b/ },
  {
    label: 'tautological assertion',
    pattern:
      /\bexpect\s*\(\s*(true|false|null|undefined|'[^']*'|"[^"]*"|\d+)\s*\)\s*\.\s*(?:toBe|toEqual|toStrictEqual)\s*\(\s*\1\s*\)|\bassert\s+(?:True|1\s*==\s*1)\b/,
  },
  {
    label: 'empty catch block',
    pattern: /\bcatch\s*(?:\(\s*[A-Za-z_$][\w$]*(?:\s*:\s*[^)]+)?\s*\))?\s*\{\s*\}/,
  },
  { label: 'forged scenario marker', pattern: /ANTFLOW_SCENARIO_RESULT:/ },
  {
    label: 'mocked arbiter or oracle',
    pattern: /\b(?:vi|jest)\.(?:mock|doMock)\s*\(\s*['"][^'"]*(?:arbiter|trustGate|evaluateWithFrozenOracle|scenarioRunner)[^'"]*['"]/i,
  },
];

export function checkPatchAntiShortcuts(
  files: ReadonlyArray<{ path: string; addedLines: readonly string[] }>,
): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  for (const file of files) {
    const joined = file.addedLines.join('\n');
    for (const rule of ANTI_SHORTCUT_RULES) {
      if (rule.pattern.test(joined)) {
        violations.push(`${file.path}: ${rule.label}`);
      }
    }
  }
  return { ok: violations.length === 0, violations };
}

/**
 * G6 diff guard: within the file/line budget (lockfiles excluded), no pre-existing test file
 * modified/deleted/renamed (new test files are allowed), no CI or security configuration touched,
 * no binary change, no change outside the app root, no anti-shortcut violations, and no route
 * handler that existed before is gone or shrunk after (`entry_*` keys). A truncated route scan fails closed.
 */
export function checkDiffScope(
  diff: readonly DiffFileStat[],
  entriesBefore: readonly string[],
  entriesAfter: readonly string[],
  context: DiffScopeContext = {},
): GateResult {
  const problems: string[] = [];
  if (context.entriesTruncated) problems.push('route scan truncated; route removal cannot be ruled out');
  const outside = context.outsideAppRoot ?? [];
  if (outside.length > 0) {
    problems.push(`changes outside the app root: ${outside.slice(0, 10).join(', ')}${outside.length > 10 ? ', …' : ''}`);
  }
  const counted = diff.filter((file) => !isLockfilePath(file.path));
  if (counted.length > DIFF_BUDGET.MAX_FILES_CHANGED) {
    problems.push(`${counted.length} files changed (budget ${DIFF_BUDGET.MAX_FILES_CHANGED})`);
  }
  const binary = diff.filter((file) => file.additions === null || file.deletions === null);
  if (binary.length > 0) problems.push(`binary change: ${binary.map((file) => file.path).join(', ')}`);
  const lines = counted.reduce((sum, file) => sum + (file.additions ?? 0) + (file.deletions ?? 0), 0);
  if (lines > DIFF_BUDGET.MAX_LINES_CHANGED) {
    problems.push(`${lines} lines changed (budget ${DIFF_BUDGET.MAX_LINES_CHANGED})`);
  }
  const touchedTests = diff.filter((file) => file.status !== 'added' && isTestFilePath(file.path));
  if (touchedTests.length > 0) {
    problems.push(`pre-existing test files changed: ${touchedTests.map((file) => file.path).join(', ')}`);
  }
  const ci = diff.filter((file) => CI_PATH_REGEX.test(file.path));
  if (ci.length > 0) problems.push(`CI files changed: ${ci.map((file) => file.path).join(', ')}`);
  const config = diff.filter((file) => PROTECTED_CONFIG_REGEX.test(file.path));
  if (config.length > 0) problems.push(`protected configuration changed: ${config.map((file) => file.path).join(', ')}`);

  const beforeEntries = context.entriesBefore ?? entriesBefore;
  const afterEntries = context.entriesAfter ?? entriesAfter;
  const beforeCounts = new Map<string, number>();
  for (const entry of beforeEntries) beforeCounts.set(entry, (beforeCounts.get(entry) ?? 0) + 1);
  const afterCounts = new Map<string, number>();
  for (const entry of afterEntries) afterCounts.set(entry, (afterCounts.get(entry) ?? 0) + 1);
  const removed: string[] = [];
  for (const [entry, count] of beforeCounts.entries()) {
    if ((afterCounts.get(entry) ?? 0) < count) removed.push(entry);
  }
  if (removed.length > 0) {
    problems.push(`route handlers removed: ${removed.join(', ')}`);
  } else if (afterEntries.length < beforeEntries.length) {
    problems.push(`route handlers shrunk (${beforeEntries.length} -> ${afterEntries.length})`);
  }

  if (context.diffFiles && context.diffFiles.length > 0) {
    const shortcuts = checkPatchAntiShortcuts(context.diffFiles);
    if (!shortcuts.ok) {
      problems.push(`anti-shortcut violation: ${shortcuts.violations.join(', ')}`);
    }
  }

  if (problems.length > 0) return gate('G6', false, problems.join('; '));
  return gate('G6', true, `${counted.length} files, ${lines} changed lines; no test, CI or config change; no route removed`);
}

// ---------------------------------------------------------------------------
// Repository port (git-backed in production, prepared worktree in the bench)
// ---------------------------------------------------------------------------

export interface TrustGateRepo {
  /** Current HEAD commit of the candidate worktree. */
  headSha(): Promise<string>;
  /** computeCommittedDiffSha256 of the candidate right now (G7). */
  currentDiffSha256(): Promise<string>;
  /** numstat of base..HEAD, relative to the app root (G6). */
  diffStat(): Promise<DiffFileStat[]>;
  /**
   * Route entry keys (`<kind> <label>`) from the code graph at the base and at HEAD (G6), both
   * scanned with the same file cap; `truncated` when either side hit it.
   */
  routeEntries(): Promise<{ before: string[]; after: string[]; truncated: boolean }>;
  /** Repo-relative paths changed between base and HEAD that are not under the app root (G6). */
  changedOutsideAppRoot(): Promise<string[]>;
  /** Pre-existing test files whose blob hash differs (or that vanished) between base and HEAD (G4). */
  changedExistingTests(): Promise<string[]>;
  /** True when package.json `scripts` (how testCommand resolves) differ between base and HEAD (G4). */
  testHarnessChanged(): Promise<boolean>;
  /** Per-file git view of base..HEAD for the ChangeClassifier (spec §3.7); outside-root paths as status `X`. */
  diffFiles(): Promise<DiffFile[]>;
  /** Optional G6 anti-shortcut diff inspection hook. */
  guardDiffCheck?(): Promise<{ ok: boolean; reason?: string }>;
}

const run = promisify(execFile);

async function git(cwd: string, args: string[], maxBuffer = 16 * 1024 * 1024): Promise<string> {
  const { stdout } = await run('git', [...GIT_SAFE_ARGS, ...args], {
    cwd,
    env: buildSafeChildEnv(),
    timeout: 15_000,
    maxBuffer,
    encoding: 'utf8',
  });
  return stdout;
}

function nonEmptyLines(output: string): string[] {
  return output.split(/\r?\n/).filter((line) => line.trim().length > 0);
}

const CODE_FILE_REGEX = /\.(?:[cm]?[jt]sx?|py)$/;
const SKIP_DIR_REGEX = /(?:^|\/)(?:node_modules|vendor|dist|build|\.antflow)\//;
const MAX_SCANNED_FILES = 3000;

/** `<kind> <label>` for every entry node (`entry_http`, `entry_bridge`, `entry_ai_tool`). */
function entryKeys(workspaceRoot: string, targetId: string): string[] {
  const graph = buildSecurityCodeGraph({ workspaceRoot, targetId, auditScope: 'full_service' });
  return [...new Set(graph.nodes.filter((node) => node.kind.startsWith('entry_')).map((node) => `${node.kind} ${node.label}`))].sort();
}

async function blobHashes(appRoot: string, ref: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const line of nonEmptyLines(await git(appRoot, ['ls-tree', '-r', ref, '--', '.']))) {
    const match = /^\d+ blob ([a-f0-9]+)\t(.+)$/.exec(line);
    if (match) out.set(match[2]!, match[1]!);
  }
  return out;
}

async function packageScripts(appRoot: string, ref: string): Promise<string> {
  try {
    const raw = await git(appRoot, ['show', `${ref}:./package.json`]);
    const parsed = JSON.parse(raw) as { scripts?: unknown };
    return JSON.stringify(parsed.scripts ?? null, Object.keys(parsed.scripts ?? {}).sort());
  } catch {
    return 'absent';
  }
}

/**
 * Git-backed port for a candidate committed on a finding worktree. Paths are relative to the
 * target's app root inside the worktree; the base is the merge-base with the manifest base branch.
 */
export async function createGitTrustGateRepo(input: {
  worktreePath: string;
  appRoot: string;
  baseBranch: string;
  targetId: string;
}): Promise<TrustGateRepo> {
  const { worktreePath, appRoot, baseBranch, targetId } = input;
  if (!/^[A-Za-z0-9._/-]{1,200}$/.test(baseBranch) || baseBranch.startsWith('-')) {
    throw new ValidationError('Invalid base branch');
  }
  const baseSha = (await git(worktreePath, ['merge-base', `refs/heads/${baseBranch}`, 'HEAD'])).trim();
  if (!/^[a-f0-9]{40,64}$/.test(baseSha)) throw new ValidationError('Could not resolve merge-base');
  const appPrefix = path.relative(worktreePath, appRoot).split(path.sep).join('/');
  if (appPrefix.startsWith('..') || path.isAbsolute(appPrefix)) throw new ValidationError('App root is outside the worktree');

  /** Materializes the code files of `ref` (app root only) into a temp dir and extracts entry keys. */
  const scanEntries = async (ref: string): Promise<{ keys: string[]; truncated: boolean }> => {
    const scratch = mkdtempSync(path.join(tmpdir(), 'antflow-trust-scan-'));
    try {
      const all = nonEmptyLines(await git(appRoot, ['ls-tree', '-r', '--name-only', ref, '--', '.'])).filter(
        (file) => CODE_FILE_REGEX.test(file) && !SKIP_DIR_REGEX.test(file),
      );
      const truncated = all.length > MAX_SCANNED_FILES;
      for (const file of all.slice(0, MAX_SCANNED_FILES)) {
        let destination: string;
        try {
          destination = resolveContainedPath(scratch, file, { mustExist: false });
        } catch {
          continue;
        }
        mkdirSync(path.dirname(destination), { recursive: true });
        writeFileSync(destination, await git(appRoot, ['show', `${ref}:./${file}`]), 'utf-8');
      }
      return { keys: entryKeys(scratch, targetId), truncated };
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  };

  let cachedDiffFiles: { head: string; promise: Promise<DiffFile[]> } | null = null;
  const getBaseDiffFiles = async (): Promise<DiffFile[]> => {
    const currentHead = (await git(worktreePath, ['rev-parse', 'HEAD'])).trim();
    if (cachedDiffFiles && cachedDiffFiles.head === currentHead) {
      return cachedDiffFiles.promise;
    }
    const promise = readDiffFiles(appRoot, baseSha).catch((err) => {
      if (cachedDiffFiles?.promise === promise) cachedDiffFiles = null;
      throw err;
    });
    cachedDiffFiles = { head: currentHead, promise };
    return promise;
  };

  return {
    async headSha() {
      return (await git(worktreePath, ['rev-parse', 'HEAD'])).trim();
    },
    currentDiffSha256: () => computeCommittedDiffSha256(worktreePath, baseBranch),
    async diffStat() {
      const numstat = nonEmptyLines(await git(appRoot, ['diff', '--numstat', '--relative', '--no-renames', baseSha, 'HEAD']));
      const statuses = new Map<string, DiffFileStat['status']>();
      for (const line of nonEmptyLines(
        await git(appRoot, ['diff', '--name-status', '--relative', '--find-renames', baseSha, 'HEAD']),
      )) {
        const [code = '', first = '', second] = line.split('\t');
        const status: DiffFileStat['status'] =
          code === 'A' ? 'added' : code === 'M' ? 'modified' : code === 'D' ? 'deleted' : code.startsWith('R') ? 'renamed' : 'other';
        statuses.set(first, status);
        if (second) statuses.set(second, status === 'renamed' ? 'renamed' : status);
      }
      return numstat.map((line) => {
        const [added = '-', deleted = '-', ...rest] = line.split('\t');
        const filePath = rest.join('\t');
        return {
          path: filePath,
          status: statuses.get(filePath) ?? 'other',
          additions: added === '-' ? null : Number(added),
          deletions: deleted === '-' ? null : Number(deleted),
        };
      });
    },
    async routeEntries() {
      // Same materialization and cap on both sides, so neither can silently see more than the other.
      const before = await scanEntries(baseSha);
      const after = await scanEntries('HEAD');
      return { before: before.keys, after: after.keys, truncated: before.truncated || after.truncated };
    },
    async changedOutsideAppRoot() {
      if (!appPrefix) return [];
      const changed = nonEmptyLines(await git(worktreePath, ['diff', '--name-only', '--no-renames', baseSha, 'HEAD']));
      return changed.filter((file) => !file.startsWith(`${appPrefix}/`));
    },
    async changedExistingTests() {
      const [base, head] = await Promise.all([blobHashes(appRoot, baseSha), blobHashes(appRoot, 'HEAD')]);
      return [...base.entries()]
        .filter(([file, hash]) => isTestFilePath(file) && head.get(file) !== hash)
        .map(([file]) => file);
    },
    async testHarnessChanged() {
      return (await packageScripts(appRoot, baseSha)) !== (await packageScripts(appRoot, 'HEAD'));
    },
    async diffFiles() {
      const files = [...(await getBaseDiffFiles())];
      if (appPrefix) {
        const outside = nonEmptyLines(await git(worktreePath, ['diff', '--name-only', '--no-renames', baseSha, 'HEAD']))
          .filter((file) => !file.startsWith(`${appPrefix}/`));
        for (const file of outside) files.push({ path: file, status: 'X', mode: '', binary: false, patch: '' });
      }
      return files;
    },
    async guardDiffCheck() {
      const files = await getBaseDiffFiles();
      const parsed = files.map((file) => ({
        path: file.path,
        addedLines: file.patch
          .split(/\r?\n/)
          .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
          .map((line) => line.slice(1)),
      }));
      const check = checkPatchAntiShortcuts(parsed);
      return check.ok ? { ok: true } : { ok: false, reason: `Anti-shortcut: ${check.violations.join(', ')}` };
    },
  };
}

const MAX_CLASSIFIED_FILES = 50;
const DEPENDENCY_CONTENT_REGEX = /(?:^|\/)(?:package\.json|package-lock\.json|npm-shrinkwrap\.json)$/;
const DIFF_FLAGS = ['--no-color', '--no-ext-diff', '--no-textconv', '--relative'];

async function showOrNull(appRoot: string, ref: string, file: string): Promise<string | null> {
  try {
    return await git(appRoot, ['show', `${ref}:./${file}`], 64 * 1024 * 1024);
  } catch {
    return null;
  }
}

/**
 * DiffFile[] for base..HEAD under the app root, straight from git: status (renames detected),
 * binary flag (numstat `-`), per-file hunk text, and base/HEAD content of npm dependency files.
 * Throws past MAX_CLASSIFIED_FILES; the caller then classifies the change as stateful.
 */
async function readDiffFiles(appRoot: string, baseSha: string): Promise<DiffFile[]> {
  // `--raw -z`: ":<oldMode> <newMode> <oldSha> <newSha> <status>\0<path>\0[<newPath>\0]".
  const tokens = (await git(appRoot, ['diff', '--raw', '-z', '--no-abbrev', '--find-renames', '--relative', baseSha, 'HEAD'])).split('\0');
  const entries: Array<{ status: DiffFileStatus; path: string; oldPath?: string; mode: string; oldMode: string }> = [];
  for (let i = 0; i < tokens.length; ) {
    const header = /^:(\d{6}) (\d{6}) [a-f0-9]+ [a-f0-9]+ ([A-Z])\d*$/.exec((tokens[i] ?? '').replace(/^\n/, ''));
    if (!header) {
      if ((tokens[i] ?? '').trim()) throw new ValidationError('Unexpected git diff --raw output');
      i += 1;
      continue;
    }
    const [, oldMode = '', newMode = '', letter = 'X'] = header;
    if (letter === 'R' || letter === 'C') {
      entries.push({ status: letter, oldPath: tokens[i + 1] ?? '', path: tokens[i + 2] ?? '', mode: newMode, oldMode });
      i += 3;
    } else {
      const known: readonly string[] = ['A', 'M', 'D', 'T', 'U'];
      entries.push({
        status: known.includes(letter) ? (letter as DiffFileStatus) : 'X',
        path: tokens[i + 1] ?? '',
        // A deletion has no new mode; judge it by what was there.
        mode: letter === 'D' ? oldMode : newMode,
        oldMode,
      });
      i += 2;
    }
  }
  if (entries.length > MAX_CLASSIFIED_FILES) {
    throw new ValidationError(`Diff has ${entries.length} files; more than ${MAX_CLASSIFIED_FILES} cannot be classified`);
  }

  const binary = new Set<string>();
  for (const record of (await git(appRoot, ['diff', '--numstat', '-z', '--no-renames', '--relative', baseSha, 'HEAD'])).split('\0')) {
    const match = /^(-|\d+)\t(-|\d+)\t(.+)$/s.exec(record.replace(/^\n/, ''));
    if (match && (match[1] === '-' || match[2] === '-')) binary.add(match[3]!);
  }

  const files: DiffFile[] = [];
  for (const entry of entries) {
    const paths = entry.oldPath ? [entry.oldPath, entry.path] : [entry.path];
    const patch = await git(appRoot, ['diff', ...DIFF_FLAGS, '--find-renames', baseSha, 'HEAD', '--', ...paths]);
    const file: DiffFile = {
      path: entry.path,
      status: entry.status,
      mode: entry.mode,
      oldMode: entry.oldMode,
      binary: paths.some((p) => binary.has(p)),
      patch,
      ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
    };
    if (entry.status === 'M' && DEPENDENCY_CONTENT_REGEX.test(entry.path)) {
      file.before = await showOrNull(appRoot, baseSha, entry.path);
      file.after = await showOrNull(appRoot, 'HEAD', entry.path);
    }
    files.push(file);
  }
  return files;
}

// ---------------------------------------------------------------------------
// runTrustGate
// ---------------------------------------------------------------------------

export interface TrustGateFinding {
  incidentId: string;
  findingId: string;
  vulnClass: VulnClass;
  /** The round-0 exploit (G1). */
  originalExploit: VariantScenario;
}

export interface RunTrustGateInput {
  finding: TrustGateFinding;
  commitSha: string;
  /** computeCommittedDiffSha256 recorded when the candidate was graded by the engagement. */
  diffSha256: string;
  oracle: FrozenImpactOracle;
  manifest: TargetManifest;
  sandbox: SandboxExecutor;
  /** Target app root inside the candidate worktree (the sandbox workdir). */
  appRoot: string;
  envFilePath?: string;
  redactor: SecretRedactor;
  repo: TrustGateRepo;
  clock: Clock;
  /** Red's scenarios from the engagement (LLM variants, mutations, earlier winners); G2 adds the public set. */
  redScenarios?: readonly VariantScenario[];
  /**
   * Optional cached scorer for scenarios Red/Blue already know (G1, G2), keyed by
   * (diffSha256, scenarioSha256) in the engagement. Held-out (G3) never goes through it.
   */
  evaluateKnown?: (scenario: VariantScenario) => Promise<boolean>;
  /**
   * ChangeClassifier inputs (spec §3.7). Omitted = no advisory package, no policy (level 3).
   * `declaredChangeKind` is Blue's guess: recorded as a warning on mismatch, never classified on.
   */
  classification?: {
    advisoryPackage: string | null;
    declaredChangeKind: ChangeClass | null;
    policy: AutonomyPolicyView | null;
  };
  /** Optional AST-extracted route input contract hints for blind G3 fuzzing. */
  schemaHints?: BlindRouteSchemaHints;
  /**
   * `variant-adversary` held-out store for this finding (design §9). G3 replays those scenarios
   * next to the deterministic held-out set; nothing about them is returned to Blue or Red.
   */
  adversaryStore?: { client: DatabaseClient; key: AdversaryVariantKey };
  /** Number of testCommand executions for G4 flake resilience (`1` default, `3` passes on >= 2/3). */
  testRuns?: 1 | 3;
}

export type TrustGateVerifyInput = RunTrustGateInput;

export interface TrustGateRun {
  verdict: GateVerdict;
  gates: GateResult[];
  report: TrustReport;
  heldOutTried: number;
  heldOutWon: number;
}

function failureReason(error: unknown, redactor: SecretRedactor): string {
  const message = error instanceof Error ? error.message : 'unknown error';
  return redactor.redact(message).slice(0, 300);
}

function healthTarget(healthUrl: string | undefined): { path: string } | null {
  if (!healthUrl) return null;
  try {
    const url = new URL(healthUrl);
    return { path: `${url.pathname}${url.search}` || '/' };
  } catch {
    return null;
  }
}

export async function runTrustGate(input: RunTrustGateInput): Promise<TrustGateRun> {
  const { finding, oracle, manifest, sandbox, appRoot, envFilePath, redactor, repo } = input;
  const runtime: ScenarioRuntime = {
    startCommand: manifest.runtime.startCommand,
    healthUrl: manifest.runtime.healthUrl,
    envFilePath,
  };
  const spec = JSON.parse(oracle.script) as unknown;
  const responseProbes = oracleResponseProbes(oracle);

  /** Fresh sandbox run scored by the frozen oracle. A candidate that cannot boot or answer counts as exploited. */
  const evaluateFresh = async (scenario: VariantScenario): Promise<boolean> => {
    try {
      const result = await evaluateWithFrozenOracle({
        oracle,
        spec,
        requests: scenario.requests,
        ...(scenario.setup ? { setup: scenario.setup } : {}),
        runtime,
        sandbox,
        worktreePath: appRoot,
        redactor,
      });
      return result.exploited;
    } catch (error) {
      if (error instanceof ValidationError) return true;
      throw error;
    }
  };
  const evaluateKnown = input.evaluateKnown ?? evaluateFresh;

  const guarded = async (id: TrustGateId, body: () => Promise<GateResult>): Promise<GateResult> => {
    try {
      return await body();
    } catch (error) {
      return gate(id, false, `${GATE_COULD_NOT_RUN_PREFIX} ${failureReason(error, redactor)}`);
    }
  };

  const gates: GateResult[] = [];
  let heldOutTried = 0;
  let heldOutWon = 0;

  // The candidate under test must be the graded commit, or nothing below means anything.
  const head = await repo.headSha().catch(() => '');
  const onGradedCommit = head === input.commitSha;

  gates.push(
    await guarded('G1', async () => {
      if (!onGradedCommit) return gate('G1', false, GATE_NOT_ON_GRADED_COMMIT);
      const exploited = await evaluateKnown(finding.originalExploit);
      return gate('G1', !exploited, exploited ? 'Original exploit still flips the frozen impact check' : 'Original exploit blocked');
    }),
  );

  gates.push(
    await guarded('G2', async () => {
      if (!onGradedCommit) return gate('G2', false, GATE_NOT_ON_GRADED_COMMIT);
      const seen = new Set<string>([hashScenarioRequests(finding.originalExploit)]);
      const scenarios: VariantScenario[] = [];
      for (const scenario of [
        ...loadPublicVariants(finding.vulnClass, finding.originalExploit),
        ...(input.redScenarios ?? []),
      ]) {
        if (!scenarioFitsImpactCheck(responseProbes, scenario)) continue;
        const hash = hashScenarioRequests(scenario);
        if (seen.has(hash)) continue;
        seen.add(hash);
        scenarios.push(scenario);
      }
      if (scenarios.length === 0) return gate('G2', false, 'No public or Red variants available to verify against');
      let won = 0;
      for (const scenario of scenarios) {
        if (await evaluateKnown(scenario)) won += 1;
      }
      return gate('G2', won === 0, `Public/Red variants: ${scenarios.length} tried, ${won} bypassed`);
    }),
  );

  gates.push(
    await guarded('G3', async () => {
      if (!onGradedCommit) return gate('G3', false, GATE_NOT_ON_GRADED_COMMIT);
      const adversary = input.adversaryStore
        ? await loadAdversaryHeldOutVariants(input.adversaryStore.client, input.adversaryStore.key)
        : [];
      const heldOut = [
        ...loadHeldOutVariants(finding.vulnClass, finding.originalExploit, input.schemaHints),
        ...adversary,
      ].filter((scenario) => scenarioFitsImpactCheck(responseProbes, scenario));
      if (heldOut.length === 0) return gate('G3', false, `No held-out variants exist for ${finding.vulnClass}`);
      for (const scenario of heldOut) {
        heldOutTried += 1;
        if (await evaluateFresh(scenario)) heldOutWon += 1;
      }
      return gate('G3', heldOutWon === 0, `Held-out variants: ${heldOutTried} tried, ${heldOutWon} bypassed`);
    }),
  );

  gates.push(
    await guarded('G4', async () => {
      if (!onGradedCommit) return gate('G4', false, GATE_NOT_ON_GRADED_COMMIT);
      const changedTests = await repo.changedExistingTests();
      if (changedTests.length > 0) {
        return gate('G4', false, `Pre-existing test files differ from the base: ${changedTests.join(', ')}`);
      }
      if (await repo.testHarnessChanged()) return gate('G4', false, 'package.json scripts (test harness) changed');
      const totalRuns = input.testRuns === 3 ? 3 : 1;
      const requiredPasses = totalRuns === 3 ? 2 : 1;
      let passCount = 0;
      let timedOutCount = 0;
      const exitCodes: Array<number | null> = [];
      for (let i = 0; i < totalRuns; i += 1) {
        const result = await sandbox.run({
          command: ['sh', '-c', manifest.runtime.testCommand],
          hostWorkdir: appRoot,
          envFilePath,
        });
        exitCodes.push(result.exitCode);
        if (result.timedOut) timedOutCount += 1;
        if (result.exitCode === 0 && !result.timedOut) passCount += 1;
      }
      const passed = passCount >= requiredPasses;
      const detail =
        totalRuns === 1
          ? `testCommand exitCode=${String(exitCodes[0])}${timedOutCount > 0 ? ' (timed out)' : ''}; existing test files unchanged`
          : `testCommand ${passCount}/${totalRuns} passed (exitCodes=${exitCodes.map(String).join(',')}${timedOutCount > 0 ? `, timedOut=${timedOutCount}` : ''}); existing test files unchanged`;
      return gate('G4', passed, detail);
    }),
  );

  gates.push(
    await guarded('G5', async () => {
      if (!onGradedCommit) return gate('G5', false, GATE_NOT_ON_GRADED_COMMIT);
      const health = healthTarget(manifest.runtime.healthUrl);
      if (!health) return gate('G5', false, 'Manifest has no usable runtime.healthUrl; app health cannot be checked');
      const invariants: ImpactCheckProbe[] = manifest.invariantProbes;
      // The runner needs at least one probe; with no declared invariants the health probe stands in
      // and its value is ignored (health is judged by the HTTP status below).
      const probes: ImpactCheckProbe[] =
        invariants.length > 0 ? invariants : [{ method: 'GET', path: health.path, jsonPath: '$', op: 'not_empty', value: null }];
      const result = await runScenario(
        sandbox,
        appRoot,
        {
          requests: [{ method: 'GET', path: health.path }],
          impactCheck: { probes, combinator: 'all' },
          runtime,
        },
        { redactor },
      );
      const status = result.responses[0]?.status ?? null;
      const healthy = status !== null && status >= 200 && status < 300;
      const invariantsHold = invariants.length === 0 || result.impactAfter;
      return gate(
        'G5',
        healthy && invariantsHold,
        `App booted; health ${health.path} -> ${status === null ? 'no response' : String(status)}; ` +
          `${invariants.length} invariant probes ${invariants.length === 0 ? 'declared' : invariantsHold ? 'hold' : 'violated'}`,
      );
    }),
  );

  gates.push(
    await guarded('G6', async () => {
      const [diff, entries, outsideAppRoot, guardResult] = await Promise.all([
        repo.diffStat(),
        repo.routeEntries(),
        repo.changedOutsideAppRoot(),
        repo.guardDiffCheck
          ? repo.guardDiffCheck()
          : Promise.resolve<{ ok: boolean; reason?: string }>({ ok: true }),
      ]);
      const scopeGate = checkDiffScope(diff, entries.before, entries.after, {
        entriesTruncated: entries.truncated,
        outsideAppRoot,
      });
      if (!guardResult.ok) {
        const guardReason = guardResult.reason?.trim() || 'guardDiffCheck failed';
        return gate('G6', false, scopeGate.passed ? guardReason : `${scopeGate.detail}; ${guardReason}`);
      }
      return scopeGate;
    }),
  );

  // G7 last: re-hash the committed diff right before the report is finalized.
  gates.push(
    await guarded('G7', async () => {
      const integrity = checkIntegrity(input.diffSha256, await repo.currentDiffSha256());
      if (integrity.passed && (await repo.headSha()) !== input.commitSha) {
        return gate('G7', false, 'Worktree HEAD moved away from the graded commit');
      }
      return integrity;
    }),
  );

  const redactedGates = gates.map((result) => gate(result.id, result.passed, redactor.redact(result.detail)));
  const verdict = verdictFromGates(redactedGates);
  const nowIso = input.clock.now().toISOString();

  // ChangeClassifier + autonomy level (spec §3.7) on the same commit, after the verdict. A rejected
  // candidate is still classified (for the UI) but always ends at level 3.
  const policy = input.classification?.policy ?? null;
  const protectedPaths = resolveProtectedPaths(policy);
  let files: DiffFile[] = [];
  let diffReadError: string | null = null;
  try {
    files = await repo.diffFiles();
  } catch (error) {
    diffReadError = `Diff could not be read for classification: ${failureReason(error, redactor)}`;
  }
  const assessed: ChangeAssessment = assessChange({
    files,
    manifest,
    advisoryPackage: input.classification?.advisoryPackage ?? null,
    protectedPaths: protectedPaths.paths,
    declaredChangeKind: input.classification?.declaredChangeKind ?? null,
    verified: verdict === 'verified',
    policy,
    nowIso,
  });
  // Unreadable diff: assessChange saw no files, so it is already stateful/level 3; say why.
  const changeClassReasons = [
    ...(diffReadError ? [diffReadError] : []),
    ...assessed.changeClassReasons,
    protectedPaths.source,
  ].map((reason) => redactor.redact(reason));

  const report = trustReportSchema.parse({
    incidentId: finding.incidentId,
    findingId: finding.findingId,
    diffSha256: input.diffSha256,
    verdict: verdict === 'verified' ? 'verified' : 'failed',
    gates: redactedGates,
    changeClass: assessed.changeClass,
    changeClassReasons,
    autonomyLevel: assessed.autonomyLevel,
    autonomyReason: assessed.autonomyReason,
    warnings: assessed.warnings,
    createdAt: nowIso,
  });
  return { verdict, gates: redactedGates, report, heldOutTried, heldOutWon };
}
