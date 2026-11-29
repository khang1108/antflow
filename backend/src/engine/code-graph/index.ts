import { ValidationError } from '../../core/errors';
import {
  codeGraphArtifactSchema,
  type RouteInputField,
  type TechnicalIoEffect,
} from '../../contracts/types';
import {
  computeAttackPaths,
  computeDiffBlastRadius,
  computeGodNodes,
  computeSharedStateContention,
  computeSurprisingConnections,
} from './analyze';
import { findDependencyReachability } from './dependencyReachability';
import { detectRepositoryFiles } from './detect';
import { createSecretRedactor } from '../guardrails/secretRedactor';
import { loadSandboxEnv } from './envResolver';
import { extractPythonFiles } from './extractPy';
import { extractTypeScriptFile } from './extractTs';
import {
  canonicalizeChannelMatchKey,
  type CrossServiceLink,
  type CrossServiceTrustGap,
  type FleetKnowledgeGraph,
} from './fleetGraph';
import { mergeAndEnrichExtractions } from './securityEnricher';
import type {
  BuildCodeGraphOptions,
  CodeGraphQueryInput,
  FileExtraction,
  RawCodeGraphEdge,
  RawCodeGraphNode,
  SecurityCodeGraph,
} from './types';

export * from './types';
export * from './envResolver';
export * from './fleetGraph';
export * from './graphProjection';
export * from './astContext';

export function buildSecurityCodeGraph(options: BuildCodeGraphOptions): SecurityCodeGraph {
  const detected = detectRepositoryFiles({
    workspaceRoot: options.workspaceRoot,
    auditScope: options.auditScope,
    baseRef: options.baseRef,
    diffChangedFiles: options.diffChangedFiles,
    includeTests: options.includeTests,
    sourceRoots: options.sourceRoots,
  });

  const diskEnvMap = loadSandboxEnv(detected.workspaceRootReal, options.envFile);
  const envMap: Record<string, string> = { ...diskEnvMap };
  if (options.envOverrides) {
    const redactor = createSecretRedactor();
    for (const [key, value] of Object.entries(options.envOverrides)) {
      if (key && typeof value === 'string') {
        envMap[key] = redactor.redact(value);
      }
    }
  }
  const extractions: FileExtraction[] = [];
  const pyFiles = [];

  for (const file of detected.files) {
    if (file.language === 'ts_js') {
      extractions.push(extractTypeScriptFile(file.absolutePath, file.relativePath, envMap));
    } else if (file.language === 'python') {
      pyFiles.push(file);
    }
  }

  if (pyFiles.length > 0) {
    extractions.push(...extractPythonFiles(detected.workspaceRootReal, pyFiles, envMap));
  }

  const { nodes, edges } = mergeAndEnrichExtractions(extractions, {
    workspaceRoot: detected.workspaceRootReal,
  });
  const sharedStateContention = computeSharedStateContention(nodes, edges);
  const attackPaths = computeAttackPaths(nodes, edges, sharedStateContention);
  const godNodes = computeGodNodes(nodes, edges);
  const surprisingConnections = computeSurprisingConnections(nodes, edges);
  const diffBlastRadiusFiles =
    options.auditScope === 'diff_scoped'
      ? computeDiffBlastRadius(nodes, edges, detected.diffChangedFiles)
      : [];

  const entryCount = nodes.filter((n) => n.kind.startsWith('entry_')).length;
  const sinkCount = nodes.filter((n) => n.kind === 'sink').length;
  const symbolCount = nodes.filter((n) => n.kind === 'function' || n.kind === 'class').length;

  const artifact = codeGraphArtifactSchema.parse({
    targetId: options.targetId,
    auditScope: options.auditScope,
    baseRef: options.baseRef,
    stats: {
      files: detected.files.length,
      symbols: symbolCount,
      entrypoints: entryCount,
      sinks: sinkCount,
      attackPaths: attackPaths.length,
      sharedStateContentions: sharedStateContention.length,
    },
    godNodes,
    attackPaths,
    sharedStateContention,
    surprisingConnections,
    diffBlastRadiusFiles,
  });

  return {
    artifact,
    nodes,
    edges,
    externalCalls: extractions.flatMap((e) => e.externalCalls ?? []),
  };
}

export function querySecurityCodeGraph(
  graph: SecurityCodeGraph,
  input: CodeGraphQueryInput,
  options?: { fleet?: FleetKnowledgeGraph },
): Record<string, unknown> {
  const limit = Math.max(1, Math.min(input.limit ?? 20, 50));

  if (input.query === 'dependency_reachability') {
    const reachablePaths = findDependencyReachability(graph, input.filter);
    return { total: reachablePaths.length, reachablePaths: reachablePaths.slice(0, limit) };
  }

  const filter = typeof input.filter === 'string' ? input.filter.trim().toLowerCase() : undefined;

  switch (input.query) {
    case 'overview':
      return {
        targetId: graph.artifact.targetId,
        auditScope: graph.artifact.auditScope,
        stats: graph.artifact.stats,
        godNodes: graph.artifact.godNodes.slice(0, limit),
        sharedStateContention: graph.artifact.sharedStateContention.slice(0, limit),
        topAttackPaths: graph.artifact.attackPaths.slice(0, limit),
      };

    case 'attack_paths': {
      const items = filter
        ? graph.artifact.attackPaths.filter(
            (p) =>
              p.entrypoint.toLowerCase().includes(filter) ||
              p.sink.toLowerCase().includes(filter) ||
              p.filesInPath.some((f) => f.toLowerCase().includes(filter)),
          )
        : graph.artifact.attackPaths;
      return { total: items.length, attackPaths: items.slice(0, limit) };
    }

    case 'middleware_chain': {
      const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
      const entries = graph.nodes.filter(
        (n) =>
          n.kind.startsWith('entry_') &&
          (!filter || n.label.toLowerCase().includes(filter) || n.sourceFile.toLowerCase().includes(filter)),
      );
      const chains = entries.slice(0, limit).map((entry) => {
        const guards = graph.edges
          .filter((e) => e.source === entry.id && e.relation === 'guarded_by')
          .map((e) => {
            const mw = nodeMap.get(e.target);
            return {
              guard: mw?.metadata?.guardName ?? mw?.label ?? e.target,
              location: e.location ?? entry.sourceFile,
            };
          });
        return {
          entrypoint: entry.label,
          sourceFile: entry.sourceFile,
          line: entry.line,
          guards,
        };
      });
      return { total: chains.length, routes: chains };
    }

    case 'shared_state': {
      const items = filter
        ? graph.artifact.sharedStateContention.filter(
            (c) =>
              c.storeName.toLowerCase().includes(filter) ||
              c.writers.some((w) => w.entrypoint.toLowerCase().includes(filter)),
          )
        : graph.artifact.sharedStateContention;
      return { total: items.length, sharedStateContention: items.slice(0, limit) };
    }

    case 'god_nodes':
      return { godNodes: graph.artifact.godNodes.slice(0, limit) };

    case 'blast_radius':
      return {
        auditScope: graph.artifact.auditScope,
        diffBlastRadiusFiles: graph.artifact.diffBlastRadiusFiles.slice(0, limit),
      };

    case 'search_symbol': {
      if (!filter) {
        throw new ValidationError('filter is required for search_symbol queries');
      }
      const matches = graph.nodes
        .filter(
          (n) =>
            n.label.toLowerCase().includes(filter) ||
            n.sourceFile.toLowerCase().includes(filter),
        )
        .slice(0, limit);
      const matchIds = new Set(matches.map((m) => m.id));
      const relatedEdges = graph.edges
        .filter((e) => matchIds.has(e.source) || matchIds.has(e.target))
        .slice(0, limit * 2);
      return { matches, relatedEdges };
    }

    case 'symbol_skeleton': {
      const symbolKinds = new Set([
        'function',
        'class',
        'entry_http',
        'entry_bridge',
        'entry_ai_tool',
        'middleware',
        'state_store',
      ]);
      const candidates = graph.nodes.filter((n) => {
        if (!symbolKinds.has(n.kind)) return false;
        if (!filter) return true;
        return (
          n.label.toLowerCase().includes(filter) ||
          n.sourceFile.toLowerCase().includes(filter) ||
          n.id.toLowerCase().includes(filter)
        );
      });
      const matches = candidates.slice(0, limit).map((n) => ({
        id: n.id,
        label: n.label,
        kind: n.kind,
        sourceFile: n.sourceFile,
        line: n.line,
        signatureSummary: formatNodeSignatureSummary(n),
      }));
      return { total: candidates.length, matches };
    }

    case 'sibling_handlers': {
      const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
      const entries = graph.nodes.filter((n) => n.kind.startsWith('entry_'));
      const matchedEntries = filter
        ? entries.filter(
            (e) =>
              e.label.toLowerCase().includes(filter) ||
              (e.metadata?.routePath?.toLowerCase().includes(filter) ?? false) ||
              e.sourceFile.toLowerCase().includes(filter) ||
              (e.metadata?.routerVar?.toLowerCase().includes(filter) ?? false) ||
              e.id.toLowerCase().includes(filter),
          )
        : entries;

      let seedEntries = matchedEntries;
      if (filter && seedEntries.length === 0) {
        const matchedSymbolIds = new Set(
          graph.nodes
            .filter(
              (n) =>
                !n.kind.startsWith('entry_') &&
                (n.label.toLowerCase().includes(filter) || n.id.toLowerCase().includes(filter)),
            )
            .map((n) => n.id),
        );
        const callerEntryIds = new Set(
          graph.edges
            .filter((e) => e.relation === 'calls' && matchedSymbolIds.has(e.target))
            .map((e) => e.source),
        );
        seedEntries = entries.filter((e) => callerEntryIds.has(e.id));
        if (seedEntries.length === 0) {
          const matchedFiles = new Set(
            graph.nodes.filter((n) => matchedSymbolIds.has(n.id)).map((n) => n.sourceFile),
          );
          seedEntries = entries.filter((e) => matchedFiles.has(e.sourceFile));
        }
      }

      const siblingMap = new Map<string, RawCodeGraphNode>();
      for (const seed of seedEntries) {
        const directFileMatch = Boolean(filter && seed.sourceFile.toLowerCase().includes(filter));
        for (const candidate of entries) {
          if (candidate.sourceFile !== seed.sourceFile) continue;
          if (
            !directFileMatch &&
            seed.metadata?.routerVar &&
            candidate.metadata?.routerVar &&
            candidate.metadata.routerVar !== seed.metadata.routerVar
          ) {
            continue;
          }
          siblingMap.set(candidate.id, candidate);
        }
      }

      const ordered = Array.from(siblingMap.values()).sort(
        (a, b) => a.sourceFile.localeCompare(b.sourceFile) || a.line - b.line,
      );
      const siblings = ordered.slice(0, limit).map((entry) => {
        const guards = graph.edges
          .filter((e) => e.source === entry.id && e.relation === 'guarded_by')
          .map((e) => {
            const mw = nodeMap.get(e.target);
            return {
              guard: mw?.metadata?.guardName ?? mw?.label ?? e.target,
              location: e.location ?? entry.sourceFile,
            };
          });
        return {
          id: entry.id,
          entrypoint: entry.label,
          kind: entry.kind,
          sourceFile: entry.sourceFile,
          line: entry.line,
          ...(entry.metadata?.routerVar ? { routerVar: entry.metadata.routerVar } : {}),
          guards,
        };
      });
      return { total: ordered.length, siblings };
    }

    case 'trace_call_chain':
      return executeTraceCallChainQuery(graph, input, limit, options?.fleet);

    case 'inspect_route_contract':
      return executeInspectRouteContractQuery(graph, input, limit, options?.fleet);

    case 'find_shared_io':
      return executeFindSharedIoQuery(graph, input, limit);

    default:
      return {};
  }
}

const CALLEE_TRACE_RELATIONS: ReadonlySet<RawCodeGraphEdge['relation']> = new Set([
  'calls',
  'reaches_sink',
  'reads_state',
  'writes_state',
  'publishes_to',
]);

const CALLER_TRACE_RELATIONS: ReadonlySet<RawCodeGraphEdge['relation']> = new Set([
  'calls',
  'mounts',
  'consumes_from',
]);

const CALLER_SINK_OR_STORE_RELATIONS: ReadonlySet<RawCodeGraphEdge['relation']> = new Set([
  'calls',
  'mounts',
  'consumes_from',
  'reaches_sink',
  'reads_state',
  'writes_state',
]);

function summarizeTraceNode(node: RawCodeGraphNode) {
  return {
    id: node.id,
    label: node.label,
    kind: node.kind,
    sourceFile: node.sourceFile,
    line: node.line,
    signatureSummary: formatNodeSignatureSummary(node),
    ...(node.metadata?.txScoped !== undefined ? { txScoped: node.metadata.txScoped } : {}),
    ...(node.metadata?.ioEffects && node.metadata.ioEffects.length > 0
      ? { ioEffects: node.metadata.ioEffects }
      : {}),
  };
}

function matchTraceStartingNodes(
  nodes: readonly RawCodeGraphNode[],
  symbolOrRoute: string,
  limit: number,
): RawCodeGraphNode[] {
  const nonFileNodes = nodes.filter((n) => n.kind !== 'file');
  const exact = nonFileNodes.filter(
    (n) =>
      n.id === symbolOrRoute ||
      n.label === symbolOrRoute ||
      n.metadata?.routePath === symbolOrRoute,
  );
  if (exact.length > 0) return exact.slice(0, limit);

  const lower = symbolOrRoute.toLowerCase();
  const ciExact = nonFileNodes.filter(
    (n) =>
      n.id.toLowerCase() === lower ||
      n.label.toLowerCase() === lower ||
      n.metadata?.routePath?.toLowerCase() === lower,
  );
  if (ciExact.length > 0) return ciExact.slice(0, limit);

  const sub = nonFileNodes.filter(
    (n) =>
      n.label.toLowerCase().includes(lower) ||
      (n.metadata?.routePath?.toLowerCase().includes(lower) ?? false) ||
      n.id.toLowerCase().includes(lower) ||
      n.sourceFile.toLowerCase().includes(lower),
  );
  if (sub.length > 0) return sub.slice(0, limit);

  const dotIdx = symbolOrRoute.indexOf('.');
  if (dotIdx > 0) {
    const classPart = symbolOrRoute.slice(0, dotIdx).toLowerCase();
    const methodPart = symbolOrRoute.slice(dotIdx + 1).replace(/\(\)$/, '').toLowerCase();
    const classFiles = new Set(
      nonFileNodes
        .filter((n) => n.kind === 'class' && n.label.toLowerCase() === classPart)
        .map((n) => n.sourceFile),
    );
    if (classFiles.size > 0) {
      const classMethodMatches = nonFileNodes.filter((n) => {
        if (!classFiles.has(n.sourceFile)) return false;
        const bare = n.label.replace(/^\./, '').replace(/\(\)$/, '').toLowerCase();
        return bare === methodPart;
      });
      if (classMethodMatches.length > 0) return classMethodMatches.slice(0, limit);
    }
  }

  return [];
}

function executeTraceCallChainQuery(
  graph: SecurityCodeGraph,
  input: CodeGraphQueryInput,
  limit: number,
  fleet?: FleetKnowledgeGraph,
): Record<string, unknown> {
  let symbolOrRoute = '';
  let direction: 'callees' | 'callers' = 'callees';
  let maxDepth = 4;
  let crossRepo = true;

  if (typeof input.filter === 'string') {
    symbolOrRoute = input.filter.trim();
  } else if (input.filter && typeof input.filter === 'object' && 'symbolOrRoute' in input.filter) {
    symbolOrRoute = input.filter.symbolOrRoute.trim();
    if (input.filter.direction === 'callees' || input.filter.direction === 'callers') {
      direction = input.filter.direction;
    }
    if (typeof input.filter.maxDepth === 'number' && Number.isFinite(input.filter.maxDepth)) {
      maxDepth = Math.max(1, Math.min(Math.trunc(input.filter.maxDepth), 6));
    }
    if (typeof input.filter.crossRepo === 'boolean') {
      crossRepo = input.filter.crossRepo;
    }
  }

  if (!symbolOrRoute) {
    throw new ValidationError('symbolOrRoute is required for trace_call_chain queries');
  }

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const rootNodes = matchTraceStartingNodes(graph.nodes, symbolOrRoute, limit);
  const visited = new Set<string>(rootNodes.map((n) => n.id));
  const reachedNodes: RawCodeGraphNode[] = [...rootNodes];
  const queue: Array<{ id: string; depth: number }> = rootNodes.map((n) => ({ id: n.id, depth: 0 }));

  const hops: Array<Record<string, unknown>> = [];
  const seenHopKeys = new Set<string>();
  const maxHops = Math.max(limit * 4, 80);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.depth >= maxDepth) continue;
    const currNode = nodeMap.get(curr.id);
    if (!currNode) continue;

    for (const edge of graph.edges) {
      if (direction === 'callees') {
        if (edge.source !== curr.id || !CALLEE_TRACE_RELATIONS.has(edge.relation)) continue;
        const targetNode = nodeMap.get(edge.target);
        if (!targetNode) continue;
        const hopKey = `${edge.source}|${edge.target}|${edge.relation}`;
        if (!seenHopKeys.has(hopKey) && hops.length < maxHops) {
          seenHopKeys.add(hopKey);
          hops.push({
            depth: curr.depth + 1,
            relation: edge.relation,
            confidence: edge.confidence,
            ...(edge.location ? { location: edge.location } : {}),
            from: summarizeTraceNode(currNode),
            to: summarizeTraceNode(targetNode),
          });
        }
        if (!visited.has(targetNode.id)) {
          visited.add(targetNode.id);
          reachedNodes.push(targetNode);
          queue.push({ id: targetNode.id, depth: curr.depth + 1 });
        }
      } else {
        const allowed =
          currNode.kind === 'sink' || currNode.kind === 'state_store'
            ? CALLER_SINK_OR_STORE_RELATIONS
            : CALLER_TRACE_RELATIONS;
        if (edge.target !== curr.id || !allowed.has(edge.relation)) continue;
        const sourceNode = nodeMap.get(edge.source);
        if (!sourceNode) continue;
        const hopKey = `${edge.source}|${edge.target}|${edge.relation}`;
        if (!seenHopKeys.has(hopKey) && hops.length < maxHops) {
          seenHopKeys.add(hopKey);
          hops.push({
            depth: curr.depth + 1,
            relation: edge.relation,
            confidence: edge.confidence,
            ...(edge.location ? { location: edge.location } : {}),
            from: summarizeTraceNode(sourceNode),
            to: summarizeTraceNode(currNode),
          });
        }
        if (!visited.has(sourceNode.id)) {
          visited.add(sourceNode.id);
          reachedNodes.push(sourceNode);
          queue.push({ id: sourceNode.id, depth: curr.depth + 1 });
        }
      }
    }
  }

  const crossRepoLinks: Array<Record<string, unknown>> = [];
  const seenCrossKeys = new Set<string>();
  const targetId = graph.artifact.targetId;

  if (crossRepo && fleet) {
    const pushCrossLink = (
      dir: 'downstream' | 'upstream',
      link: CrossServiceLink,
      gap: CrossServiceTrustGap | undefined,
    ) => {
      const cKey = `${dir}:${link.producerServiceId}->${link.consumerServiceId}:${link.protocol}:${link.channelName}`;
      if (seenCrossKeys.has(cKey)) return;
      seenCrossKeys.add(cKey);
      crossRepoLinks.push({
        direction: dir,
        producerServiceId: link.producerServiceId,
        consumerServiceId: link.consumerServiceId,
        protocol: link.protocol,
        channelName: link.channelName,
        source: link.source,
        confidence: link.confidence,
        ...(link.producerLocation ? { producerLocation: link.producerLocation } : {}),
        ...(link.consumerLocation ? { consumerLocation: link.consumerLocation } : {}),
        trustGap: Boolean(link.trustGap || gap),
        ...(link.forwardedIdentityHeaders ? { forwardedIdentityHeaders: link.forwardedIdentityHeaders } : {}),
        ...(link.forwardedIdentityFields ? { forwardedIdentityFields: link.forwardedIdentityFields } : {}),
        ...(gap ? { reason: gap.reason } : {}),
      });
    };

    if (direction === 'callees') {
      for (const node of reachedNodes) {
        if (node.kind === 'channel' && node.metadata?.channelProtocol && node.metadata.channelName) {
          const proto = node.metadata.channelProtocol;
          const matchKey = canonicalizeChannelMatchKey(proto, node.metadata.channelName);
          for (const link of fleet.crossServiceLinks) {
            if (link.producerServiceId !== targetId || link.protocol !== proto) continue;
            if (canonicalizeChannelMatchKey(link.protocol, link.channelName) !== matchKey) continue;
            const gap = fleet.trustGaps.find(
              (g) =>
                g.producerServiceId === targetId &&
                g.consumerServiceId === link.consumerServiceId &&
                g.protocol === proto &&
                canonicalizeChannelMatchKey(g.protocol, g.consumerRoute) === matchKey,
            );
            pushCrossLink('downstream', link, gap);
          }
        }
      }
      const needleLower = symbolOrRoute.toLowerCase();
      for (const link of fleet.crossServiceLinks) {
        if (link.producerServiceId !== targetId) continue;
        if (link.source === 'declared' || link.channelName.toLowerCase().includes(needleLower)) {
          const matchKey = canonicalizeChannelMatchKey(link.protocol, link.channelName);
          const gap = fleet.trustGaps.find(
            (g) =>
              g.producerServiceId === targetId &&
              g.consumerServiceId === link.consumerServiceId &&
              g.protocol === link.protocol &&
              canonicalizeChannelMatchKey(g.protocol, g.consumerRoute) === matchKey,
          );
          if (link.channelName.toLowerCase().includes(needleLower)) {
            pushCrossLink('downstream', link, gap);
          }
        }
      }
    } else {
      for (const node of reachedNodes) {
        if (node.kind === 'entry_http' && node.metadata?.routePath) {
          const matchKey = canonicalizeChannelMatchKey('http', node.metadata.routePath);
          for (const link of fleet.crossServiceLinks) {
            if (link.consumerServiceId !== targetId || link.protocol !== 'http') continue;
            if (canonicalizeChannelMatchKey('http', link.channelName) !== matchKey) continue;
            const gap = fleet.trustGaps.find(
              (g) =>
                g.producerServiceId === link.producerServiceId &&
                g.consumerServiceId === targetId &&
                g.protocol === 'http' &&
                canonicalizeChannelMatchKey('http', g.consumerRoute) === matchKey,
            );
            pushCrossLink('upstream', link, gap);
          }
        } else if (node.kind === 'channel' && node.metadata?.channelProtocol && node.metadata.channelName) {
          const proto = node.metadata.channelProtocol;
          const matchKey = canonicalizeChannelMatchKey(proto, node.metadata.channelName);
          for (const link of fleet.crossServiceLinks) {
            if (link.consumerServiceId !== targetId || link.protocol !== proto) continue;
            if (canonicalizeChannelMatchKey(link.protocol, link.channelName) !== matchKey) continue;
            const gap = fleet.trustGaps.find(
              (g) =>
                g.producerServiceId === link.producerServiceId &&
                g.consumerServiceId === targetId &&
                g.protocol === proto &&
                canonicalizeChannelMatchKey(g.protocol, g.consumerRoute) === matchKey,
            );
            pushCrossLink('upstream', link, gap);
          }
        }
      }
    }
  }

  return {
    symbolOrRoute,
    direction,
    maxDepth,
    rootMatches: rootNodes.map(summarizeTraceNode),
    hops,
    crossRepoLinks,
  };
}

function isNodeOwnTxScoped(node: RawCodeGraphNode | undefined): boolean {
  if (!node?.metadata) return false;
  if (node.metadata.txScoped !== undefined) return node.metadata.txScoped;
  return Boolean(node.metadata.hasAtomicLockHint);
}

function executeInspectRouteContractQuery(
  graph: SecurityCodeGraph,
  input: CodeGraphQueryInput,
  limit: number,
  fleet?: FleetKnowledgeGraph,
): Record<string, unknown> {
  let routeFilter: string | undefined;
  if (typeof input.filter === 'string') {
    routeFilter = input.filter.trim() || undefined;
  } else if (input.filter && typeof input.filter === 'object' && 'route' in input.filter) {
    routeFilter = input.filter.route.trim() || undefined;
  }

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const callAdj = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.relation === 'calls') {
      const list = callAdj.get(edge.source) ?? [];
      list.push(edge.target);
      callAdj.set(edge.source, list);
    }
  }

  const allEntries = graph.nodes.filter((n) => n.kind.startsWith('entry_'));
  const matchedEntries = routeFilter
    ? allEntries.filter((entry) => {
        const needle = routeFilter.toLowerCase();
        if (
          entry.label.toLowerCase().includes(needle) ||
          (entry.metadata?.routePath?.toLowerCase().includes(needle) ?? false) ||
          entry.id.toLowerCase().includes(needle)
        ) {
          return true;
        }
        if (entry.metadata?.routePath) {
          const methodPrefix = /^(GET|POST|PUT|PATCH|DELETE)\s+/i.exec(routeFilter);
          if (
            methodPrefix?.[1] &&
            entry.metadata.httpMethod &&
            methodPrefix[1].toUpperCase() !== entry.metadata.httpMethod.toUpperCase()
          ) {
            return false;
          }
          return (
            canonicalizeChannelMatchKey('http', entry.metadata.routePath) ===
            canonicalizeChannelMatchKey('http', routeFilter)
          );
        }
        return false;
      })
    : allEntries;

  const targetId = graph.artifact.targetId;
  const contracts = matchedEntries.slice(0, limit).map((entry) => {
    const guards = graph.edges
      .filter((e) => e.source === entry.id && e.relation === 'guarded_by')
      .map((e) => {
        const mw = nodeMap.get(e.target);
        return {
          guard: mw?.metadata?.guardName ?? mw?.label ?? e.target,
          location: e.location ?? entry.sourceFile,
        };
      });

    // Path-aware (nodeId, underTx) BFS up to 6 call hops
    const startTx = isNodeOwnTxScoped(entry);
    const stateQueue: Array<{ id: string; underTx: boolean; depth: number }> = [
      { id: entry.id, underTx: startTx, depth: 0 },
    ];
    const seenStateKeys = new Set<string>([`${entry.id}|${startTx ? '1' : '0'}`]);
    const reachableFnIds = new Set<string>([entry.id]);
    const statesByNode = new Map<string, Set<boolean>>([[entry.id, new Set([startTx])]]);

    while (stateQueue.length > 0) {
      const curr = stateQueue.shift()!;
      if (curr.depth >= 6) continue;
      for (const nextId of callAdj.get(curr.id) ?? []) {
        const nextNode = nodeMap.get(nextId);
        if (!nextNode) continue;
        const nextUnderTx = curr.underTx || isNodeOwnTxScoped(nextNode);
        const sKey = `${nextId}|${nextUnderTx ? '1' : '0'}`;
        reachableFnIds.add(nextId);
        const boolSet = statesByNode.get(nextId) ?? new Set<boolean>();
        boolSet.add(nextUnderTx);
        statesByNode.set(nextId, boolSet);
        if (!seenStateKeys.has(sKey)) {
          seenStateKeys.add(sKey);
          stateQueue.push({ id: nextId, underTx: nextUnderTx, depth: curr.depth + 1 });
        }
      }
    }

    const effectsSet = new Set<TechnicalIoEffect>();
    const readsSet = new Set<string>();
    const writesSet = new Set<string>();
    const acceptedHeadersSet = new Set<string>(entry.metadata?.acceptedHeaders ?? []);
    let inputSchemaName: string | null = entry.metadata?.inputSchemaName ?? null;
    let inputSchemaFields: RouteInputField[] = entry.metadata?.inputSchemaFields
      ? [...entry.metadata.inputSchemaFields]
      : [];

    const writerNodeIds = new Set<string>();
    let hasAwaitBetweenReadAndWrite = false;

    for (const fnId of reachableFnIds) {
      const fnNode = nodeMap.get(fnId);
      if (!fnNode) continue;
      for (const eff of fnNode.metadata?.ioEffects ?? []) {
        effectsSet.add(eff);
        if (eff === 'DB_WRITE') writerNodeIds.add(fnId);
      }
      if (fnNode.metadata?.txScoped === true) {
        effectsSet.add('TX_SCOPE');
      }
      for (const h of fnNode.metadata?.acceptedHeaders ?? []) {
        acceptedHeadersSet.add(h);
      }
      if (!inputSchemaName && fnNode.metadata?.inputSchemaName) {
        inputSchemaName = fnNode.metadata.inputSchemaName;
      }
      if (inputSchemaFields.length === 0 && fnNode.metadata?.inputSchemaFields?.length) {
        inputSchemaFields = [...fnNode.metadata.inputSchemaFields];
      }

      const txStates = statesByNode.get(fnId);
      const reachableWithoutTx = txStates?.has(false) ?? false;
      if (reachableWithoutTx && fnNode.metadata?.hasAwaitBetweenReadAndWrite === true) {
        hasAwaitBetweenReadAndWrite = true;
      }
    }

    const reachedOutboundChannels: Array<{ protocol: RawCodeGraphNode['metadata'] extends infer M ? M extends { channelProtocol?: infer P } ? NonNullable<P> : never : never; matchKey: string }> = [];
    const consumedChannels: Array<{ protocol: NonNullable<GraphNodeProtocol>; matchKey: string }> = [];

    for (const edge of graph.edges) {
      if (reachableFnIds.has(edge.source)) {
        if (edge.relation === 'reads_state') {
          effectsSet.add('DB_READ');
          const store = nodeMap.get(edge.target);
          readsSet.add(store?.metadata?.storeName ?? store?.label ?? edge.target);
        } else if (edge.relation === 'writes_state') {
          effectsSet.add('DB_WRITE');
          writerNodeIds.add(edge.source);
          const store = nodeMap.get(edge.target);
          writesSet.add(store?.metadata?.storeName ?? store?.label ?? edge.target);
        } else if (edge.relation === 'reaches_sink') {
          const sink = nodeMap.get(edge.target);
          const cat = sink?.metadata?.sinkCategory;
          if (cat === 'SINK_HTTP_OUTBOUND') effectsSet.add('HTTP_CLIENT');
          else if (cat === 'SINK_FS_ARCHIVE') effectsSet.add('FS_IO');
          else if (cat === 'SINK_LLM_PROMPT') effectsSet.add('LLM_CALL');
          else if (cat === 'SINK_DB_QUERY') effectsSet.add('DB_READ');
          else if (cat === 'SINK_LEDGER_WRITE') {
            effectsSet.add('DB_WRITE');
            writerNodeIds.add(edge.source);
          }
        } else if (edge.relation === 'publishes_to') {
          const ch = nodeMap.get(edge.target);
          const proto = ch?.metadata?.channelProtocol;
          if (proto === 'http' || proto === 'grpc') effectsSet.add('HTTP_CLIENT');
          else if (proto === 'kafka' || proto === 'mq') effectsSet.add('QUEUE_PUB');
          if (proto && ch?.metadata?.channelName) {
            reachedOutboundChannels.push({
              protocol: proto,
              matchKey: canonicalizeChannelMatchKey(proto, ch.metadata.channelName),
            });
          }
        }
      }
      if (edge.relation === 'consumes_from' && reachableFnIds.has(edge.target)) {
        effectsSet.add('QUEUE_SUB');
        const ch = nodeMap.get(edge.source);
        if (ch?.metadata?.channelProtocol && ch.metadata.channelName) {
          consumedChannels.push({
            protocol: ch.metadata.channelProtocol,
            matchKey: canonicalizeChannelMatchKey(ch.metadata.channelProtocol, ch.metadata.channelName),
          });
        }
      }
    }

    let txScoped: boolean | null = null;
    if (writerNodeIds.size > 0) {
      let allProtected = true;
      for (const writerId of writerNodeIds) {
        const txStates = statesByNode.get(writerId);
        if (!txStates || txStates.has(false)) {
          allProtected = false;
          break;
        }
      }
      txScoped = allProtected;
    }

    let crossRepoPeers: {
      upstreamCallers: CrossServiceLink[];
      downstreamTargets: CrossServiceLink[];
      trustGaps: CrossServiceTrustGap[];
    } = {
      upstreamCallers: [],
      downstreamTargets: [],
      trustGaps: [],
    };

    if (fleet) {
      const routeMatchKey = entry.metadata?.routePath
        ? canonicalizeChannelMatchKey('http', entry.metadata.routePath)
        : null;

      const upstreamCallers = fleet.crossServiceLinks.filter((l) => {
        if (l.consumerServiceId !== targetId) return false;
        const lKey = canonicalizeChannelMatchKey(l.protocol, l.channelName);
        if (routeMatchKey && l.protocol === 'http' && lKey === routeMatchKey) return true;
        return consumedChannels.some((c) => c.protocol === l.protocol && c.matchKey === lKey);
      });

      const downstreamTargets = fleet.crossServiceLinks.filter((l) => {
        if (l.producerServiceId !== targetId) return false;
        const lKey = canonicalizeChannelMatchKey(l.protocol, l.channelName);
        return reachedOutboundChannels.some((c) => c.protocol === l.protocol && c.matchKey === lKey);
      });

      const trustGaps = fleet.trustGaps.filter((g) => {
        const gKey = canonicalizeChannelMatchKey(g.protocol, g.consumerRoute);
        if (g.consumerServiceId === targetId) {
          if (routeMatchKey && g.protocol === 'http' && gKey === routeMatchKey) return true;
          if (consumedChannels.some((c) => c.protocol === g.protocol && c.matchKey === gKey)) return true;
        }
        if (g.producerServiceId === targetId) {
          if (g.producerEntry === entry.label) return true;
          if (reachedOutboundChannels.some((c) => c.protocol === g.protocol && c.matchKey === gKey)) return true;
        }
        return false;
      });

      crossRepoPeers = { upstreamCallers, downstreamTargets, trustGaps };
    }

    return {
      id: entry.id,
      entrypoint: entry.label,
      kind: entry.kind,
      httpMethod: entry.metadata?.httpMethod ?? null,
      routePath: entry.metadata?.routePath ?? null,
      sourceFile: entry.sourceFile,
      line: entry.line,
      guards,
      inputSchemaName,
      inputSchemaFields,
      acceptedHeaders: [...acceptedHeadersSet],
      ioEffects: [...effectsSet],
      stateResources: {
        reads: [...readsSet],
        writes: [...writesSet],
      },
      txScoped,
      hasAwaitBetweenReadAndWrite,
      crossRepoPeers,
    };
  });

  return { total: contracts.length, routes: contracts };
}

type GraphNodeProtocol = NonNullable<RawCodeGraphNode['metadata']>['channelProtocol'];

function executeFindSharedIoQuery(
  graph: SecurityCodeGraph,
  input: CodeGraphQueryInput,
  limit: number,
): Record<string, unknown> {
  let resourceFilter: string | undefined;
  if (typeof input.filter === 'string') {
    resourceFilter = input.filter.trim().toLowerCase() || undefined;
  } else if (input.filter && typeof input.filter === 'object' && 'resourceId' in input.filter) {
    resourceFilter = input.filter.resourceId.trim().toLowerCase() || undefined;
  }

  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const reverseCallAdj = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.relation === 'calls' || edge.relation === 'mounts') {
      const list = reverseCallAdj.get(edge.target) ?? [];
      list.push(edge.source);
      reverseCallAdj.set(edge.target, list);
    }
  }

  const stores = graph.nodes.filter((n) => {
    if (n.kind !== 'state_store') return false;
    if (!resourceFilter) return true;
    return (
      n.id.toLowerCase().includes(resourceFilter) ||
      n.label.toLowerCase().includes(resourceFilter) ||
      (n.metadata?.storeName?.toLowerCase().includes(resourceFilter) ?? false)
    );
  });

  const traceBackToEntries = (accessorFnId: string) => {
    const fnNode = nodeMap.get(accessorFnId);
    if (!fnNode) return [];
    const fnOwnTx = isNodeOwnTxScoped(fnNode);
    const fnAwaitRW = Boolean(fnNode.metadata?.hasAwaitBetweenReadAndWrite);

    if (fnNode.kind.startsWith('entry_')) {
      return [
        {
          entrypoint: fnNode.label,
          handlerId: fnNode.id,
          sourceFile: fnNode.sourceFile,
          line: fnNode.line,
          txScoped: fnOwnTx,
          hasAwaitBetweenReadAndWrite: fnAwaitRW,
        },
      ];
    }

    const queue: Array<{ id: string; anyTx: boolean; depth: number }> = [
      { id: fnNode.id, anyTx: fnOwnTx, depth: 0 },
    ];
    const seenState = new Set<string>([`${fnNode.id}|${fnOwnTx ? '1' : '0'}`]);
    const entryTxMap = new Map<string, { entry: RawCodeGraphNode; allPathsTx: boolean; awaitRW: boolean }>();

    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currNode = nodeMap.get(curr.id);
      if (!currNode) continue;

      if (currNode.kind.startsWith('entry_')) {
        const existing = entryTxMap.get(currNode.id);
        const pathAwait = fnAwaitRW || (!curr.anyTx && Boolean(currNode.metadata?.hasAwaitBetweenReadAndWrite));
        if (existing) {
          existing.allPathsTx = existing.allPathsTx && curr.anyTx;
          existing.awaitRW = existing.awaitRW || pathAwait;
        } else {
          entryTxMap.set(currNode.id, {
            entry: currNode,
            allPathsTx: curr.anyTx,
            awaitRW: pathAwait,
          });
        }
        continue;
      }

      if (curr.depth >= 6) continue;
      for (const prevId of reverseCallAdj.get(curr.id) ?? []) {
        const prevNode = nodeMap.get(prevId);
        if (!prevNode) continue;
        const nextTx = curr.anyTx || isNodeOwnTxScoped(prevNode);
        const sKey = `${prevId}|${nextTx ? '1' : '0'}`;
        if (!seenState.has(sKey)) {
          seenState.add(sKey);
          queue.push({ id: prevId, anyTx: nextTx, depth: curr.depth + 1 });
        }
      }
    }

    if (entryTxMap.size === 0) {
      return [
        {
          entrypoint: fnNode.label,
          handlerId: fnNode.id,
          sourceFile: fnNode.sourceFile,
          line: fnNode.line,
          txScoped: fnOwnTx,
          hasAwaitBetweenReadAndWrite: fnAwaitRW,
        },
      ];
    }

    return Array.from(entryTxMap.values()).map(({ entry, allPathsTx, awaitRW }) => ({
      entrypoint: entry.label,
      handlerId: fnNode.id,
      sourceFile: fnNode.sourceFile,
      line: fnNode.line,
      txScoped: allPathsTx,
      hasAwaitBetweenReadAndWrite: awaitRW,
    }));
  };

  const resources = stores.map((store) => {
    const readerMap = new Map<
      string,
      { entrypoint: string; handlerId: string; sourceFile: string; line: number; txScoped: boolean }
    >();
    const writerMap = new Map<
      string,
      {
        entrypoint: string;
        handlerId: string;
        sourceFile: string;
        line: number;
        txScoped: boolean;
        hasAwaitBetweenReadAndWrite: boolean;
      }
    >();

    for (const edge of graph.edges) {
      if (edge.target !== store.id) continue;
      if (edge.relation === 'reads_state') {
        for (const item of traceBackToEntries(edge.source)) {
          const key = `${item.entrypoint}|${item.handlerId}`;
          const prev = readerMap.get(key);
          if (prev) {
            prev.txScoped = prev.txScoped && item.txScoped;
          } else {
            readerMap.set(key, {
              entrypoint: item.entrypoint,
              handlerId: item.handlerId,
              sourceFile: item.sourceFile,
              line: item.line,
              txScoped: item.txScoped,
            });
          }
        }
      } else if (edge.relation === 'writes_state') {
        for (const item of traceBackToEntries(edge.source)) {
          const key = `${item.entrypoint}|${item.handlerId}`;
          const prev = writerMap.get(key);
          if (prev) {
            prev.txScoped = prev.txScoped && item.txScoped;
            prev.hasAwaitBetweenReadAndWrite =
              prev.hasAwaitBetweenReadAndWrite || item.hasAwaitBetweenReadAndWrite;
          } else {
            writerMap.set(key, item);
          }
        }
      }
    }

    const readers = Array.from(readerMap.values());
    const writers = Array.from(writerMap.values());
    const raceCandidate =
      writers.some((w) => !w.txScoped) &&
      (writers.length >= 2 || writers.some((w) => w.hasAwaitBetweenReadAndWrite));

    return {
      resourceId: store.id,
      storeName: store.metadata?.storeName ?? store.label,
      sourceFile: store.sourceFile,
      line: store.line,
      readers,
      writers,
      raceCandidate,
    };
  });

  return { total: resources.length, resources: resources.slice(0, limit) };
}

function formatNodeSignatureSummary(node: RawCodeGraphNode): string {
  if (node.metadata?.signatureSummary) {
    return node.metadata.signatureSummary;
  }
  if (node.kind === 'function') {
    const clean = node.label.endsWith(')') ? node.label : `${node.label}()`;
    return clean.startsWith('.') ? `method ${clean.slice(1)}` : `function ${clean}`;
  }
  if (node.kind === 'class') {
    return `class ${node.label}`;
  }
  if (node.kind.startsWith('entry_')) {
    return `entrypoint ${node.label}`;
  }
  return `${node.kind} ${node.label}`;
}

export function renderCodeGraphReport(graph: SecurityCodeGraph): string {
  const { artifact } = graph;
  const lines = [
    `# Security Graphify Report — ${artifact.targetId}`,
    `Scope: ${artifact.auditScope} | Files: ${artifact.stats.files} | Symbols: ${artifact.stats.symbols} | Entrypoints: ${artifact.stats.entrypoints} | Sinks: ${artifact.stats.sinks}`,
    '',
    '## God Nodes (File Hubs Excluded)',
    ...artifact.godNodes.map((g) => `- ${g.label} (${g.edges} edges)`),
    '',
    '## Shared State Contention',
    ...artifact.sharedStateContention.map(
      (c) =>
        `- Store \`${c.storeName}\`: ${c.writers.map((w) => `${w.entrypoint} [${w.file}:${w.line}, lock=${w.hasAtomicLockHint}]`).join(' vs ')}`,
    ),
    '',
    '## Prioritized Attack Paths',
    ...artifact.attackPaths
      .slice(0, 15)
      .map(
        (p) =>
          `- ${p.entrypoint} -> ${p.sink} | Guards: [${p.guards.join(', ') || 'NONE'}] | Files: ${p.filesInPath.join(' -> ')}`,
      ),
  ];

  if (artifact.diffBlastRadiusFiles.length > 0) {
    lines.push('', '## Diff Blast Radius Files', ...artifact.diffBlastRadiusFiles.map((f) => `- ${f}`));
  }

  return lines.join('\n');
}
