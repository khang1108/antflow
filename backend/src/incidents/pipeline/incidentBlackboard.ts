import { APICallError } from 'ai';
import type { SecurityCodeGraph, RawCodeGraphEdge, RawCodeGraphNode } from '../../engine/code-graph/types';
import {
  sanitizeCounterexampleForBlue,
  type CounterexampleEntry,
  type SanitizedCounterexample,
} from '../../engine/adversarial/counterexampleRegistry';
import type { ExploitSubject } from '../../engine/adversarial/exploitSubject';
import type { SurfaceAttackTree } from '../../engine/adversarial/pttAttackTree';
import type { RemediationPlan } from '../../engine/contracts/incident';
import { SilentModelRefusalError } from '../../engine/runtime/agentHarness';

export type PipelineErrorClass = 'infra_retryable' | 'silent_refusal' | 'security_verdict';

export interface SemanticAstDiff {
  changedFiles: string[];
  changedFunctions: Array<{
    name: string;
    file: string;
    change: 'added' | 'removed' | 'modified';
  }>;
  addedGuards: Array<{
    entrypoint: string;
    guard: string;
    file?: string;
  }>;
  removedGuards: Array<{
    entrypoint: string;
    guard: string;
    file?: string;
  }>;
  touchedRoutes: Array<{
    entrypoint: string;
    file: string;
  }>;
}

export interface ExtractSemanticAstDiffInput {
  beforeGraph: SecurityCodeGraph;
  afterGraph: SecurityCodeGraph;
  changedFiles: readonly string[];
}

export interface IncidentBlackboard {
  incidentId: string;
  findingId: string;
  findingKey: string;
  subject: ExploitSubject;
  beforeGraph?: SecurityCodeGraph | null;
  afterGraph?: SecurityCodeGraph | null;
  changedFiles?: string[];
  semanticAstDiff?: SemanticAstDiff | null;
  redPtt?: SurfaceAttackTree | null;
  redProse?: string[];
  remediationPlan?: RemediationPlan | null;
  blueCounterexamples?: Array<CounterexampleEntry | SanitizedCounterexample>;
}

export interface BlueBlackboardProjection {
  incidentId: string;
  findingId: string;
  findingKey: string;
  subject: ExploitSubject;
  remediationPlan: RemediationPlan | null;
  blueCounterexamples: SanitizedCounterexample[];
  semanticAstDiff: SemanticAstDiff | null;
}

export interface RedBlackboardProjection {
  incidentId: string;
  findingId: string;
  findingKey: string;
  subject: ExploitSubject;
  redPtt: SurfaceAttackTree | null;
  changedFiles: string[];
  semanticAstDiff: SemanticAstDiff | null;
}

function normalizePosix(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function functionBareName(node: RawCodeGraphNode): string {
  return node.label.replace(/\(\)$/, '');
}

function buildFunctionEdgeSignature(
  node: RawCodeGraphNode,
  edges: readonly RawCodeGraphEdge[],
): string {
  const relevant = edges
    .filter((e) => e.source === node.id && e.relation !== 'contains')
    .map((e) => `${e.relation}:${e.target}`)
    .sort()
    .join('|');
  const lockHint = node.metadata?.hasAtomicLockHint ? '1' : '0';
  return `${lockHint}#${relevant}`;
}

function collectGuardPairs(
  graph: SecurityCodeGraph,
  changedSet: ReadonlySet<string>,
): Map<string, { entrypoint: string; guard: string; file: string }> {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const result = new Map<string, { entrypoint: string; guard: string; file: string }>();
  for (const edge of graph.edges) {
    if (edge.relation !== 'guarded_by') continue;
    const entry = nodeMap.get(edge.source);
    if (!entry) continue;
    const file = normalizePosix(entry.sourceFile);
    if (changedSet.size > 0 && !changedSet.has(file)) continue;
    const mw = nodeMap.get(edge.target);
    const guard = mw?.metadata?.guardName ?? mw?.label ?? edge.target;
    const key = `${file}\0${entry.label}\0${guard}`;
    if (!result.has(key)) {
      result.set(key, { entrypoint: entry.label, guard, file });
    }
  }
  return result;
}

export function extractSemanticAstDiff(input: ExtractSemanticAstDiffInput): SemanticAstDiff {
  if (input.changedFiles.length === 0) {
    return {
      changedFiles: [],
      changedFunctions: [],
      addedGuards: [],
      removedGuards: [],
      touchedRoutes: [],
    };
  }
  const changedFiles = Array.from(new Set(input.changedFiles.map(normalizePosix)));
  const changedSet = new Set(changedFiles);

  const beforeFunctions = new Map<string, { node: RawCodeGraphNode; sig: string }>();
  for (const node of input.beforeGraph.nodes) {
    if (node.kind !== 'function') continue;
    const file = normalizePosix(node.sourceFile);
    if (changedSet.size > 0 && !changedSet.has(file)) continue;
    beforeFunctions.set(node.id, { node, sig: buildFunctionEdgeSignature(node, input.beforeGraph.edges) });
  }

  const afterFunctions = new Map<string, { node: RawCodeGraphNode; sig: string }>();
  for (const node of input.afterGraph.nodes) {
    if (node.kind !== 'function') continue;
    const file = normalizePosix(node.sourceFile);
    if (changedSet.size > 0 && !changedSet.has(file)) continue;
    afterFunctions.set(node.id, { node, sig: buildFunctionEdgeSignature(node, input.afterGraph.edges) });
  }

  const changedFunctions: SemanticAstDiff['changedFunctions'] = [];
  for (const [id, afterEntry] of afterFunctions) {
    const beforeEntry = beforeFunctions.get(id);
    if (!beforeEntry) {
      changedFunctions.push({
        name: functionBareName(afterEntry.node),
        file: normalizePosix(afterEntry.node.sourceFile),
        change: 'added',
      });
    } else if (beforeEntry.sig !== afterEntry.sig) {
      changedFunctions.push({
        name: functionBareName(afterEntry.node),
        file: normalizePosix(afterEntry.node.sourceFile),
        change: 'modified',
      });
    }
  }
  for (const [id, beforeEntry] of beforeFunctions) {
    if (!afterFunctions.has(id)) {
      changedFunctions.push({
        name: functionBareName(beforeEntry.node),
        file: normalizePosix(beforeEntry.node.sourceFile),
        change: 'removed',
      });
    }
  }

  const beforeGuards = collectGuardPairs(input.beforeGraph, changedSet);
  const afterGuards = collectGuardPairs(input.afterGraph, changedSet);
  const addedGuards: SemanticAstDiff['addedGuards'] = [];
  const removedGuards: SemanticAstDiff['removedGuards'] = [];
  for (const [key, item] of afterGuards) {
    if (!beforeGuards.has(key)) addedGuards.push(item);
  }
  for (const [key, item] of beforeGuards) {
    if (!afterGuards.has(key)) removedGuards.push(item);
  }

  const touchedRoutesMap = new Map<string, { entrypoint: string; file: string }>();
  for (const node of [...input.beforeGraph.nodes, ...input.afterGraph.nodes]) {
    if (!node.kind.startsWith('entry_')) continue;
    const file = normalizePosix(node.sourceFile);
    if (changedSet.size > 0 && !changedSet.has(file)) continue;
    const key = `${file}\0${node.label}`;
    if (!touchedRoutesMap.has(key)) {
      touchedRoutesMap.set(key, { entrypoint: node.label, file });
    }
  }

  return {
    changedFiles,
    changedFunctions,
    addedGuards,
    removedGuards,
    touchedRoutes: Array.from(touchedRoutesMap.values()),
  };
}

export function projectForBlue(board: IncidentBlackboard): BlueBlackboardProjection {
  const sanitizedDiff = board.semanticAstDiff
    ? {
        changedFiles: [...board.semanticAstDiff.changedFiles],
        changedFunctions: board.semanticAstDiff.changedFunctions.map((f) => ({ ...f })),
        addedGuards: board.semanticAstDiff.addedGuards.map((g) => ({ ...g })),
        removedGuards: board.semanticAstDiff.removedGuards.map((g) => ({ ...g })),
        touchedRoutes: board.semanticAstDiff.touchedRoutes.map((r) => ({ ...r })),
      }
    : null;

  return {
    incidentId: board.incidentId,
    findingId: board.findingId,
    findingKey: board.findingKey,
    subject: structuredClone(board.subject),
    remediationPlan: board.remediationPlan ? structuredClone(board.remediationPlan) : null,
    blueCounterexamples: (board.blueCounterexamples ?? []).map((entry) =>
      sanitizeCounterexampleForBlue(entry),
    ),
    semanticAstDiff: sanitizedDiff,
  };
}

export function projectForRed(board: IncidentBlackboard): RedBlackboardProjection {
  const sanitizedDiff = board.semanticAstDiff
    ? {
        changedFiles: [...board.semanticAstDiff.changedFiles],
        changedFunctions: board.semanticAstDiff.changedFunctions.map((f) => ({ ...f })),
        addedGuards: board.semanticAstDiff.addedGuards.map((g) => ({ ...g })),
        removedGuards: board.semanticAstDiff.removedGuards.map((g) => ({ ...g })),
        touchedRoutes: board.semanticAstDiff.touchedRoutes.map((r) => ({ ...r })),
      }
    : null;

  return {
    incidentId: board.incidentId,
    findingId: board.findingId,
    findingKey: board.findingKey,
    subject: structuredClone(board.subject),
    redPtt: board.redPtt ? structuredClone(board.redPtt) : null,
    changedFiles: [...(board.changedFiles ?? board.semanticAstDiff?.changedFiles ?? [])],
    semanticAstDiff: sanitizedDiff,
  };
}

const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EPIPE',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

const RETRYABLE_ERROR_NAMES = new Set(['TimeoutError', 'AbortError', 'SandboxExecutionError']);

const RETRYABLE_MESSAGE_PATTERN =
  /docker\s+daemon|sandbox.*(?:unavailable|unreachable|timed?\s*out)|timed?\s*out|too\s+many\s+requests|rate\s*limit|socket\s+hang\s+up|service\s+unavailable|bad\s+gateway|gateway\s+timeout/i;

export function classifyPipelineError(err: unknown): PipelineErrorClass {
  if (err instanceof SilentModelRefusalError || (err instanceof Error && err.name === 'SilentModelRefusalError')) {
    return 'silent_refusal';
  }

  if (APICallError.isInstance(err)) {
    if (err.isRetryable || err.statusCode === 429 || (err.statusCode !== undefined && err.statusCode >= 500 && err.statusCode < 600)) {
      return 'infra_retryable';
    }
  }

  if (err && typeof err === 'object') {
    const candidate = err as { statusCode?: unknown; status?: unknown; code?: unknown; name?: unknown; message?: unknown };
    const status = typeof candidate.statusCode === 'number'
      ? candidate.statusCode
      : typeof candidate.status === 'number'
        ? candidate.status
        : undefined;
    if (status === 429 || status === 408 || (status !== undefined && status >= 500 && status < 600)) {
      return 'infra_retryable';
    }
    if (typeof candidate.code === 'string' && RETRYABLE_NETWORK_CODES.has(candidate.code)) {
      return 'infra_retryable';
    }
    if (typeof candidate.name === 'string' && RETRYABLE_ERROR_NAMES.has(candidate.name)) {
      return 'infra_retryable';
    }
    if (typeof candidate.message === 'string' && RETRYABLE_MESSAGE_PATTERN.test(candidate.message)) {
      return 'infra_retryable';
    }
  }

  return 'security_verdict';
}
