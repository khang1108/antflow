import { reachablePathSchema, type ReachablePath } from '../../../contracts/incident';
import { computeAttackPaths } from './analyze';
import type {
  DependencyReachabilityFilter,
  ExternalPackageCall,
  RawCodeGraphEdge,
  RawCodeGraphNode,
  SecurityCodeGraph,
} from '../types';

const SINK_LABEL_PREFIX = 'SINK_VULN_DEP_CALL:';

// `lodash.defaultsDeep`, `_.defaultsDeep` and `defaultsDeep` all name the same member.
function bareSymbol(symbol: string): string {
  return (symbol.split('.').pop() ?? symbol).replace(/\(\)$/, '').trim();
}

function callMatches(
  call: ExternalPackageCall,
  filter: DependencyReachabilityFilter,
  verifiedSymbols: ReadonlySet<string> | null,
): boolean {
  if (call.packageName !== filter.package) return false;
  // Without verified symbols every use of the package counts.
  if (!verifiedSymbols) return true;
  // A call whose member cannot be resolved (`lodash(x)`, `_[name](x)`) could reach any
  // symbol, so it fails toward "reachable" rather than hiding a real path.
  if (call.member === undefined) return true;
  return verifiedSymbols.has(call.member);
}

function splitLocation(location: string): { file: string; line: number } {
  const idx = location.lastIndexOf(':');
  return { file: location.slice(0, idx), line: Number(location.slice(idx + 1)) };
}

/**
 * Entry -> ... -> call of a vulnerable package symbol. Calls become synthetic
 * SINK_VULN_DEP_CALL sinks attached to their enclosing function, and the existing
 * attack-path BFS (guards, hop limit, ordering) is reused over the augmented graph.
 */
export function findDependencyReachability(
  graph: SecurityCodeGraph,
  filter: DependencyReachabilityFilter,
): ReachablePath[] {
  const symbols = filter.symbols.map(bareSymbol).filter((s) => s.length > 0);
  const verifiedSymbols = filter.symbolsVerified && symbols.length > 0 ? new Set(symbols) : null;

  const knownNodeIds = new Set(graph.nodes.map((n) => n.id));
  const sinkNodes: RawCodeGraphNode[] = [];
  const sinkEdges: RawCodeGraphEdge[] = [];
  const callSiteBySinkLabel = new Map<string, string>();

  for (const call of graph.externalCalls) {
    if (!callMatches(call, filter, verifiedSymbols)) continue;
    if (!knownNodeIds.has(call.callerId)) continue;

    const { file, line } = splitLocation(call.location);
    const memberLabel = call.member ? `${call.packageName}.${call.member}` : call.packageName;
    const label = `${SINK_LABEL_PREFIX}${memberLabel}@${call.location}`;
    if (callSiteBySinkLabel.has(label)) continue;

    const sinkId = `sink:SINK_VULN_DEP_CALL:${call.location}:${memberLabel}`;
    callSiteBySinkLabel.set(label, call.location);
    sinkNodes.push({
      id: sinkId,
      label,
      kind: 'sink',
      sourceFile: file,
      line,
      metadata: { sinkCategory: 'SINK_VULN_DEP_CALL' },
    });
    sinkEdges.push({
      source: call.callerId,
      target: sinkId,
      relation: 'reaches_sink',
      confidence: 'EXTRACTED',
      location: call.location,
    });
  }

  if (sinkNodes.length === 0) return [];

  const paths = computeAttackPaths(
    [...graph.nodes, ...sinkNodes],
    [...graph.edges, ...sinkEdges],
    [],
  );

  return paths
    .filter((p) => p.sinkCategory === 'SINK_VULN_DEP_CALL')
    .map((p) =>
      reachablePathSchema.parse({
        entrypoint: p.entrypoint,
        guards: p.guards,
        callSite: callSiteBySinkLabel.get(p.sink) ?? p.sink,
        filesInPath: p.filesInPath,
      }),
    );
}

const VERB_BY_METHOD: Readonly<Record<string, string>> = {
  GET: 'read',
  POST: 'create',
  PUT: 'update',
  PATCH: 'update',
  DELETE: 'delete',
  ALL: 'handle',
};

/** Human-readable business function derived from an entrypoint label like `PATCH /me/preferences`. */
export function businessFunctionFromEntrypoint(entrypoint: string): string {
  const match = /^([A-Za-z]+)\s+(\S+)$/.exec(entrypoint);
  if (!match) return entrypoint;
  const verb = VERB_BY_METHOD[(match[1] ?? '').toUpperCase()] ?? 'handle';
  const words = (match[2] ?? '')
    .split('/')
    .filter((seg) => seg.length > 0 && !seg.startsWith(':') && !/^\{.*\}$/.test(seg))
    .map((seg) => seg.replace(/[-_]+/g, ' '));
  return words.length > 0 ? `${verb} ${words.join(' ')}` : `${verb} root`;
}

export function deriveBusinessFunctions(paths: readonly ReachablePath[]): string[] {
  return Array.from(new Set(paths.map((p) => businessFunctionFromEntrypoint(p.entrypoint))));
}
