import type { Clock } from '../../../core/security/ports';
import type {
  AdvisoryDigest,
  ChangeClass,
  EngagementRoundStatus,
  ExposureReport,
  FrozenImpactOracle,
  ReachablePath,
  RemediationPlan,
  TrustGateId,
  VariantRequest,
  VariantScenario,
  VulnClass,
  WinningExploit,
} from '../../../engine/contracts/incident';
import { ENGAGEMENT_ROUNDS_PER_RUN, trustGateIdSchema } from '../../../engine/contracts/incident';
import type { SecurityEventType } from '../../../engine/contracts/types';
import type { DependencyUpgradeAttemptResult } from '../blue-team/dependencyUpgrade';
import { loadPublicVariants, mutateExploit } from './variants/index';
import { hashScenarioRequests } from './variants/mutators/prototypePollution';
import type { ExploitSubject } from '../../harness/exploitSubject';
import {
  CounterexampleRegistry,
  sanitizeCounterexampleForBlue,
  type SanitizedCounterexample,
} from '../../harness/counterexampleRegistry';
import { oracleResponseProbes, scenarioFitsImpactCheck } from './arbiter';

/**
 * B9 Red <-> Blue engagement loop (spec v6.0 §3.5 steps 3-6, AC-05). After the exploit phase froze
 * the impact oracle, Blue patches, the Arbiter re-runs the original exploit, Red re-attacks with
 * public variants + deterministic mutations + its own LLM variants, and the Arbiter judges each
 * round with the frozen oracle only. Verdicts never come from an LLM's own claims.
 *
 * Information separation: Blue gets the advisory, exposure, the winning request sequences (no Red
 * free text, no impact check) and its own previous plan. Red gets the advisory, exposure, public
 * variants and the list of files the patch touched — never the RemediationPlan. Held-out variants
 * are not reachable from this module at all (only trustGate.ts may import variants/heldOut).
 *
 * A held round is not the end: the Trust Gate (G1-G7, injected as `trustGate`) must verify the
 * candidate. A rejection opens the next round; Blue then learns only WHICH gates failed, with a
 * fixed generic reason per gate (never gate details, held-out ids, payloads or counts).
 */
export const ENGAGEMENT_LIMITS = {
  MAX_ROUNDS: ENGAGEMENT_ROUNDS_PER_RUN,
  /** Per-finding wall-clock cap for the whole loop (spec: 10 minutes). */
  FINDING_TIMEOUT_MS: 10 * 60 * 1000,
  /** Scenarios replayed per Red re-attack; each one boots the app in the sandbox. */
  MAX_SCENARIOS_PER_ROUND: 24,
  /** Same budget the Trust Gate's G6 enforces; told to Blue up front. */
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

/** What Blue learns about a Trust Gate rejection: the gate id and a fixed, non-revealing reason. */
export interface TrustGateFeedback {
  gateId: TrustGateId;
  reason: string;
}

/**
 * Fixed per-gate text. Deliberately generic: no held-out id, payload, description, count or bench
 * content can ever reach Blue through this channel, because nothing from the gate run is used.
 */
export const TRUST_GATE_FEEDBACK: Readonly<Record<TrustGateId, string>> = {
  G1: 'G1: patch did not block the original exploit under independent verification',
  G2: 'G2: patch did not hold against the public variant set under independent verification',
  G3: 'G3: patch did not hold against additional verification variants',
  G4: 'G4: existing tests failed, or pre-existing test files or test scripts were changed',
  G5: 'G5: app did not boot, did not report healthy, or broke a business invariant',
  G6: 'G6: diff out of scope (file/line budget, tests/CI/config touched, or a route handler removed)',
  G7: 'G7: committed diff changed after it was graded',
};

export interface BlueContext {
  /** Exactly one of `advisory` / `hypothesis` is present, matching the subject kind. */
  advisory?: AdvisoryView;
  hypothesis?: HypothesisView;
  exposure: ExposureView;
  winningExploits: BlueWinningExploit[];
  previousPlan: RemediationPlan | null;
  /** Present only after the Trust Gate rejected the previous candidate. */
  trustGateFeedback?: TrustGateFeedback[];
  /**
   * Whose candidate `trustGateFeedback` is about: Blue's own previous patch, or the harness's
   * deterministic dependency upgrade (Blue never submitted a candidate before then).
   */
  trustGateFeedbackFor?: 'previous_patch' | 'dependency_upgrade';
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
  publicVariants: VariantScenario[];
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
 * Blue's view. Winning scenarios lose their Red-written `description` (Red's reasoning must not
 * reach Blue) and the frozen impact check is never included.
 */
export function buildBlueContext(input: {
  subject: ExploitSubject;
  winningExploits: readonly VariantScenario[];
  previousPlan?: RemediationPlan | null;
  failedTrustGates?: readonly TrustGateId[];
  failedTrustGatesFor?: 'previous_patch' | 'dependency_upgrade';
  counterexamples?: readonly SanitizedCounterexample[];
}): BlueContext {
  const failedGates = [...new Set(input.failedTrustGates ?? [])];
  return {
    ...subjectContext(input.subject),
    // Ids are relabelled too: Red chose them, and Blue must see none of Red's own strings.
    winningExploits: input.winningExploits.map((exploit, index) => ({
      id: `winner-${index + 1}`,
      label: `Winning exploit #${index + 1}: still flips the frozen impact check`,
      requests: cloneRequests(exploit.requests),
    })),
    previousPlan: input.previousPlan ? structuredClone(input.previousPlan) : null,
    constraints: {
      maxFilesChanged: ENGAGEMENT_LIMITS.MAX_FILES_CHANGED,
      maxLinesChanged: ENGAGEMENT_LIMITS.MAX_LINES_CHANGED,
      editExistingTests: false,
      remediationStrategies: ['dependency_upgrade', 'code_mitigation', 'both'],
    },
    ...(failedGates.length > 0
      ? {
          trustGateFeedback: failedGates.map((gateId) => ({ gateId, reason: TRUST_GATE_FEEDBACK[gateId] })),
          trustGateFeedbackFor: input.failedTrustGatesFor ?? 'previous_patch',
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
export function buildRedContext(input: {
  subject: ExploitSubject;
  publicVariants: readonly VariantScenario[];
  patchedFilesList: readonly string[];
}): RedContext {
  return {
    ...subjectContext(input.subject),
    publicVariants: input.publicVariants.map((variant) => structuredClone(variant)),
    patchedFilesList: [...input.patchedFilesList],
  };
}

// ---------------------------------------------------------------------------
// Verdict
// ---------------------------------------------------------------------------

export interface VariantResult {
  id: string;
  exploited: boolean;
}

/** Deterministic round verdict: the original exploit must be blocked and no variant may flip the oracle. */
export function judgeRound(input: {
  originalBlocked: boolean;
  variantResults: readonly VariantResult[];
}): 'bypassed' | 'held' {
  if (!input.originalBlocked) return 'bypassed';
  return input.variantResults.some((result) => result.exploited) ? 'bypassed' : 'held';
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
  /** LLM-written variants (already schema- and path-reviewed by submit_variants). */
  variants(input: { findingKey: string; round: number; context: RedContext; timeoutMs: number }): Promise<VariantScenario[]>;
}

/** Arbiter run of one scenario against the current candidate, scored by the frozen oracle only. */
export type ScenarioEvaluator = (scenario: VariantScenario) => Promise<{ exploited: boolean; note?: string }>;

/**
 * Trust Gate port (implemented with workforce/trustGate.ts by the engagement step). It persists
 * its own report; the loop only ever receives the verdict and the failed gate ids.
 */
export interface CandidateVerifier {
  verify(input: {
    round: number;
    commitSha: string;
    diffSha256: string;
    /** Every scenario Red/the harness replayed this round (G2 re-checks them plus the public set). */
    redScenarios: readonly VariantScenario[];
    /** Cached Arbiter scorer for this candidate, keyed by (diffSha256, scenarioSha256). */
    evaluateKnown: (scenario: VariantScenario) => Promise<boolean>;
    /** Blue's self-declared changeKind for this candidate: a Trust Report warning only, never a classifier input. */
    declaredChangeKind?: ChangeClass | null;
  }): Promise<{ verdict: 'verified' | 'rejected'; failedGateIds: TrustGateId[] }>;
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
  phase1Passed?: boolean;
  variantsTried?: number;
  winningVariantIds?: string[];
}

export interface EngagementRecorder {
  emit(eventType: SecurityEventType, payload: Record<string, unknown>): Promise<void>;
  recordRound(entry: RecordRoundEntry): Promise<void>;
  recordWinningExploit(win: WinningExploit): Promise<void>;
}

export interface EngagementFinding {
  incidentId: string;
  /** Persisted finding id. */
  findingId: string;
  /** Worktree key used by the tools (`<vulnClass>-1`). */
  findingKey: string;
  vulnClass: VulnClass;
  subject: ExploitSubject;
  oracle: FrozenImpactOracle;
  /** The round-0 exploit that confirmed the finding. */
  originalExploit: VariantScenario;
}

export interface EngagementDeps {
  blue: BlueAgent;
  red: RedAgent;
  evaluate: ScenarioEvaluator;
  workspace: CandidateWorkspace;
  recorder: EngagementRecorder;
  /** Trust Gate G1-G7; a held candidate is only `candidate_ready` once this returns `verified`. */
  trustGate: CandidateVerifier;
  clock: Clock;
  /** Deterministic pre-Round-1 offline dependency upgrade attempt (T7). */
  attemptUpgrade?: () => Promise<DependencyUpgradeAttemptResult>;
  /** Defaults to the seeded public set; never held-out. */
  publicVariants?: readonly VariantScenario[];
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

/**
 * Runs up to `maxRounds` Red <-> Blue rounds for one confirmed finding. `candidate_ready` means the
 * last round held AND the Trust Gate verified the committed candidate (all of G1-G7 passed).
 */
export async function runEngagement(finding: EngagementFinding, deps: EngagementDeps): Promise<EngagementOutcome> {
  const maxRounds = Math.min(deps.limits?.maxRounds ?? ENGAGEMENT_LIMITS.MAX_ROUNDS, ENGAGEMENT_LIMITS.MAX_ROUNDS);
  const timeoutMs = deps.limits?.timeoutMs ?? ENGAGEMENT_LIMITS.FINDING_TIMEOUT_MS;
  const maxScenarios = deps.limits?.maxScenariosPerRound ?? ENGAGEMENT_LIMITS.MAX_SCENARIOS_PER_ROUND;
  const deadline = deps.clock.now().getTime() + timeoutMs;
  const publicVariants =
    deps.publicVariants ?? loadPublicVariants(finding.vulnClass, finding.originalExploit);
  const { recorder, workspace } = deps;
  const ids = { incidentId: finding.incidentId, findingId: finding.findingId, findingKey: finding.findingKey };

  const remainingMs = (): number => {
    const left = deadline - deps.clock.now().getTime();
    if (left <= 0) throw new BudgetExhausted();
    return left;
  };

  // Sandbox results cached per (diffSha256, scenarioSha256) for this run.
  const cache = new Map<string, boolean>();
  const evaluate = async (diffSha256: string, scenario: VariantScenario): Promise<boolean> => {
    const key = `${diffSha256}:${hashScenarioRequests(scenario)}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    // The cap is checked before each run, not during one: an in-flight scenario may overrun the
    // deadline by at most one sandbox run (bounded by the sandbox's own timeout).
    remainingMs();
    const { exploited } = await deps.evaluate(scenario);
    cache.set(key, exploited);
    return exploited;
  };

  const originalHash = hashScenarioRequests(finding.originalExploit);
  const oracleSpec = oracleResponseProbes(finding.oracle);
  // Every non-original scenario that ever won, under a harness-assigned round-scoped id, in
  // first-won order. All of them are replayed every round, so a winner can never silently drop out.
  const allWinners: VariantScenario[] = [];
  const winnerHashes = new Set<string>([originalHash]);
  const usedIds = new Set<string>([finding.originalExploit.id]);
  // Winners not yet shown blocked by the most recent full re-attack; these are what Blue must fix.
  let unresolvedHashes = new Set<string>();
  let previousPlan: RemediationPlan | null = null;
  let lastCommitSha: string | null = null;
  const counterexamples = new CounterexampleRegistry();
  const forbiddenInCounterexamples = [finding.originalExploit.id, finding.oracle.scriptSha256];
  // Gate ids of the most recent Trust Gate rejection; cleared once Blue has been told.
  let failedTrustGates: TrustGateId[] = [];
  let failedTrustGatesFor: 'previous_patch' | 'dependency_upgrade' = 'previous_patch';
  let lastRoundGateRejected = false;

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
          ? {
              fromVersion: upgrade.fromVersion,
              toVersion: upgrade.toVersion,
              commitSha: upgrade.commitSha,
              diffSha256: upgrade.diffSha256,
            }
          : { reason: upgrade.reason.slice(0, 300) }),
      });
      if (upgrade.applied) {
        remainingMs();
        const gateRun = await deps.trustGate.verify({
          round: 0,
          commitSha: upgrade.commitSha,
          diffSha256: upgrade.diffSha256,
          redScenarios: mutateExploit(finding.originalExploit, finding.vulnClass),
          evaluateKnown: (scenario) => evaluate(upgrade.diffSha256, scenario),
          declaredChangeKind: 'stateless',
        });
        const failedIds = trustGateIdSchema.options.filter((id) => gateRun.failedGateIds.includes(id));
        if (gateRun.verdict === 'verified' && failedIds.length === 0) {
          await recorder.emit('ROUND_HELD', {
            ...ids,
            round: 0,
            strategy: 'dependency_upgrade',
            commitSha: upgrade.commitSha,
            diffSha256: upgrade.diffSha256,
          });
          return { outcome: 'candidate_ready', commitSha: upgrade.commitSha, diffSha256: upgrade.diffSha256 };
        }
        await workspace.resetTo(null);
        failedTrustGates = failedIds.length > 0 ? failedIds : [...trustGateIdSchema.options];
        failedTrustGatesFor = 'dependency_upgrade';
      }
    }

    const firstRound = deps.firstRound ?? 1;
    for (let round = firstRound; round < firstRound + maxRounds; round += 1) {
      const blueInputs = [
        finding.originalExploit,
        ...allWinners.filter((winner) => unresolvedHashes.has(hashScenarioRequests(winner))),
      ];
      await recorder.recordRound({ roundNumber: round, status: 'blue_patching' });
      await recorder.emit('ENGAGEMENT_ROUND_STARTED', {
        ...ids,
        round,
        winningExploitIds: blueInputs.map((exploit) => exploit.id),
      });

      const blueContext = buildBlueContext({
        subject: finding.subject,
        winningExploits: blueInputs,
        previousPlan,
        failedTrustGates,
        failedTrustGatesFor,
        counterexamples: counterexamples.forBlue(forbiddenInCounterexamples),
      });
      failedTrustGates = [];
      failedTrustGatesFor = 'previous_patch';
      lastRoundGateRejected = false;
      const blue = await deps.blue.patch({
        findingKey: finding.findingKey,
        round,
        context: blueContext,
        timeoutMs: remainingMs(),
      });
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
          // Anti-reward-hacking guard before any scoring: pre-existing tests stay untouched.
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
              candidate = {
                commitSha: commit.commitSha,
                diffSha256,
                declaredChangeKind: blue.declaredChangeKind,
              };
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

      await recorder.recordRound({
        roundNumber: round,
        status: 'oracle_check',
        ...(candidate && blue.kind === 'patched'
          ? { remediationPlan: blue.plan, patchDiffSha256: candidate.diffSha256 }
          : {}),
      });

      // Phase 1: the original exploit must be blocked by this candidate.
      const originalBlocked = candidate ? !(await evaluate(candidate.diffSha256, finding.originalExploit)) : false;
      await recorder.recordRound({ roundNumber: round, status: 'red_reattack', phase1Passed: originalBlocked });

      let variantResults: VariantResult[] = [];
      let replayed: VariantScenario[] = [];
      let winners: VariantScenario[] = [];
      const newWinners: VariantScenario[] = [];
      if (candidate && originalBlocked) {
        const redContext = buildRedContext({
          subject: finding.subject,
          publicVariants,
          patchedFilesList: candidateChangedFiles,
        });
        const redVariants = await deps.red.variants({
          findingKey: finding.findingKey,
          round,
          context: redContext,
          timeoutMs: remainingMs(),
        });
        const mutated = [finding.originalExploit, ...allWinners].flatMap((exploit) =>
          mutateExploit(exploit, finding.vulnClass),
        );
        // Every earlier winner is always replayed (never capped); then Red's own ideas, then the
        // seeded and mutated sets up to the per-round cap.
        const seen = new Set([originalHash]);
        const regression = dedupeByHash(allWinners, seen);
        // A variant that cannot express a response-defined impact is dropped, not scored.
        const fresh = dedupeByHash([...redVariants, ...publicVariants, ...mutated], seen)
          .filter((scenario) => scenarioFitsImpactCheck(oracleSpec, scenario))
          .slice(0, maxScenarios);
        replayed = [...regression, ...fresh];
        for (const scenario of replayed) {
          const exploited = await evaluate(candidate.diffSha256, scenario);
          variantResults.push({ id: scenario.id, exploited });
          if (exploited) winners.push(scenario);
        }
      } else {
        // Early stop: the oracle already shows the round is lost; no variant needs to run. Earlier
        // winners stay unresolved (they were not replayed against anything that blocks the original).
        variantResults = [];
        winners = [finding.originalExploit];
      }

      // Give each new winner a unique round-scoped id (Red may reuse ids across rounds) and keep it.
      winners = winners.map((winner) => {
        const hash = hashScenarioRequests(winner);
        if (winnerHashes.has(hash)) {
          return hash === originalHash
            ? winner
            : (allWinners.find((known) => hashScenarioRequests(known) === hash) ?? winner);
        }
        let n = 1;
        while (usedIds.has(`r${round}-w${n}`)) n += 1;
        const relabelled: VariantScenario = { ...winner, id: `r${round}-w${n}` };
        usedIds.add(relabelled.id);
        winnerHashes.add(hash);
        allWinners.push(relabelled);
        newWinners.push(relabelled);
        return relabelled;
      });
      if (candidate && originalBlocked) {
        unresolvedHashes = new Set(winners.map((winner) => hashScenarioRequests(winner)));
      }

      let verdict = judgeRound({ originalBlocked, variantResults });
      if (verdict === 'held' && candidate) {
        // Red found nothing: the Trust Gate decides. A rejection makes the round lost for Blue.
        remainingMs();
        const heldCandidate = candidate;
        const gateRun = await deps.trustGate.verify({
          round,
          commitSha: heldCandidate.commitSha,
          diffSha256: heldCandidate.diffSha256,
          redScenarios: replayed,
          evaluateKnown: (scenario) => evaluate(heldCandidate.diffSha256, scenario),
          declaredChangeKind: heldCandidate.declaredChangeKind,
        });
        const failedIds = trustGateIdSchema.options.filter((id) => gateRun.failedGateIds.includes(id));
        if (gateRun.verdict !== 'verified' || failedIds.length > 0) {
          verdict = 'bypassed';
          // Fail closed: a rejection that names no gate still blocks the candidate.
          failedTrustGates = failedIds.length > 0 ? failedIds : [...trustGateIdSchema.options];
          lastRoundGateRejected = true;
          noPatchReason = `Trust Gate rejected the candidate (failed: ${failedTrustGates.join(', ')})`;
        }
      }
      const winningVariantIds = winners.map((winner) => winner.id);
      await recorder.recordRound({
        roundNumber: round,
        status: verdict,
        variantsTried: variantResults.length + (candidate ? 1 : 0),
        winningVariantIds,
      });

      if (verdict === 'held' && candidate) {
        await recorder.emit('ROUND_HELD', {
          ...ids,
          round,
          variantsTried: variantResults.length + 1,
          commitSha: candidate.commitSha,
          diffSha256: candidate.diffSha256,
        });
        return { outcome: 'candidate_ready', commitSha: candidate.commitSha, diffSha256: candidate.diffSha256 };
      }

      if (candidate && blue.kind === 'patched') {
        const failureKind = !originalBlocked
          ? 'original_not_blocked'
          : lastRoundGateRejected
            ? 'trust_gate_rejected'
            : 'bypassed_by_variant';
        const summary = !originalBlocked
          ? 'Candidate patch did not block the original exploit'
          : lastRoundGateRejected
            ? `Trust Gate rejected candidate (${failedTrustGates.join(', ')})`
            : `Candidate patch bypassed by ${winners.length} exploit variant(s)`;
        counterexamples.record({
          round,
          diffSha256: candidate.diffSha256,
          changedFiles: candidateChangedFiles,
          strategy: blue.plan.strategy,
          failureKind,
          summary,
          ...(lastRoundGateRejected ? { failedGateIds: [...failedTrustGates] } : {}),
        });
      }

      for (const winner of newWinners) {
        await recorder.recordWinningExploit({ findingId: finding.findingKey, round, exploit: winner });
      }
      await recorder.emit('ROUND_BYPASSED', {
        ...ids,
        round,
        variantsTried: variantResults.length + (candidate ? 1 : 0),
        winningVariantIds,
        ...(noPatchReason ? { reason: noPatchReason.slice(0, 300) } : {}),
      });
    }
  } catch (error) {
    if (error instanceof BudgetExhausted) {
      await workspace.discardUncommitted();
      return {
        outcome: 'escalated',
        reason: `Engagement time budget (${Math.round(timeoutMs / 1000)}s) exhausted before a round held`,
      };
    }
    throw error;
  }

  if (lastRoundGateRejected) {
    return {
      outcome: 'escalated',
      reason: `Trust Gate rejected the last candidate after ${maxRounds} rounds (failed: ${failedTrustGates.join(', ')})`,
    };
  }
  return { outcome: 'escalated', reason: `Patch still bypassed after ${maxRounds} Red/Blue rounds` };
}
