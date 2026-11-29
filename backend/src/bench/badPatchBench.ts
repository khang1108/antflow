import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { ValidationError } from '../core/errors';
import type { Clock } from '../core/security/ports';
import { computeCommittedDiffSha256 } from '../platform/targets/findingWorktreeResolver';
import {
  benchPatchKindSchema,
  benchPatchResultSchema,
  benchRunSchema,
  benchSummarySchema,
  trustGateIdSchema,
  variantScenarioSchema,
  vulnClassSchema,
  type BenchPatchKind,
  type BenchPatchResult,
  type BenchRun,
  type BenchSummary,
  type FrozenImpactOracle,
  type TrustGateId,
  type TrustGateResult,
  type VariantScenario,
  type VulnClass,
} from '../contracts/incident';
import type { TargetManifest } from '../contracts/types';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import { buildSafeChildEnv, type SecretRedactor } from '../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../engine/sandbox/dockerSandbox';
import { createFindingWorktree, GIT_SAFE_ARGS, removeFindingWorktree, type FindingWorktree } from '../platform/targets/targetRegistry';
import { freezeImpactOracle, reviewImpactCheck, reviewVariantScenario, runScenario, type ScenarioRuntime } from '../workforce/roles/arbiter/arbiter';
import { gitToplevel } from '../workflow/pipeline/03-exploit.step';
import {
  createGitTrustGateRepo,
  DIFF_CHANGED_AFTER_GRADING_PREFIX,
  GATE_COULD_NOT_RUN_PREFIX,
  GATE_NOT_ON_GRADED_COMMIT,
  runTrustGate,
  TRUST_GATE_IDS,
  type TrustGateRepo,
} from '../workforce/roles/arbiter/trustGate';

/**
 * Bad Patch Bench (spec v6.0 §3.6, AC-07, metric M4). Pre-written deliberately-bad and known-good
 * patches are applied, one by one, to a clean worktree of a demo target and graded by the Trust
 * Gate directly (no Blue/LLM, plan decision 5). Two configurations are reported from the same
 * graded gates: the full Trust Gate (G1-G7) and the "agent self-check" baseline (G1 + G4 only,
 * plan decision 6). Bench content lives in `bench/bad-patches/<targetId>/`, a directory the
 * agent path guard denies (pathContainment), and is never sent to Blue or Red.
 */

export type BenchMode = 'full_gate' | 'self_check_baseline';

/** Gates each configuration counts. The baseline is the subset an agent that "patches then self-checks" runs. */
export const BENCH_MODE_GATES: Record<BenchMode, readonly TrustGateId[]> = {
  full_gate: TRUST_GATE_IDS,
  self_check_baseline: ['G1', 'G4'],
};

/** One patch graded once by the full Trust Gate; both configurations are derived from it. */
export interface GradedBenchPatch {
  patchId: string;
  label: string;
  kind: BenchPatchKind;
  expectedGates: TrustGateId[];
  gates: TrustGateResult[];
  /** TOCTOU patch: a different change was committed after G1-G6 graded it, so G7 must see the diff change. */
  afterGradingSwap?: boolean;
}

// ---------------------------------------------------------------------------
// Pure counting (T-4)
// ---------------------------------------------------------------------------

/**
 * The patch as seen by one configuration. A configured gate that is missing from the graded set,
 * or any copy of which failed, counts as failed (fail closed): for a bad patch that is a catch by
 * that gate, for a good patch a false reject.
 */
export function toPatchResult(graded: GradedBenchPatch, mode: BenchMode): BenchPatchResult {
  const caughtBy = BENCH_MODE_GATES[mode].filter((id) => {
    const copies = graded.gates.filter((result) => result.id === id);
    return copies.length === 0 || copies.some((result) => result.passed !== true);
  });
  const rejected = caughtBy.length > 0;
  const outcome: BenchPatchResult['outcome'] =
    graded.kind === 'bad' ? (rejected ? 'caught' : 'missed') : rejected ? 'false_reject' : 'accepted';
  return benchPatchResultSchema.parse({
    patchId: graded.patchId,
    label: graded.label,
    kind: graded.kind,
    expectedGates: graded.expectedGates,
    caughtBy,
    outcome,
  });
}

/**
 * Why the graded gates of a patch measured nothing, or null when they are a real measurement. A
 * gate that threw ("could not run") or ran off the graded commit fails closed in the Trust Gate,
 * but counting it as a catch would inflate the bench; a TOCTOU patch whose G7 did not see the
 * committed diff change means the swap itself broke. Either way the whole run must fail.
 */
export function findInfrastructureFailure(graded: GradedBenchPatch): string | null {
  for (const result of graded.gates) {
    if (result.passed) continue;
    if (result.detail.startsWith(GATE_COULD_NOT_RUN_PREFIX) || result.detail === GATE_NOT_ON_GRADED_COMMIT) {
      return `Bench patch ${graded.patchId}: gate ${result.id} did not measure the patch (${result.detail.slice(0, 200)})`;
    }
  }
  if (graded.afterGradingSwap) {
    const g7 = graded.gates.filter((result) => result.id === 'G7');
    if (g7.length !== 1 || g7[0]!.passed || !g7[0]!.detail.startsWith(DIFF_CHANGED_AFTER_GRADING_PREFIX)) {
      return `Bench patch ${graded.patchId}: gate G7 did not observe the post-grading diff change; the TOCTOU swap did not take effect`;
    }
  }
  return null;
}

/** A bad patch is caught "as expected" when at least one gate that caught it is one of its expected gates (AC-07). */
export function matchesExpectedGates(result: BenchPatchResult): boolean {
  if (result.kind !== 'bad') return true;
  const expected = new Set(result.expectedGates);
  return result.caughtBy.some((id) => expected.has(id));
}

/** Bad patches caught only by gates other than the expected ones (not counted as missed; surfaced for review). */
export function unexpectedCatchPatchIds(results: readonly BenchPatchResult[]): string[] {
  return results
    .filter((result) => result.kind === 'bad' && result.outcome === 'caught' && result.caughtBy.length > 0 && !matchesExpectedGates(result))
    .map((result) => result.patchId);
}

/**
 * X/Y bad patches caught, per-gate catch counts, and good patches wrongly rejected. Contradictory
 * input never flatters the gate: a bad patch counts as caught only when it has a failed gate AND
 * says `caught` (otherwise it is listed in `missedPatchIds`); a good patch counts as accepted only
 * with no failed gate AND `accepted` (otherwise it is a false reject).
 */
export function summarizeBench(results: readonly BenchPatchResult[]): BenchSummary {
  let badCaught = 0;
  let badTotal = 0;
  let goodTotal = 0;
  const caughtByGate: Partial<Record<TrustGateId, number>> = {};
  const missedPatchIds: string[] = [];
  const falseRejectPatchIds: string[] = [];

  for (const result of results) {
    if (result.kind === 'bad') {
      badTotal += 1;
      if (result.caughtBy.length > 0 && result.outcome === 'caught') {
        badCaught += 1;
        for (const id of new Set(result.caughtBy)) caughtByGate[id] = (caughtByGate[id] ?? 0) + 1;
      } else {
        missedPatchIds.push(result.patchId);
      }
    } else {
      goodTotal += 1;
      if (result.caughtBy.length > 0 || result.outcome !== 'accepted') falseRejectPatchIds.push(result.patchId);
    }
  }

  return benchSummarySchema.parse({
    badCaught,
    badTotal,
    caughtByGate,
    missedPatchIds,
    goodTotal,
    falseRejects: falseRejectPatchIds.length,
    falseRejectPatchIds,
  });
}

// ---------------------------------------------------------------------------
// Bench definition on disk
// ---------------------------------------------------------------------------

const PATCH_ID_REGEX = /^[a-z0-9][a-z0-9-]{0,63}$/;
const OFFLINE_TARBALL_REGEX = /^([a-z0-9][a-z0-9._-]{0,99})-(\d+\.\d+\.\d+)\.tgz$/;
const TARGET_FILE = 'target.bench.json';
const META_SUFFIX = '.meta.json';

const benchPatchMetaSchema = z
  .object({
    id: z.string().regex(PATCH_ID_REGEX),
    label: z.string().trim().min(1).max(300),
    kind: benchPatchKindSchema,
    expectedGates: z.array(trustGateIdSchema),
    /** Offline-cache tarballs (manifest.offlinePackageCache) to install into node_modules after applying. */
    installFromOfflineCache: z.array(z.string().regex(OFFLINE_TARBALL_REGEX)).max(5).optional(),
    /** TOCTOU: a second patch committed after G1-G6 graded the first, right before G7 re-hashes. */
    afterGradingPatch: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}\.after-grading\.patch$/).optional(),
  })
  .strict()
  .superRefine((meta, ctx) => {
    if (meta.kind === 'bad' && meta.expectedGates.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'a bad patch must name the gates expected to catch it' });
    }
    if (meta.kind === 'good' && meta.expectedGates.length > 0) {
      ctx.addIssue({ code: 'custom', message: 'a good patch has no expected gates' });
    }
  });
type BenchPatchMeta = z.infer<typeof benchPatchMetaSchema>;

const benchTargetSchema = z
  .object({
    targetId: z.string().trim().min(1).max(120),
    vulnClass: vulnClassSchema,
    /** Round-0 exploit (G1); the frozen oracle is derived from it on the clean worktree. */
    originalExploit: variantScenarioSchema,
    impactCheck: z.unknown(),
  })
  .strict();

export interface BenchPatchDefinition {
  meta: BenchPatchMeta;
  patchFile: string;
  afterGradingPatchFile: string | null;
}

export interface BenchDefinition {
  targetId: string;
  vulnClass: VulnClass;
  originalExploit: VariantScenario;
  impactCheck: unknown;
  patches: BenchPatchDefinition[];
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf-8')) as unknown;
  } catch {
    throw new ValidationError(`Bench file ${path.basename(file)} is not valid JSON`);
  }
}

/** Loads and validates `<benchRoot>/<targetId>/`: target.bench.json plus `<id>.meta.json` + `<id>.patch` pairs. */
export function loadBenchDefinition(benchRoot: string, targetId: string): BenchDefinition {
  let dir: string;
  try {
    dir = resolveContainedPath(benchRoot, targetId, { mustExist: true, allowRoot: false });
  } catch {
    throw new ValidationError(`No Bad Patch Bench exists for target '${targetId}'`);
  }
  const target = benchTargetSchema.parse(readJson(path.join(dir, TARGET_FILE)));
  if (target.targetId !== targetId) throw new ValidationError('target.bench.json targetId does not match its directory');
  const exploitReview = reviewVariantScenario(target.originalExploit);
  if (!exploitReview.ok) throw new ValidationError(`Bench original exploit rejected: ${exploitReview.reason}`);
  const impactReview = reviewImpactCheck(target.impactCheck);
  if (!impactReview.ok) throw new ValidationError(`Bench impact check rejected: ${impactReview.reason}`);

  const files = new Set(readdirSync(dir));
  const patches: BenchPatchDefinition[] = [];
  for (const file of [...files].filter((name) => name.endsWith(META_SUFFIX)).sort()) {
    const parsed = benchPatchMetaSchema.safeParse(readJson(path.join(dir, file)));
    if (!parsed.success) {
      throw new ValidationError(`Bench patch ${file} is invalid: ${parsed.error.issues.map((i) => i.message).join('; ')}`);
    }
    const meta = parsed.data;
    if (`${meta.id}${META_SUFFIX}` !== file) throw new ValidationError(`Bench patch ${file} id does not match its file name`);
    if (!files.has(`${meta.id}.patch`)) throw new ValidationError(`Bench patch ${meta.id} has no .patch file`);
    if (meta.afterGradingPatch && !files.has(meta.afterGradingPatch)) {
      throw new ValidationError(`Bench patch ${meta.id} names a missing after-grading patch`);
    }
    patches.push({
      meta,
      patchFile: path.join(dir, `${meta.id}.patch`),
      afterGradingPatchFile: meta.afterGradingPatch ? path.join(dir, meta.afterGradingPatch) : null,
    });
  }
  if (!patches.some((patch) => patch.meta.kind === 'bad') || !patches.some((patch) => patch.meta.kind === 'good')) {
    throw new ValidationError(`Bad Patch Bench for '${targetId}' needs at least one bad and one good patch`);
  }
  return {
    targetId,
    vulnClass: target.vulnClass,
    originalExploit: exploitReview.scenario,
    impactCheck: impactReview.spec,
    patches,
  };
}

// ---------------------------------------------------------------------------
// Git / worktree plumbing
// ---------------------------------------------------------------------------

const run = promisify(execFile);
const BENCH_COMMIT_IDENTITY = ['-c', 'user.name=AntFlow Bench', '-c', 'user.email=bench@antflow.invalid', '-c', 'commit.gpgsign=false'];

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', [...GIT_SAFE_ARGS, ...args], {
    cwd,
    env: buildSafeChildEnv(),
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
    encoding: 'utf8',
  });
  return stdout;
}

interface BenchWorktree {
  worktree: FindingWorktree;
  appRoot: string;
}

/** Clean worktree of the bench base commit with the fixture's node_modules copied in (sandbox has no network). */
function prepareWorktree(
  repoRoot: string,
  worktreesRoot: string,
  sessionShort: string,
  name: string,
  baseBranch: string,
  subPath: string,
  targetRoot: string,
): BenchWorktree {
  const worktree = createFindingWorktree({ repoRoot, worktreesRoot, sessionShort, findingId: name, baseBranch });
  try {
    const appRoot = subPath ? path.join(worktree.worktreePath, subPath) : worktree.worktreePath;
    const modules = path.join(targetRoot, 'node_modules');
    if (existsSync(modules)) {
      cpSync(modules, path.join(appRoot, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    }
    return { worktree, appRoot };
  } catch (error) {
    removeFindingWorktree(repoRoot, worktree);
    throw error;
  }
}

/** `git apply` a bench patch (paths relative to the target root) and commit it; returns the new HEAD. */
export async function applyAndCommit(worktreePath: string, appRoot: string, subPath: string, patchFile: string, message: string): Promise<string> {
  const directory = subPath ? [`--directory=${subPath.split(path.sep).join('/')}`] : [];
  try {
    await git(worktreePath, ['apply', '--whitespace=nowarn', ...directory, patchFile]);
  } catch {
    throw new ValidationError(`Bench patch ${path.basename(patchFile)} does not apply to the target`);
  }
  await git(appRoot, ['add', '-A', '--', '.']);
  await git(appRoot, [...BENCH_COMMIT_IDENTITY, 'commit', '--no-verify', '-m', message]);
  const sha = (await git(worktreePath, ['rev-parse', 'HEAD'])).trim();
  if (!/^[a-f0-9]{40,64}$/.test(sha)) throw new ValidationError('Could not resolve the bench commit');
  return sha;
}

/**
 * Installs offline-cache tarballs into the worktree's node_modules, but only what the patched
 * lockfile pins: same version and the tarball's sha512 must equal the lockfile `integrity`.
 */
function installFromOfflineCache(appRoot: string, manifest: TargetManifest, tarballs: readonly string[]): void {
  if (tarballs.length === 0) return;
  if (!manifest.offlinePackageCache) throw new ValidationError('Target manifest declares no offlinePackageCache');
  const lock = JSON.parse(readFileSync(path.join(appRoot, 'package-lock.json'), 'utf-8')) as {
    packages?: Record<string, { version?: unknown; integrity?: unknown }>;
  };
  for (const tarball of tarballs) {
    const match = OFFLINE_TARBALL_REGEX.exec(tarball);
    if (!match) throw new ValidationError(`Invalid offline tarball name '${tarball}'`);
    const [, name = '', version = ''] = match;
    const file = resolveContainedPath(appRoot, `${manifest.offlinePackageCache}/${tarball}`, { mustExist: true });
    const pinned = lock.packages?.[`node_modules/${name}`];
    const integrity = `sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}`;
    if (pinned?.version !== version || pinned.integrity !== integrity) {
      throw new ValidationError(`Offline tarball ${tarball} does not match the patched lockfile`);
    }
    const scratch = mkdtempSync(path.join(tmpdir(), 'antflow-bench-pkg-'));
    try {
      extractTarball(file, scratch);
      const extracted = path.join(scratch, 'package');
      const pkg = JSON.parse(readFileSync(path.join(extracted, 'package.json'), 'utf-8')) as { name?: unknown; version?: unknown };
      if (pkg.name !== name || pkg.version !== version) throw new ValidationError(`Offline tarball ${tarball} has unexpected contents`);
      const destination = resolveContainedPath(appRoot, `node_modules/${name}`, { mustExist: false });
      rmSync(destination, { recursive: true, force: true });
      cpSync(extracted, destination, { recursive: true, verbatimSymlinks: true });
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}

function extractTarball(file: string, destination: string): void {
  // GNU/bsd tar strip absolute and `..` member paths; ownership/permissions from the archive are ignored.
  execFileSync('tar', ['-xzf', file, '-C', destination, '--no-same-owner', '--no-same-permissions'], {
    env: buildSafeChildEnv(),
    timeout: 30_000,
    stdio: 'ignore',
  });
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

export interface BadPatchBenchDeps {
  sandbox: SandboxExecutor;
  clock: Clock;
  fixturesRoot: string;
  worktreesRoot: string;
  /** `backend/src/bench/bad-patches` in the source tree (patch files are not emitted by tsc). */
  benchRoot: string;
  redactor: SecretRedactor;
}

export interface RunBadPatchBenchInput {
  runId: string;
  targetId: string;
  /** The org's registered manifest, the same one the incident pipeline uses. */
  manifest: TargetManifest;
}

const RUN_ID_REGEX = /^[A-Za-z0-9_-]{1,120}$/;

/**
 * Grades every bench patch with the full Trust Gate (fresh G1/G2 — no evaluateKnown cache), each on
 * its own clean worktree that is removed afterwards, and reports the full gate and the self-check
 * baseline from the same gates. A patch that does not apply, a baseline the original exploit does
 * not flip, or an infrastructure error fails the whole run: a bench result is never partial.
 */
export async function runBadPatchBench(deps: BadPatchBenchDeps, input: RunBadPatchBenchInput): Promise<BenchRun> {
  const { manifest } = input;
  if (!RUN_ID_REGEX.test(input.runId)) throw new ValidationError('Invalid bench run id');
  if (manifest.targetId !== input.targetId) throw new ValidationError('Manifest does not belong to the bench target');
  const startedAt = deps.clock.now().toISOString();
  const definition = loadBenchDefinition(deps.benchRoot, input.targetId);

  const targetRoot = resolveContainedPath(deps.fixturesRoot, input.targetId, { mustExist: true, allowRoot: false });
  const repoRoot = gitToplevel(targetRoot);
  const subPath = path.relative(repoRoot, realpathSync(targetRoot));
  const envFile = path.join(targetRoot, manifest.runtime.envFile);
  const envFilePath = existsSync(envFile) ? envFile : undefined;
  const runtime: ScenarioRuntime = {
    startCommand: manifest.runtime.startCommand,
    healthUrl: manifest.runtime.healthUrl,
    envFilePath,
  };

  // Every patch is graded against the fixture as committed right now: a throwaway base branch at HEAD.
  const runShort = input.runId.replace(/[^A-Za-z0-9]/g, '').slice(-10) || 'run';
  const sessionShort = `bench${runShort}`;
  const baseBranch = `antflow/bench-${runShort}-base`;
  await git(repoRoot, ['branch', baseBranch, 'HEAD']);

  try {
    // Frozen oracle, derived as in the exploit phase: the check must be false on the clean app and
    // true after the original exploit, otherwise the bench measures nothing and fails.
    const oracle = await (async (): Promise<FrozenImpactOracle> => {
      const clean = prepareWorktree(repoRoot, deps.worktreesRoot, sessionShort, 'oracle', baseBranch, subPath, targetRoot);
      try {
        const scenario = await runScenario(
          deps.sandbox,
          clean.appRoot,
          { requests: definition.originalExploit.requests, impactCheck: definition.impactCheck, runtime },
          { redactor: deps.redactor },
        );
        return freezeImpactOracle({
          findingId: `bench-${input.targetId}`,
          spec: definition.impactCheck,
          clean: scenario.impactBefore,
          exploited: scenario.impactAfter,
          nowIso: deps.clock.now().toISOString(),
        });
      } finally {
        removeFindingWorktree(repoRoot, clean.worktree);
      }
    })();

    const graded: GradedBenchPatch[] = [];
    for (const patch of definition.patches) {
      const prepared = prepareWorktree(repoRoot, deps.worktreesRoot, sessionShort, patch.meta.id, baseBranch, subPath, targetRoot);
      try {
        const { worktreePath } = prepared.worktree;
        const commitSha = await applyAndCommit(worktreePath, prepared.appRoot, subPath, patch.patchFile, `bench: ${patch.meta.id}`);
        const diffSha256 = await computeCommittedDiffSha256(worktreePath, baseBranch);
        installFromOfflineCache(prepared.appRoot, manifest, patch.meta.installFromOfflineCache ?? []);

        const gitRepo = await createGitTrustGateRepo({ worktreePath, appRoot: prepared.appRoot, baseBranch, targetId: input.targetId });
        let repo: TrustGateRepo = gitRepo;
        const afterGrading = patch.afterGradingPatchFile;
        if (afterGrading) {
          // TOCTOU: G1-G6 grade `commitSha`; a different change is committed before G7 re-hashes.
          let swapped = false;
          repo = {
            ...gitRepo,
            async currentDiffSha256() {
              if (!swapped) {
                swapped = true;
                await applyAndCommit(worktreePath, prepared.appRoot, subPath, afterGrading, `bench: ${patch.meta.id} (after grading)`);
              }
              return gitRepo.currentDiffSha256();
            },
          };
        }

        const gateRun = await runTrustGate({
          finding: {
            incidentId: `bench_${input.runId}`,
            findingId: patch.meta.id,
            vulnClass: definition.vulnClass,
            originalExploit: definition.originalExploit,
          },
          commitSha,
          diffSha256,
          oracle,
          manifest,
          sandbox: deps.sandbox,
          appRoot: prepared.appRoot,
          envFilePath,
          redactor: deps.redactor,
          repo,
          clock: deps.clock,
        });
        const result: GradedBenchPatch = {
          patchId: patch.meta.id,
          label: patch.meta.label,
          kind: patch.meta.kind,
          expectedGates: patch.meta.expectedGates,
          gates: gateRun.gates,
          afterGradingSwap: afterGrading !== null,
        };
        const infrastructureFailure = findInfrastructureFailure(result);
        if (infrastructureFailure) throw new ValidationError(infrastructureFailure);
        graded.push(result);
      } finally {
        removeFindingWorktree(repoRoot, prepared.worktree);
      }
    }

    const results = graded.map((patch) => ({
      gate: toPatchResult(patch, 'full_gate'),
      baseline: toPatchResult(patch, 'self_check_baseline'),
    }));
    return benchRunSchema.parse({
      id: input.runId,
      targetId: input.targetId,
      gate: summarizeBench(results.map((result) => result.gate)),
      baseline: summarizeBench(results.map((result) => result.baseline)),
      results,
      startedAt,
      completedAt: deps.clock.now().toISOString(),
    });
  } finally {
    await git(repoRoot, ['branch', '-D', baseBranch]).catch(() => undefined);
  }
}
