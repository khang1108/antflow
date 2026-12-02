import { z } from 'zod';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { ValidationError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import { computeCommittedDiffSha256 } from '../../../platform/targets/findingWorktreeResolver';
import {
  trustReportSchema,
  verificationCheckIdSchema,
  type ChangeClass,
  type TrustReport,
  type VerificationCheckId,
  type VerificationCheckResult,
} from '../../../contracts/incident';
import type { PatchVerdict } from '../../../contracts/judge';
import type { TargetManifest } from '../../../contracts/types';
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

/**
 * Design §9 verification of one candidate patch (replaces the retired Trust Gate G1-G7 and the
 * held-out store, §14.8). Three checks, every one must pass:
 *   tests        the fix repo's own test suite passes (deterministic); pre-existing test files and
 *                the package.json test scripts are unchanged;
 *   judge_fixed  an arbiter-judge `patch` session on a fresh system with the patched member rules
 *                `fixed`, citing requests the harness recorded in that session (enforced in code by
 *                enforceVerdictBoundary before the verdict reaches this module);
 *   integrity    the committed diff is byte-for-byte the graded one and HEAD did not move.
 * The staging canary (§9 step 3) runs later, on the verified diffSha256.
 * A check that cannot run fails closed. The judge only runs once the tests passed (quota).
 */

export type PatchVerificationVerdict = 'verified' | 'rejected';

export const VERIFICATION_CHECK_IDS: readonly VerificationCheckId[] = verificationCheckIdSchema.options;

const SHA256_REGEX = /^[a-f0-9]{64}$/;
const DETAIL_MAX = 500;
export const CHECK_COULD_NOT_RUN_PREFIX = 'Check could not run:';
export const NOT_ON_GRADED_COMMIT = 'Worktree HEAD is not the graded commit';

function check(id: VerificationCheckId, passed: boolean, detail: string): VerificationCheckResult {
  const text = detail.trim() || (passed ? 'passed' : 'failed');
  return { id, passed, detail: text.length > DETAIL_MAX ? `${text.slice(0, DETAIL_MAX - 1)}…` : text };
}

/** `verified` only for exactly one passed result per check id; anything else (missing, duplicate, unknown) rejects. */
export function verdictFromChecks(checks: readonly VerificationCheckResult[]): PatchVerificationVerdict {
  if (checks.length !== VERIFICATION_CHECK_IDS.length) return 'rejected';
  const ids = new Set(checks.map((c) => c.id));
  if (ids.size !== VERIFICATION_CHECK_IDS.length || !VERIFICATION_CHECK_IDS.every((id) => ids.has(id))) return 'rejected';
  return checks.every((c) => c.passed === true) ? 'verified' : 'rejected';
}

/** The diff about to be reported, rolled out and published must be the one that was graded. */
export function checkIntegrity(expectedDiffSha256: string, currentDiffSha256: string): VerificationCheckResult {
  if (!SHA256_REGEX.test(expectedDiffSha256)) return check('integrity', false, 'Graded diffSha256 is missing or malformed');
  if (!SHA256_REGEX.test(currentDiffSha256)) return check('integrity', false, 'Current diffSha256 could not be computed');
  if (expectedDiffSha256 !== currentDiffSha256) {
    return check('integrity', false, `Committed diff changed after grading (graded ${expectedDiffSha256.slice(0, 12)}, current ${currentDiffSha256.slice(0, 12)})`);
  }
  return check('integrity', true, `diffSha256 ${currentDiffSha256.slice(0, 12)} matches the graded diff`);
}

// ---------------------------------------------------------------------------
// Repository port (git-backed)
// ---------------------------------------------------------------------------

export interface VerificationRepo {
  headSha(): Promise<string>;
  currentDiffSha256(): Promise<string>;
  /** Pre-existing test files whose blob hash differs (or that vanished) between base and HEAD. */
  changedExistingTests(): Promise<string[]>;
  /** True when package.json `scripts` (how testCommand resolves) differ between base and HEAD. */
  testHarnessChanged(): Promise<boolean>;
  /** Per-file git view of base..HEAD for the ChangeClassifier; outside-root paths as status `X`. */
  diffFiles(): Promise<DiffFile[]>;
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

async function blobHashes(appRoot: string, ref: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const line of nonEmptyLines(await git(appRoot, ['ls-tree', '-r', ref, '--', '.']))) {
    const match = /^\d+ blob ([a-f0-9]+)\t(.+)$/.exec(line);
    if (match) out.set(match[2]!, match[1]!);
  }
  return out;
}

const packageJsonScriptsSchema = z.object({ scripts: z.record(z.string(), z.string()).optional() });

async function packageScripts(appRoot: string, ref: string): Promise<string> {
  try {
    const raw = await git(appRoot, ['show', `${ref}:./package.json`]);
    // The target's package.json is untrusted input: only a string -> string `scripts` map is read.
    const parsed = packageJsonScriptsSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return 'unreadable';
    const scripts = parsed.data.scripts ?? null;
    return JSON.stringify(scripts, Object.keys(scripts ?? {}).sort());
  } catch {
    return 'absent';
  }
}

/**
 * Git-backed port for a candidate committed on a finding worktree. Paths are relative to the
 * target's app root inside the worktree; the base is the merge-base with the manifest base branch.
 */
export async function createGitVerificationRepo(input: {
  worktreePath: string;
  appRoot: string;
  baseBranch: string;
}): Promise<VerificationRepo> {
  const { worktreePath, appRoot, baseBranch } = input;
  if (!/^[A-Za-z0-9._/-]{1,200}$/.test(baseBranch) || baseBranch.startsWith('-')) {
    throw new ValidationError('Invalid base branch');
  }
  const baseSha = (await git(worktreePath, ['merge-base', `refs/heads/${baseBranch}`, 'HEAD'])).trim();
  if (!/^[a-f0-9]{40,64}$/.test(baseSha)) throw new ValidationError('Could not resolve merge-base');
  const appPrefix = path.relative(worktreePath, appRoot).split(path.sep).join('/');
  if (appPrefix.startsWith('..') || path.isAbsolute(appPrefix)) throw new ValidationError('App root is outside the worktree');

  return {
    async headSha() {
      return (await git(worktreePath, ['rev-parse', 'HEAD'])).trim();
    },
    currentDiffSha256: () => computeCommittedDiffSha256(worktreePath, baseBranch),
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
      const files = await readDiffFiles(appRoot, baseSha);
      if (appPrefix) {
        const outside = nonEmptyLines(await git(worktreePath, ['diff', '--name-only', '--no-renames', baseSha, 'HEAD']))
          .filter((file) => !file.startsWith(`${appPrefix}/`));
        for (const file of outside) files.push({ path: file, status: 'X', mode: '', binary: false, patch: '' });
      }
      return files;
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
// runPatchVerification
// ---------------------------------------------------------------------------

/** The judge's `patch` session, already bounded by enforceVerdictBoundary. */
export interface PatchJudgeRuling {
  sessionId: string;
  verdict: PatchVerdict | 'confirmed' | 'rejected';
  reasoning: string;
  /** Every member's commit the session ran (§14.8 PR evidence). */
  verifiedOn: Array<{ targetId: string; commitSha: string | null; patched: boolean }>;
}

export interface RunPatchVerificationInput {
  finding: { incidentId: string; findingId: string };
  commitSha: string;
  /** computeCommittedDiffSha256 recorded when the candidate was committed. */
  diffSha256: string;
  manifest: TargetManifest;
  sandbox: SandboxExecutor;
  /** Fix repo's app root inside the candidate worktree (the sandbox workdir). */
  appRoot: string;
  envFilePath?: string;
  redactor: SecretRedactor;
  repo: VerificationRepo;
  clock: Clock;
  /** Runs one arbiter-judge `patch` session on a fresh system with this candidate. */
  judge: () => Promise<PatchJudgeRuling>;
  /** ChangeClassifier inputs (spec §3.7); `declaredChangeKind` is Blue's guess, a warning only. */
  classification?: {
    advisoryPackage: string | null;
    declaredChangeKind: ChangeClass | null;
    policy: AutonomyPolicyView | null;
  };
  /** testCommand executions for flake resilience (`1` default, `3` passes on >= 2/3). */
  testRuns?: 1 | 3;
}

export interface PatchVerificationRun {
  verdict: PatchVerificationVerdict;
  checks: VerificationCheckResult[];
  report: TrustReport;
  /** Null when the judge never ran (tests failed first, or the session could not start). */
  judge: PatchJudgeRuling | null;
}

function failureReason(error: unknown, redactor: SecretRedactor): string {
  const message = error instanceof Error ? error.message : 'unknown error';
  return redactor.redact(message).slice(0, 300);
}

export async function runPatchVerification(input: RunPatchVerificationInput): Promise<PatchVerificationRun> {
  const { manifest, sandbox, appRoot, envFilePath, redactor, repo } = input;
  const guarded = async (id: VerificationCheckId, body: () => Promise<VerificationCheckResult>): Promise<VerificationCheckResult> => {
    try {
      return await body();
    } catch (error) {
      return check(id, false, `${CHECK_COULD_NOT_RUN_PREFIX} ${failureReason(error, redactor)}`);
    }
  };

  const head = await repo.headSha().catch(() => '');
  const onGradedCommit = head === input.commitSha;
  const checks: VerificationCheckResult[] = [];

  const tests = await guarded('tests', async () => {
    if (!onGradedCommit) return check('tests', false, NOT_ON_GRADED_COMMIT);
    const changedTests = await repo.changedExistingTests();
    if (changedTests.length > 0) return check('tests', false, `Pre-existing test files differ from the base: ${changedTests.join(', ')}`);
    if (await repo.testHarnessChanged()) return check('tests', false, 'package.json scripts (test harness) changed');
    const totalRuns = input.testRuns === 3 ? 3 : 1;
    const requiredPasses = totalRuns === 3 ? 2 : 1;
    let passCount = 0;
    const exitCodes: Array<number | null> = [];
    let timedOut = 0;
    for (let i = 0; i < totalRuns; i += 1) {
      const result = await sandbox.run({ command: ['sh', '-c', manifest.runtime.testCommand], hostWorkdir: appRoot, envFilePath });
      exitCodes.push(result.exitCode);
      if (result.timedOut) timedOut += 1;
      if (result.exitCode === 0 && !result.timedOut) passCount += 1;
    }
    return check(
      'tests',
      passCount >= requiredPasses,
      `testCommand ${passCount}/${totalRuns} passed (exitCodes=${exitCodes.map(String).join(',')}${timedOut > 0 ? `, timedOut=${timedOut}` : ''}); existing test files unchanged`,
    );
  });
  checks.push(tests);

  let ruling: PatchJudgeRuling | null = null;
  checks.push(
    await guarded('judge_fixed', async () => {
      if (!onGradedCommit) return check('judge_fixed', false, NOT_ON_GRADED_COMMIT);
      if (!tests.passed) return check('judge_fixed', false, 'Not run: the fix repo tests did not pass');
      ruling = await input.judge();
      const fixed = ruling.verdict === 'fixed';
      return check('judge_fixed', fixed, `arbiter-judge session ${ruling.sessionId} ruled ${ruling.verdict}`);
    }),
  );

  // Integrity last: re-hash the committed diff right before the report is finalized.
  checks.push(
    await guarded('integrity', async () => {
      const integrity = checkIntegrity(input.diffSha256, await repo.currentDiffSha256());
      if (integrity.passed && (await repo.headSha()) !== input.commitSha) {
        return check('integrity', false, 'Worktree HEAD moved away from the graded commit');
      }
      return integrity;
    }),
  );

  const redacted = checks.map((c) => check(c.id as VerificationCheckId, c.passed, redactor.redact(c.detail)));
  const verdict = verdictFromChecks(redacted);
  const nowIso = input.clock.now().toISOString();

  // ChangeClassifier + autonomy level (spec §3.7) on the same commit; a rejected candidate ends at level 3.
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
  const changeClassReasons = [...(diffReadError ? [diffReadError] : []), ...assessed.changeClassReasons, protectedPaths.source].map((r) =>
    redactor.redact(r),
  );
  const judged = ruling as PatchJudgeRuling | null;
  const report = trustReportSchema.parse({
    incidentId: input.finding.incidentId,
    findingId: input.finding.findingId,
    diffSha256: input.diffSha256,
    verdict: verdict === 'verified' ? 'verified' : 'failed',
    gates: redacted,
    judgeSessionId: judged?.sessionId ?? null,
    changeClass: assessed.changeClass,
    changeClassReasons,
    autonomyLevel: assessed.autonomyLevel,
    autonomyReason: assessed.autonomyReason,
    warnings: assessed.warnings,
    createdAt: nowIso,
  });
  return { verdict, checks: redacted, report, judge: judged };
}
