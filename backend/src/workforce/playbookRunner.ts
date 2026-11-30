import { ValidationError } from '../core/errors';
import type { CodeGraphNodeKind } from '../contracts/types';
import type { RawCodeGraphNode, SecurityCodeGraph } from '../engine/code-graph/types';
import type { PlaybookMatrixDimension } from '../contracts/playbook';
import type { ReachablePath } from '../contracts/incident';

/**
 * What the triggering incident already proved reachable (Flow A exposure report, Flow C triage
 * hypothesis). Only the `on advisory path` / `on hypothesis path` predicates read it.
 */
export interface AppliesWhenContext {
  incidentPaths?: { kind: 'advisory' | 'hypothesis'; paths: readonly ReachablePath[] };
}

/**
 * Evaluates a playbook's `applies_when.graphQuery` against a target's code graph.
 *
 * The grammar is deliberately fixed and small, not a general query language (design §5):
 * `<nodeKind> where <predicate>[ and <predicate>]*`. Unknown node kinds or predicates fail fast —
 * a playbook that can't be evaluated must never silently count as "not applicable".
 */
export function evaluateAppliesWhen(
  graph: SecurityCodeGraph,
  graphQuery: string,
  context: AppliesWhenContext = {},
): RawCodeGraphNode[] {
  const match = /^(\S+)\s+where\s+(.+)$/i.exec(graphQuery.trim());
  if (!match) {
    throw new ValidationError(`Invalid applies_when.graphQuery (expected "<kind> where <predicate>"): ${graphQuery}`);
  }
  const kind = match[1]! as CodeGraphNodeKind;
  const predicates = match[2]!.split(/\s+and\s+/i).map((p) => p.trim());

  return graph.nodes.filter((node) => node.kind === kind && predicates.every((predicate) => evaluatePredicate(graph, node, predicate, context)));
}

function evaluatePredicate(
  graph: SecurityCodeGraph,
  node: RawCodeGraphNode,
  predicate: string,
  context: AppliesWhenContext,
): boolean {
  switch (predicate.toLowerCase()) {
    case 'any':
      return true;
    case 'path has id-like param':
      return hasIdLikeParam(node.metadata?.routePath);
    case 'guards non-empty':
      return graph.edges.some((edge) => edge.source === node.id && edge.relation === 'guarded_by');
    case 'method is mutating':
      return MUTATING_METHODS.has((node.metadata?.httpMethod ?? '').toUpperCase());
    case 'reaches state write':
      return reachesStateWrite(graph, node.id);
    case 'on advisory path':
      return context.incidentPaths?.kind === 'advisory' && onIncidentPath(node, context.incidentPaths.paths);
    case 'on hypothesis path':
      return context.incidentPaths?.kind === 'hypothesis' && onIncidentPath(node, context.incidentPaths.paths);
    default:
      throw new ValidationError(`Unknown applies_when predicate: "${predicate}"`);
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MAX_CALL_DEPTH = 8;

/** True when a `writes_state` edge is reachable from `startId` through `calls` edges (bounded BFS). */
function reachesStateWrite(graph: SecurityCodeGraph, startId: string): boolean {
  const seen = new Set<string>([startId]);
  let frontier = [startId];
  for (let depth = 0; depth <= MAX_CALL_DEPTH && frontier.length > 0; depth += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const edge of graph.edges) {
        if (edge.source !== id) continue;
        if (edge.relation === 'writes_state') return true;
        if (edge.relation === 'calls' && !seen.has(edge.target)) {
          seen.add(edge.target);
          next.push(edge.target);
        }
      }
    }
    frontier = next;
  }
  return false;
}

/**
 * A route node is on a reachable path when the path's entrypoint names it (`POST /x`, optionally
 * followed by a location), or — for a hypothesis with no entrypoint — its handler file is in the
 * path's files.
 */
function onIncidentPath(node: RawCodeGraphNode, paths: readonly ReachablePath[]): boolean {
  const routeLabel = `${(node.metadata?.httpMethod ?? '').toUpperCase()} ${node.metadata?.routePath ?? ''}`.trim();
  return paths.some((reachable) => {
    const entry = reachable.entrypoint.trim();
    if (entry === node.label || entry === routeLabel) return true;
    if (entry.startsWith(`${node.label} `) || (routeLabel.includes(' ') && entry.startsWith(`${routeLabel} `))) return true;
    return reachable.entrypoint === reachable.callSite && reachable.filesInPath.includes(node.sourceFile);
  });
}

const ID_LIKE_PARAM_SEGMENT = /[:{]([a-zA-Z_]*[Ii]d)[}]?(?:\/|$)/;

function hasIdLikeParam(routePath: string | undefined): boolean {
  if (!routePath) {
    return false;
  }
  return ID_LIKE_PARAM_SEGMENT.test(`${routePath}/`);
}

export type MatrixCell = Readonly<Record<string, string>>;

/**
 * Expands a playbook's `matrix` into the cross-product of cells to run. The `'<applies_when>'`
 * literal on a dimension means "one value per node matched by applies_when", using each node's
 * route path (falling back to its graph id) as the value.
 */
export function expandMatrix(matrix: readonly PlaybookMatrixDimension[], matchedNodes: readonly RawCodeGraphNode[]): MatrixCell[] {
  if (matrix.length === 0) {
    return [];
  }

  const dimensionValues: Array<{ name: string; values: readonly string[] }> = matrix.map((dimension) => {
    if (dimension.values === '<applies_when>') {
      if (matchedNodes.length === 0) {
        throw new ValidationError(`Matrix dimension "${dimension.name}" uses <applies_when> but no nodes matched`);
      }
      return { name: dimension.name, values: matchedNodes.map((node) => node.metadata?.routePath ?? node.id) };
    }
    return { name: dimension.name, values: dimension.values };
  });

  let cells: MatrixCell[] = [{}];
  for (const dimension of dimensionValues) {
    const next: MatrixCell[] = [];
    for (const cell of cells) {
      for (const value of dimension.values) {
        next.push({ ...cell, [dimension.name]: value });
      }
    }
    cells = next;
  }
  return cells;
}
