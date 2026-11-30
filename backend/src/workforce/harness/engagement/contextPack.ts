import type { SecurityCodeGraph } from '../../../engine/code-graph/types';
import type {
  EngagementRound,
  ReachablePath,
  RemediationPlan,
  TrustGateId,
  VariantScenario,
} from '../../../contracts/incident';
import {
  buildBlueContext,
  buildRedContext,
  type BlueContext,
  type RedContext,
} from '../../roles/arbiter/engagementLoop';
import { sanitizeCounterexampleForBlue, type SanitizedCounterexample } from './counterexampleRegistry';
import { subjectReachablePaths, type ExploitSubject } from '../exploitSubject';

/**
 * Harness-built ContextPack (T8, spec v6.0 §3.5).
 *
 * Packs only the compact, role-relevant signals (advisory, exposure, graph highlights, round
 * summaries) so Blue and Red need fewer repo exploration turns. Strict I-6 separation:
 * - `role: 'blue'` receives only sanitized winning request sequences, its previous plan, generic
 *   Trust Gate feedback IDs and per-round counts — never oracle scripts, held-out variants, Red
 *   free text or Red-authored ids.
 * - `role: 'red'` receives only public variants and patched file paths — never RemediationPlan or
 *   held-out variants.
 */

export interface ContextPackGraphHighlights {
  stats: SecurityCodeGraph['artifact']['stats'];
  godNodes: Array<{ id: string; label: string; edges: number }>;
  relevantAttackPaths: SecurityCodeGraph['artifact']['attackPaths'];
  sharedStateContention: SecurityCodeGraph['artifact']['sharedStateContention'];
}

export interface ContextPackRoundSummary {
  roundNumber: number;
  status: EngagementRound['status'];
  phase1Passed: boolean | null;
  variantsTried: number;
  winningVariantIds: string[];
}

/**
 * Blue's round summary: counts only. Persisted winning ids include Red-authored strings and the
 * round-0 exploit id, which Blue must never see (T3 M2: Blue only ever sees `winner-N` labels).
 */
export interface BlueRoundSummary {
  roundNumber: number;
  status: EngagementRound['status'];
  phase1Passed: boolean | null;
  variantsTried: number;
  winningVariantCount: number;
}

export type ContextPackRoundInput = (
  | { round: number; roundNumber?: never }
  | { roundNumber: number; round?: never }
) & {
  status: EngagementRound['status'];
  phase1Passed?: boolean | null;
  variantsTried: number;
  winningVariantIds: readonly string[];
};

export interface BlueContextPack {
  role: 'blue';
  advisory?: BlueContext['advisory'];
  hypothesis?: BlueContext['hypothesis'];
  exposure: BlueContext['exposure'];
  graphHighlights: ContextPackGraphHighlights | null;
  roundsSummary: BlueRoundSummary[];
  winningExploits: BlueContext['winningExploits'];
  previousPlan: BlueContext['previousPlan'];
  constraints: BlueContext['constraints'];
  trustGateFeedback?: BlueContext['trustGateFeedback'];
  trustGateFeedbackFor?: BlueContext['trustGateFeedbackFor'];
  counterexamples?: BlueContext['counterexamples'];
}

export interface RedContextPack {
  role: 'red';
  advisory?: RedContext['advisory'];
  hypothesis?: RedContext['hypothesis'];
  exposure: RedContext['exposure'];
  graphHighlights: ContextPackGraphHighlights | null;
  roundsSummary: ContextPackRoundSummary[];
  publicVariants: RedContext['publicVariants'];
  patchedFilesList: RedContext['patchedFilesList'];
}

export type ContextPack = BlueContextPack | RedContextPack;

const MAX_HIGHLIGHT_ITEMS = 8;

function summarizeGraph(
  graph: SecurityCodeGraph | undefined,
  reachablePaths: readonly ReachablePath[],
): ContextPackGraphHighlights | null {
  if (!graph) return null;
  const { artifact } = graph;
  const entrypoints = new Set(reachablePaths.map((p) => p.entrypoint));
  const files = new Set(reachablePaths.flatMap((p) => p.filesInPath));
  const matchingPaths = artifact.attackPaths.filter(
    (path) => entrypoints.has(path.entrypoint) || path.filesInPath.some((file) => files.has(file)),
  );
  const relevantAttackPaths = (matchingPaths.length > 0 ? matchingPaths : artifact.attackPaths).slice(
    0,
    MAX_HIGHLIGHT_ITEMS,
  );
  return {
    stats: { ...artifact.stats },
    godNodes: artifact.godNodes.slice(0, MAX_HIGHLIGHT_ITEMS).map((node) => ({ ...node })),
    relevantAttackPaths: relevantAttackPaths.map((p) => ({
      ...p,
      guards: [...p.guards],
      sharedStateWith: [...p.sharedStateWith],
      filesInPath: [...p.filesInPath],
    })),
    sharedStateContention: artifact.sharedStateContention
      .slice(0, MAX_HIGHLIGHT_ITEMS)
      .map((item) => ({ ...item })),
  };
}

function summarizeRounds(rounds: readonly ContextPackRoundInput[]): ContextPackRoundSummary[] {
  return rounds.map((round) => ({
    roundNumber: round.roundNumber ?? round.round,
    status: round.status,
    phase1Passed: round.phase1Passed ?? null,
    variantsTried: round.variantsTried,
    winningVariantIds: [...round.winningVariantIds],
  }));
}

function summarizeRoundsForBlue(rounds: readonly ContextPackRoundInput[]): BlueRoundSummary[] {
  return rounds.map((round) => ({
    roundNumber: round.roundNumber ?? round.round,
    status: round.status,
    phase1Passed: round.phase1Passed ?? null,
    variantsTried: round.variantsTried,
    winningVariantCount: round.winningVariantIds.length,
  }));
}

export type BuildContextPackInput =
  | {
      role: 'blue';
      subject: ExploitSubject;
      graph?: SecurityCodeGraph;
      rounds: readonly ContextPackRoundInput[];
      /** Pre-sanitized BlueContext (when called from inside an engagement agent). */
      blueContext?: BlueContext;
      winningExploits?: readonly VariantScenario[];
      previousPlan?: RemediationPlan | null;
      failedTrustGates?: readonly TrustGateId[];
      counterexamples?: readonly SanitizedCounterexample[];
    }
  | {
      role: 'red';
      subject: ExploitSubject;
      graph?: SecurityCodeGraph;
      rounds: readonly ContextPackRoundInput[];
      /** Pre-sanitized RedContext (when called from inside an engagement agent). */
      redContext?: RedContext;
      publicVariants?: readonly VariantScenario[];
      patchedFilesList?: readonly string[];
    };

export function buildContextPack(input: BuildContextPackInput): ContextPack {
  const graphHighlights = summarizeGraph(input.graph, subjectReachablePaths(input.subject));

  if (input.role === 'blue') {
    const blue =
      input.blueContext ??
      buildBlueContext({
        subject: input.subject,
        winningExploits: input.winningExploits ?? [],
        previousPlan: input.previousPlan ?? null,
        failedTrustGates: input.failedTrustGates,
        counterexamples: input.counterexamples,
      });
    const counterexamples = blue.counterexamples ?? input.counterexamples;
    return {
      role: 'blue',
      ...(blue.advisory ? { advisory: blue.advisory } : {}),
      ...(blue.hypothesis ? { hypothesis: blue.hypothesis } : {}),
      exposure: blue.exposure,
      graphHighlights,
      roundsSummary: summarizeRoundsForBlue(input.rounds),
      winningExploits: blue.winningExploits,
      previousPlan: blue.previousPlan,
      constraints: blue.constraints,
      ...(blue.trustGateFeedback
        ? { trustGateFeedback: blue.trustGateFeedback, trustGateFeedbackFor: blue.trustGateFeedbackFor }
        : {}),
      ...(counterexamples && counterexamples.length > 0
        ? { counterexamples: counterexamples.map((entry) => sanitizeCounterexampleForBlue(entry)) }
        : {}),
    };
  }

  const red =
    input.redContext ??
    buildRedContext({
      subject: input.subject,
      publicVariants: input.publicVariants ?? [],
      patchedFilesList: input.patchedFilesList ?? [],
    });
  return {
    role: 'red',
    ...(red.advisory ? { advisory: red.advisory } : {}),
    ...(red.hypothesis ? { hypothesis: red.hypothesis } : {}),
    exposure: red.exposure,
    graphHighlights,
    roundsSummary: summarizeRounds(input.rounds),
    publicVariants: red.publicVariants,
    patchedFilesList: red.patchedFilesList,
  };
}
