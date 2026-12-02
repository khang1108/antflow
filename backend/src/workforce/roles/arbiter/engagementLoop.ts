import type { Clock } from '../../../core/security/ports';
import type {
  AdvisoryDigest,
  ChangeClass,
  EngagementRoundStatus,
  ExposureReport,
  ReachablePath,
  RemediationPlan,
  VariantRequest,
  VariantScenario,
  VerificationCheckId,
  VulnClass,
} from '../../../contracts/incident';
import { ENGAGEMENT_ROUNDS_PER_RUN, verificationCheckIdSchema } from '../../../contracts/incident';
import type { SecurityEventType } from '../../../contracts/types';
import type { DependencyUpgradeAttemptResult } from '../patch-engineer/dependencyUpgrade';
import { hashScenarioRequests } from './variants/mutators/prototypePollution';
import type { ExploitSubject } from '../../harness/exploitSubject';
import {
  CounterexampleRegistry,
  sanitizeCounterexampleForBlue,
  type SanitizedCounterexample,
} from '../../harness/engagement/counterexampleRegistry';

/**
 * Red <-> Blue engagement loop (design §9). Per round: Blue (root-cause-analyst -> patch-author ->
 * regression-writer) patches the fix repo, the harness commits the candidate, `patch-breaker`
 * writes re-attack variants from the list of patched files, and the PatchVerifier grades the
 * commit: the fix repo's tests, then an arbiter-judge `patch` session on a fresh system with the
 * patched member (it replays the original PoC plus variants it chooses, Red's included), then the
 * diff integrity check. Verdicts never come from Blue's or Red's own claims.
 *
 * Information separation: Blue gets the advisory/hypothesis, exposure, the original request
 * sequence and Red's earlier re-attack requests (no Red free text, no claimed effect), its own
 * previous plan, and — after a rejection — only WHICH checks failed with a fixed generic reason.
 * Blue never sees the judge's chosen variants, reasoning or evidence. Red gets the subject,
 * exposure and the list of files the patch touched — never the RemediationPlan.
 */
export const ENGAGEMENT_LIMITS = {
  MAX_ROUNDS: ENGAGEMENT_ROUNDS_PER_RUN,
  /** Per-finding wall-clock cap for the whole loop (spec: 10 minutes). */
  FINDING_TIMEOUT_MS: 10 * 60 * 1000,
  /** Red re-attack variants handed to the judge per round (it chooses what to replay). */
  MAX_SCENARIOS_PER_ROUND: 8,
  /** Earlier rounds' Red variants Blue sees next to the original exploit. */
  MAX_EARLIER_VARIANTS_FOR_BLUE: 6,
  /** Guidance told to Blue up front (a minimal fix); not a gate. */
  MAX_FILES_CHANGED: 5,
  MAX_LINES_CHANGED: 150,
} as const;

// ---------------------------------------------------------------------------
// Contexts (what each agent is allowed to see)
// ---------------------------------------------------------------------------

interface AdvisoryView {
  advisoryId: string;
  vulnClass: VulnClass;
  severity: AdvisoryDigest['severity'];
  package: string;
  summary: string;
  vulnerableSymbols: string[];
  fixedVersions: string[];
}

/** The code-level hypothesis an audit / runtime finding was confirmed from (no package involved). */
interface HypothesisView {
  hypothesisId: string;
  title: string;
  cweId: string;
  vulnClass: VulnClass;
  severity: AdvisoryDigest['severity'];
  attackVector: string;
  affectedFiles: string[];
}

/** `resolvedVersion` / `lockfilePath` exist only for advisory findings. */
interface ExposureView {
  resolvedVersion?: string;
  lockfilePath?: string;
  reachablePaths: ReachablePath[];
  businessFunctions: string[];
}

/** A winning scenario as Blue sees it: the requests only, with a harness-written label. */
export interface BlueWinningExploit {
  id: string;
  label: string;
  requests: VariantRequest[];
}

/** What Blue learns about a rejected candidate: the check id and a fixed, non-revealing reason. */
export interface VerificationFeedback {
  checkId: VerificationCheckId;
  reason: string;
}

/**
 * Fixed per-check text. Deliberately generic: nothing from the judge session (its variants,
 * requests, reasoning or evidence) can reach Blue through this channel.
 */
export const VERIFICATION_FEEDBACK: Readonly<Record<VerificationCheckId, string>> = {
  tests: 'tests: the fix repo test suite failed, or pre-existing test files or test scripts were changed',
  judge_fixed:
    'judge_fixed: an independent replay on a fresh system still reproduced the exploit (or a variant of it), or broke the legitimate behaviour',
  integrity: 'integrity: committed diff changed after it was graded',
};

export interface BlueContext {
  /** Exactly one of `advisory` / `hypothesis` is present, matching the subject kind. */
  advisory?: AdvisoryView;
  hypothesis?: HypothesisView;
  exposure: ExposureView;
  winningExploits: BlueWinningExploit[];
  previousPlan: RemediationPlan | null;
  /** Present only after verification rejected the previous candidate. */
  verificationFeedback?: VerificationFeedback[];
  /**
   * Whose candidate `verificationFeedback` is about: Blue's own previous patch, or the harness's
   * deterministic dependency upgrade (Blue never submitted a candidate before then).
   */
  verificationFeedbackFor?: 'previous_patch' | 'dependency_upgrade';
  /** Sanitized prior failed patch attempts (`REQ-011`, I-6 compliant). */
  counterexamples?: SanitizedCounterexample[];
  constraints: {
    maxFilesChanged: number;
    maxLinesChanged: number;
    editExistingTests: false;
    remediationStrategies: RemediationPlan['strategy'][];
  };
}

export interface RedContext {
  advisory?: AdvisoryView;
  hypothesis?: HypothesisView;
  exposure: ExposureView;
  patchedFilesList: string[];
}

function advisoryView(digest: AdvisoryDigest): AdvisoryView {
  return {
    advisoryId: digest.advisoryId,
    vulnClass: digest.vulnClass,
    severity: digest.severity,
    package: digest.package,
    summary: digest.summary,
    vulnerableSymbols: [...digest.vulnerableSymbols],
    fixedVersions: [...digest.fixedVersions],
  };
}

function exposureView(exposure: ExposureReport): ExposureView {
  return {
    resolvedVersion: exposure.resolvedVersion,
    lockfilePath: exposure.lockfilePath,
    reachablePaths: exposure.reachablePaths.map((reachable) => ({
      ...reachable,
      guards: [...reachable.guards],
      filesInPath: [...reachable.filesInPath],
    })),
    businessFunctions: [...exposure.businessFunctions],
  };
}

function hypothesisView(subject: Extract<ExploitSubject, { kind: 'hypothesis' }>): HypothesisView {
  const { hypothesis } = subject;
  return {
    hypothesisId: hypothesis.id,
    title: hypothesis.title,
    cweId: hypothesis.cweId,
    vulnClass: subject.vulnClass,
    severity: hypothesis.severity,
    attackVector: hypothesis.attackVector,
    affectedFiles: [...hypothesis.affectedFiles],
  };
}

/** Advisory subjects keep the exact pre-hypothesis context shape (no `hypothesis` key). */
function subjectContext(subject: ExploitSubject): Pick<BlueContext, 'advisory' | 'hypothesis' | 'exposure'> {
  if (subject.kind === 'advisory') {
    return { advisory: advisoryView(subject.digest), exposure: exposureView(subject.exposure) };
  }
  return {
    hypothesis: hypothesisView(subject),
    exposure: {
      reachablePaths: subject.reachablePaths.map((reachable) => ({
        ...reachable,
        guards: [...reachable.guards],
        filesInPath: [...reachable.filesInPath],
      })),
      businessFunctions: [],
    },
  };
}

function cloneRequests(requests: readonly VariantRequest[]): VariantRequest[] {
  return requests.map((request) => structuredClone(request));
}

/**
 * Blue's view. Scenarios lose their Red-written `description` and id (Red's reasoning must not
 * reach Blue) and the claimed effect is never included. The first is always the original exploit.
 */
export function buildBlueContext(input: {
  subject: ExploitSubject;
  winningExploits: readonly VariantScenario[];
  previousPlan?: RemediationPlan | null;
  failedChecks?: readonly VerificationCheckId[];
  failedChecksFor?: 'previous_patch' | 'dependency_upgrade';
  counterexamples?: readonly SanitizedCounterexample[];
}): BlueContext {
  const failed = [...new Set(input.failedChecks ?? [])];
  return {
    ...subjectContext(input.subject),
    winningExploits: input.winningExploits.map((exploit, index) => ({
      id: index === 0 ? 'original' : `reattack-${index}`,
      label:
        index === 0
          ? 'The confirmed exploit: it must stop working while the legitimate behaviour keeps working'
          : `Red re-attack #${index} against an earlier patch that the judge did not accept`,
      requests: cloneRequests(exploit.requests),
    })),
    previousPlan: input.previousPlan ? structuredClone(input.previousPlan) : null,
    constraints: {
      maxFilesChanged: ENGAGEMENT_LIMITS.MAX_FILES_CHANGED,
      maxLinesChanged: ENGAGEMENT_LIMITS.MAX_LINES_CHANGED,
      editExistingTests: false,
      remediationStrategies: ['dependency_upgrade', 'code_mitigation', 'both'],
    },
    ...(failed.length > 0
      ? {
          verificationFeedback: failed.map((checkId) => ({ checkId, reason: VERIFICATION_FEEDBACK[checkId] })),
          verificationFeedbackFor: input.failedChecksFor ?? 'previous_patch',
        }
      : {}),
    ...(input.counterexamples && input.counterexamples.length > 0
      ? {
          counterexamples: input.counterexamples.map((entry) => sanitizeCounterexampleForBlue(entry)),
        }
      : {}),
  };
}

/** Red's view: no RemediationPlan, only which files the patch touched. */
export function buildRedContext(input: { subject: ExploitSubject; patchedFilesList: readonly string[] }): RedContext {
  return {
    ...subjectContext(input.subject),
    patchedFilesList: [...input.patchedFilesList],
  };
}

// ---------------------------------------------------------------------------
// Ports
// ---------------------------------------------------------------------------

export type BlueResult =
  | { kind: 'patched'; plan: RemediationPlan; declaredChangeKind: ChangeClass | null }
  | { kind: 'no_patch'; reason: string }
  | { kind: 'unpatchable'; reason: string };

export interface BlueAgent {
  /** Applies a patch via apply_worktree_patch (uncommitted) and returns the plan it submitted. */
  patch(input: { findingKey: string; round: number; context: BlueContext; timeoutMs: number }): Promise<BlueResult>;
}

export interface RedAgent {
  /** patch-breaker's re-attack variants (already schema- and path-reviewed by submit_variants). */
  variants(input: { findingKey: string; round: number; context: RedContext; timeoutMs: number }): Promise<VariantScenario[]>;
}

/**
 * Design §9 verification port (patchVerification.ts, wired by the engagement step). It persists its
 * own report; the loop only receives the verdict, the failed check ids and the judge's verdict word.
 */
export interface PatchVerifier {
  verify(input: {
    round: number;
    commitSha: string;
    diffSha256: string;
    /** Red's re-attack variants this round, offered to the judge next to the original PoC. */
    redScenarios: readonly VariantScenario[];
    /** Blue's self-declared changeKind: a report warning only, never a classifier input. */
    declaredChangeKind?: ChangeClass | null;
  }): Promise<{ verdict: 'verified' | 'rejected'; failedChecks: VerificationCheckId[]; judgeVerdict: string | null }>;
}

export interface CandidateWorkspace {
  /** Commits Blue's uncommitted changes; null when the working tree has nothing to commit. */
  commitRound(round: number): Promise<{ commitSha: string } | null>;
  /** computeCommittedDiffSha256 of the current HEAD. */
  diffSha256(): Promise<string>;
  /** Files changed between the base and HEAD (Red's patchedFilesList). */
  changedFiles(): Promise<string[]>;
  /** Pre-existing test files modified, deleted or renamed between the base and HEAD. */
  modifiedExistingTests(): Promise<string[]>;
  discardUncommitted(): Promise<void>;
  /** Hard-resets the worktree to a commit (or the base when null). */
  resetTo(commitSha: string | null): Promise<void>;
}

export interface RecordRoundEntry {
  roundNumber: number;
  status: EngagementRoundStatus;
  remediationPlan?: RemediationPlan;
  patchDiffSha256?: string;
  /** The judge ruled `fixed` on this round's candidate. */
  phase1Passed?: boolean;
  variantsTried?: number;
  winningVariantIds?: string[];
}

export interface EngagementRecorder {
  emit(eventType: SecurityEventType, payload: Record<string, unknown>): Promise<void>;
  recordRound(entry: RecordRoundEntry): Promise<void>;
}

export interface EngagementFinding {
  incidentId: string;
  /** Persisted finding id. */
  findingId: string;
  /** Worktree key used by the tools (`<vulnClass>-1`). */
  findingKey: string;
  vulnClass: VulnClass;
  subject: ExploitSubject;
  /** The round-0 exploit that confirmed the finding. */
  originalExploit: VariantScenario;
}

export interface EngagementDeps {
  blue: BlueAgent;
  red: RedAgent;
  workspace: CandidateWorkspace;
  recorder: EngagementRecorder;
  /** Tests + judge `fixed` + integrity; a candidate is only `candidate_ready` once this returns `verified`. */
  verifier: PatchVerifier;
  clock: Clock;
  /** Deterministic pre-Round-1 offline dependency upgrade attempt (T7). */
  attemptUpgrade?: () => Promise<DependencyUpgradeAttemptResult>;
  limits?: Partial<{ maxRounds: number; timeoutMs: number; maxScenariosPerRound: number }>;
  /** First round number; a human re-run continues after the rounds already recorded. Defaults to 1. */
  firstRound?: number;
}

export type EngagementOutcome =
  | { outcome: 'candidate_ready'; commitSha: string; diffSha256: string }
  | { outcome: 'escalated'; reason: string };

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------

class BudgetExhausted extends Error {}

function dedupeByHash(scenarios: readonly VariantScenario[], seen: Set<string>): VariantScenario[] {
  const out: VariantScenario[] = [];
  for (const scenario of scenarios) {
    const hash = hashScenarioRequests(scenario);
    if (seen.has(hash)) continue;
    seen.add(hash);
    out.push(scenario);
  }
  return out;
}

/** Fail closed: a rejection that names no check still blocks the candidate, and Blue hears all of them. */
function failedOrAll(failed: readonly string[]): VerificationCheckId[] {
  const known = verificationCheckIdSchema.options.filter((id) => failed.includes(id));
  return known.length > 0 ? known : [...verificationCheckIdSchema.options];
}

/**
 * Runs up to `maxRounds` Red <-> Blue rounds for one confirmed finding. `candidate_ready` means the
 * verifier returned `verified` for the committed candidate (tests, judge `fixed`, integrity).
 */
export async function runEngagement(finding: EngagementFinding, deps: EngagementDeps): Promise<EngagementOutcome> {
  const maxRounds = Math.min(deps.limits?.maxRounds ?? ENGAGEMENT_LIMITS.MAX_ROUNDS, ENGAGEMENT_LIMITS.MAX_ROUNDS);
  const timeoutMs = deps.limits?.timeoutMs ?? ENGAGEMENT_LIMITS.FINDING_TIMEOUT_MS;
  const maxScenarios = deps.limits?.maxScenariosPerRound ?? ENGAGEMENT_LIMITS.MAX_SCENARIOS_PER_ROUND;
  const deadline = deps.clock.now().getTime() + timeoutMs;
  const { recorder, workspace } = deps;
  const ids = { incidentId: finding.incidentId, findingId: finding.findingId, findingKey: finding.findingKey };

  const remainingMs = (): number => {
    const left = deadline - deps.clock.now().getTime();
    if (left <= 0) throw new BudgetExhausted();
    return left;
  };

  const originalHash = hashScenarioRequests(finding.originalExploit);
  // Red variants offered in rounds the judge did not accept, first-seen order, harness-relabelled.
  const earlierVariants: VariantScenario[] = [];
  const seenVariantHashes = new Set<string>([originalHash]);
  let previousPlan: RemediationPlan | null = null;
  let lastCommitSha: string | null = null;
  const counterexamples = new CounterexampleRegistry();
  const forbiddenInCounterexamples = [finding.originalExploit.id];
  let failedChecks: VerificationCheckId[] = [];
  let failedChecksFor: 'previous_patch' | 'dependency_upgrade' = 'previous_patch';
  let lastRoundRejected = false;

  try {
    if (deps.attemptUpgrade) {
      remainingMs();
      let upgrade: DependencyUpgradeAttemptResult;
      try {
        upgrade = await deps.attemptUpgrade();
      } catch {
        // Fail safe: the harness's optional shortcut must never block Blue. Restore the base state
        // (a failing restore propagates: nothing may be graded on an unknown worktree). The error
        // text is not forwarded; it may carry paths or tool output.
        await workspace.resetTo(null);
        upgrade = { applied: false, reason: 'Deterministic dependency upgrade aborted with an internal error' };
      }
      await recorder.emit('DEPENDENCY_UPGRADE_ATTEMPTED', {
        ...ids,
        applied: upgrade.applied,
        ...(upgrade.applied
          ? { fromVersion: upgrade.fromVersion, toVersion: upgrade.toVersion, commitSha: upgrade.commitSha, diffSha256: upgrade.diffSha256 }
          : { reason: upgrade.reason.slice(0, 300) }),
      });
      if (upgrade.applied) {
        remainingMs();
        const run = await deps.verifier.verify({
          round: 0,
          commitSha: upgrade.commitSha,
          diffSha256: upgrade.diffSha256,
          redScenarios: [],
          declaredChangeKind: 'stateless',
        });
        if (run.verdict === 'verified' && run.failedChecks.length === 0) {
          await recorder.emit('ROUND_HELD', { ...ids, round: 0, strategy: 'dependency_upgrade', commitSha: upgrade.commitSha, diffSha256: upgrade.diffSha256 });
          return { outcome: 'candidate_ready', commitSha: upgrade.commitSha, diffSha256: upgrade.diffSha256 };
        }
        await workspace.resetTo(null);
        failedChecks = failedOrAll(run.failedChecks);
        failedChecksFor = 'dependency_upgrade';
      }
    }

    const firstRound = deps.firstRound ?? 1;
    for (let round = firstRound; round < firstRound + maxRounds; round += 1) {
      const blueInputs = [finding.originalExploit, ...earlierVariants.slice(-ENGAGEMENT_LIMITS.MAX_EARLIER_VARIANTS_FOR_BLUE)];
      await recorder.recordRound({ roundNumber: round, status: 'blue_patching' });
      await recorder.emit('ENGAGEMENT_ROUND_STARTED', { ...ids, round, winningExploitIds: blueInputs.map((exploit) => exploit.id) });

      const blueContext = buildBlueContext({
        subject: finding.subject,
        winningExploits: blueInputs,
        previousPlan,
        failedChecks,
        failedChecksFor,
        counterexamples: counterexamples.forBlue(forbiddenInCounterexamples),
      });
      failedChecks = [];
      failedChecksFor = 'previous_patch';
      lastRoundRejected = false;
      const blue = await deps.blue.patch({ findingKey: finding.findingKey, round, context: blueContext, timeoutMs: remainingMs() });
      if (blue.kind === 'unpatchable') {
        await workspace.discardUncommitted();
        return { outcome: 'escalated', reason: `Blue reported the finding unpatchable: ${blue.reason}`.slice(0, 1000) };
      }

      let candidate: { commitSha: string; diffSha256: string; declaredChangeKind: ChangeClass | null } | null = null;
      let candidateChangedFiles: string[] = [];
      let noPatchReason: string | null = blue.kind === 'no_patch' ? blue.reason : null;
      if (blue.kind === 'patched') {
        const commit = await workspace.commitRound(round);
        if (!commit) {
          noPatchReason = 'Blue submitted a plan but the worktree has no changes';
        } else {
          // Anti-reward-hacking guard before any grading: pre-existing tests stay untouched.
          const touchedTests = await workspace.modifiedExistingTests();
          if (touchedTests.length > 0) {
            await workspace.resetTo(lastCommitSha);
            noPatchReason = `Patch modified pre-existing test files: ${touchedTests.join(', ')}`;
          } else {
            const diffSha256 = await workspace.diffSha256();
            candidateChangedFiles = await workspace.changedFiles();
            if (counterexamples.hasAttemptedDiff(diffSha256)) {
              await workspace.resetTo(lastCommitSha);
              noPatchReason = `Candidate patch repeated an already-attempted diffSha256 (${diffSha256.slice(0, 12)})`;
              counterexamples.record({
                round,
                diffSha256,
                changedFiles: candidateChangedFiles,
                strategy: blue.plan.strategy,
                failureKind: 'duplicate_diff',
                summary: noPatchReason,
              });
            } else {
              candidate = { commitSha: commit.commitSha, diffSha256, declaredChangeKind: blue.declaredChangeKind };
              lastCommitSha = commit.commitSha;
              previousPlan = blue.plan;
              await recorder.emit('REMEDIATION_PLAN_READY', {
                ...ids,
                round,
                plan: blue.plan,
                declaredChangeKind: blue.declaredChangeKind,
                commitSha: candidate.commitSha,
                diffSha256: candidate.diffSha256,
              });
            }
          }
        }
      } else {
        await workspace.discardUncommitted();
      }

      // Round FSM: blue_patching -> oracle_check (candidate committed) -> red_reattack (Red + verification) -> held | bypassed.
      await recorder.recordRound({
        roundNumber: round,
        status: 'oracle_check',
        ...(candidate && blue.kind === 'patched' ? { remediationPlan: blue.plan, patchDiffSha256: candidate.diffSha256 } : {}),
      });
      await recorder.recordRound({ roundNumber: round, status: 'red_reattack' });

      let offered: VariantScenario[] = [];
      let verified = false;
      let judgeVerdict: string | null = null;
      if (candidate) {
        // Red re-attacks from the list of patched files only; the judge decides what to replay.
        const redVariants = await deps.red.variants({
          findingKey: finding.findingKey,
          round,
          context: buildRedContext({ subject: finding.subject, patchedFilesList: candidateChangedFiles }),
          timeoutMs: remainingMs(),
        });
        offered = dedupeByHash(redVariants, new Set([originalHash])).slice(0, maxScenarios);
        remainingMs();
        const run = await deps.verifier.verify({
          round,
          commitSha: candidate.commitSha,
          diffSha256: candidate.diffSha256,
          redScenarios: offered,
          declaredChangeKind: candidate.declaredChangeKind,
        });
        judgeVerdict = run.judgeVerdict;
        verified = run.verdict === 'verified' && run.failedChecks.length === 0;
        if (!verified) {
          failedChecks = failedOrAll(run.failedChecks);
          lastRoundRejected = true;
          noPatchReason = `Verification rejected the candidate (failed: ${failedChecks.join(', ')})`;
        }
      }

      const verdict: 'held' | 'bypassed' = verified ? 'held' : 'bypassed';
      // Variants offered in a round the judge did not accept become Blue's next inputs.
      const newVariants: VariantScenario[] = [];
      if (!verified && judgeVerdict !== null && judgeVerdict !== 'fixed') {
        for (const variant of dedupeByHash(offered, seenVariantHashes)) {
          const relabelled: VariantScenario = { ...variant, id: `r${round}-v${newVariants.length + 1}` };
          newVariants.push(relabelled);
          earlierVariants.push(relabelled);
        }
      }
      await recorder.recordRound({
        roundNumber: round,
        status: verdict,
        phase1Passed: judgeVerdict === 'fixed',
        variantsTried: offered.length + (candidate ? 1 : 0),
        winningVariantIds: newVariants.map((v) => v.id),
      });

      if (verified && candidate) {
        await recorder.emit('ROUND_HELD', {
          ...ids,
          round,
          variantsTried: offered.length + 1,
          commitSha: candidate.commitSha,
          diffSha256: candidate.diffSha256,
        });
        return { outcome: 'candidate_ready', commitSha: candidate.commitSha, diffSha256: candidate.diffSha256 };
      }

      if (candidate && blue.kind === 'patched') {
        counterexamples.record({
          round,
          diffSha256: candidate.diffSha256,
          changedFiles: candidateChangedFiles,
          strategy: blue.plan.strategy,
          failureKind: failedChecks.includes('judge_fixed') && judgeVerdict !== null ? 'bypassed_by_variant' : 'verification_rejected',
          summary: `Verification rejected candidate (${failedChecks.join(', ')})`,
          failedChecks: [...failedChecks],
        });
      }

      await recorder.emit('ROUND_BYPASSED', {
        ...ids,
        round,
        variantsTried: offered.length + (candidate ? 1 : 0),
        ...(judgeVerdict ? { judgeVerdict } : {}),
        ...(noPatchReason ? { reason: noPatchReason.slice(0, 300) } : {}),
      });
    }
  } catch (error) {
    if (error instanceof BudgetExhausted) {
      await workspace.discardUncommitted();
      return { outcome: 'escalated', reason: `Engagement time budget (${Math.round(timeoutMs / 1000)}s) exhausted before a candidate was verified` };
    }
    throw error;
  }

  if (lastRoundRejected) {
    return { outcome: 'escalated', reason: `Verification rejected the last candidate after ${maxRounds} rounds (failed: ${failedChecks.join(', ')})` };
  }
  return { outcome: 'escalated', reason: `No verified patch after ${maxRounds} Red/Blue rounds` };
}
