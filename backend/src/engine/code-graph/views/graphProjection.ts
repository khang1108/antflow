import { readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  channelProtocolSchema,
  codeGraphArtifactSchema,
  codeGraphConfidenceSchema,
  codeGraphEdgeRelationSchema,
  codeGraphNodeKindSchema,
  routeInputFieldSchema,
  sinkCategorySchema,
  targetLanguageSchema,
  technicalIoEffectSchema,
  type TargetLanguage,
} from '../../../contracts/types';
import { resolveContainedPath } from '../../guardrails/pathContainment';
import type { SecretRedactor } from '../../guardrails/secretRedactor';
import { findDependencyReachability } from '../analyze/dependencyReachability';
import type { RawCodeGraphEdge, RawCodeGraphNode, SecurityCodeGraph } from '../types';

export const MAX_PROJECTED_NODES = 150;
export const MAX_PROJECTED_EDGES = 300;
export const MAX_SNIPPET_LINES = 25;

export const securityGraphLensSchema = z.enum([
  'attack_surface',
  'cve_reachability',
  'shared_state',
  'hubs_blast_radius',
]);
export type SecurityGraphLens = z.infer<typeof securityGraphLensSchema>;

export const targetCodeGraphQuerySchema = z.object({
  lens: securityGraphLensSchema.default('attack_surface'),
  incidentId: z.string().trim().min(1).max(120).optional(),
  package: z.string().trim().min(1).max(200).optional(),
  symbols: z.string().trim().max(500).optional(),
  includeGuarded: z.enum(['true', 'false']).default('true'),
  refresh: z.enum(['true', 'false']).default('false'),
});

export const projectedGraphNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: codeGraphNodeKindSchema,
  sourceFile: z.string(),
  line: z.number().int().nonnegative(),
  rank: z.number().int().min(0).max(4),
  badges: z.array(z.string()).max(6).default([]),
  guarded: z.boolean().optional(),
  shieldStatus: z.enum(['active', 'pending_approval', 'none']).optional(),
  inDiffBlastRadius: z.boolean().optional(),
  peerServiceId: z.string().optional(),
  metadata: z
    .object({
      httpMethod: z.string().optional(),
      routePath: z.string().optional(),
      sinkCategory: sinkCategorySchema.optional(),
      storeName: z.string().optional(),
      hasAtomicLockHint: z.boolean().optional(),
      txScoped: z.boolean().optional(),
      hasAwaitBetweenReadAndWrite: z.boolean().optional(),
      ioEffects: z.array(technicalIoEffectSchema).optional(),
      inputSchemaName: z.string().optional(),
      inputSchemaFields: z.array(routeInputFieldSchema).optional(),
      acceptedHeaders: z.array(z.string()).optional(),
      forwardedHeaders: z.array(z.string()).optional(),
      forwardedFields: z.array(z.string()).optional(),
      guardName: z.string().optional(),
      channelProtocol: channelProtocolSchema.optional(),
      channelName: z.string().optional(),
      signatureSummary: z.string().optional(),
    })
    .optional(),
});
export type ProjectedGraphNode = z.infer<typeof projectedGraphNodeSchema>;

export const projectedGraphEdgeSchema = z.object({
  id: z.string(),
  source: z.string(),
  target: z.string(),
  relation: codeGraphEdgeRelationSchema,
  confidence: codeGraphConfidenceSchema,
  location: z.string().optional(),
  highlighted: z.boolean().default(false),
});
export type ProjectedGraphEdge = z.infer<typeof projectedGraphEdgeSchema>;

export const targetCodeGraphResponseSchema = z.object({
  orgId: z.string(),
  targetId: z.string(),
  language: targetLanguageSchema,
  lens: securityGraphLensSchema,
  cached: z.boolean(),
  truncated: z.boolean(),
  stats: z.object({
    totalNodesInRepo: z.number().int().nonnegative(),
    totalEdgesInRepo: z.number().int().nonnegative(),
    shownNodes: z.number().int().nonnegative(),
    shownEdges: z.number().int().nonnegative(),
    entrypoints: z.number().int().nonnegative(),
    sinks: z.number().int().nonnegative(),
    unguardedAttackPaths: z.number().int().nonnegative(),
    raceCandidates: z.number().int().nonnegative(),
  }),
  reachabilitySummary: z
    .object({
      package: z.string(),
      pathCount: z.number().int().nonnegative(),
      conservativeFallbackUsed: z.boolean(),
    })
    .nullable(),
  nodes: z.array(projectedGraphNodeSchema).max(MAX_PROJECTED_NODES),
  edges: z.array(projectedGraphEdgeSchema).max(MAX_PROJECTED_EDGES),
  artifact: codeGraphArtifactSchema,
});
export type TargetCodeGraphResponse = z.infer<typeof targetCodeGraphResponseSchema>;

export const targetCodeSnippetQuerySchema = z.object({
  relativePath: z.string().trim().min(1).max(500),
  line: z.coerce.number().int().min(1).max(1_000_000).default(1),
  contextLines: z.coerce.number().int().min(1).max(12).default(10),
});

export const targetCodeSnippetResponseSchema = z.object({
  targetId: z.string(),
  relativePath: z.string(),
  focusLine: z.number().int().min(1),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
  lines: z
    .array(
      z.object({
        lineNumber: z.number().int().min(1),
        text: z.string(),
      }),
    )
    .max(MAX_SNIPPET_LINES),
});
export type TargetCodeSnippetResponse = z.infer<typeof targetCodeSnippetResponseSchema>;

export interface ProjectSecurityCodeGraphOptions {
  orgId: string;
  targetId: string;
  language: TargetLanguage;
  graph: SecurityCodeGraph;
  lens: SecurityGraphLens;
  cached: boolean;
  includeGuarded?: boolean;
  cveFilter?: { package: string; symbols?: readonly string[] };
  peerByChannelId?: ReadonlyMap<string, string>;
  shieldByRoutePath?: ReadonlyMap<string, 'active' | 'pending_approval'>;
  diffFilesOverride?: readonly string[];
}

function rankOfKind(kind: RawCodeGraphNode['kind']): number {
  if (kind === 'entry_http' || kind === 'entry_bridge' || kind === 'entry_ai_tool') return 0;
  if (kind === 'middleware') return 1;
  if (kind === 'sink' || kind === 'state_store') return 3;
  if (kind === 'channel') return 4;
  return 2;
}

function isEntryKind(kind: RawCodeGraphNode['kind']): boolean {
  return kind === 'entry_http' || kind === 'entry_bridge' || kind === 'entry_ai_tool';
}

function isSecurityCoreKind(kind: RawCodeGraphNode['kind']): boolean {
  return (
    isEntryKind(kind) ||
    kind === 'middleware' ||
    kind === 'sink' ||
    kind === 'state_store' ||
    kind === 'channel'
  );
}

function buildAdjacency(edges: readonly RawCodeGraphEdge[], allowedRelations: ReadonlySet<RawCodeGraphEdge['relation']>) {
  const forward = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  for (const edge of edges) {
    if (!allowedRelations.has(edge.relation)) continue;
    const f = forward.get(edge.source) ?? [];
    f.push(edge.target);
    forward.set(edge.source, f);
    const r = reverse.get(edge.target) ?? [];
    r.push(edge.source);
    reverse.set(edge.target, r);
  }
  return { forward, reverse };
}

function bfsReachable(starts: readonly string[], adj: ReadonlyMap<string, readonly string[]>): Set<string> {
  const visited = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const next of adj.get(curr) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

const FLOW_RELATIONS: ReadonlySet<RawCodeGraphEdge['relation']> = new Set([
  'calls',
  'mounts',
  'guarded_by',
  'reaches_sink',
  'publishes_to',
  'consumes_from',
  'reads_state',
  'writes_state',
]);

/**
 * Deterministically projects a target's full AST `SecurityCodeGraph` through one of 4 anti-hairball
 * Security Lenses, prioritizing security-critical nodes and capping output to <= 150 nodes / <= 300 edges
 * with zero dangling edges.
 */
export function projectSecurityCodeGraph(
  options: ProjectSecurityCodeGraphOptions,
): TargetCodeGraphResponse {
  const includeGuarded = options.includeGuarded ?? true;
  const { graph, lens } = options;

  let workingNodes: RawCodeGraphNode[] = [...graph.nodes];
  let workingEdges: RawCodeGraphEdge[] = [...graph.edges];
  const highlightedNodeIds = new Set<string>();
  const highlightedEdgeKeys = new Set<string>();
  const raceCandidateStoreIds = new Set<string>(
    graph.artifact.sharedStateContention
      .filter((c) => c.writers.some((w) => !(w.txScoped ?? w.hasAtomicLockHint)))
      .map((c) => c.storeId),
  );

  let reachabilitySummary: TargetCodeGraphResponse['reachabilitySummary'] = null;
  const effectiveDiffFiles = new Set<string>(
    options.diffFilesOverride && options.diffFilesOverride.length > 0
      ? options.diffFilesOverride
      : graph.artifact.diffBlastRadiusFiles,
  );

  // Determine guarded entries across the full graph
  const guardedEntryIds = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.relation === 'guarded_by') {
      guardedEntryIds.add(edge.source);
    }
  }

  let keptCandidateIds = new Set<string>();
  let allowedEdgeRelations: ReadonlySet<RawCodeGraphEdge['relation']> = FLOW_RELATIONS;

  if (lens === 'attack_surface') {
    const inboundChannelIds = new Set<string>();
    for (const e of workingEdges) {
      if (e.relation === 'consumes_from') {
        inboundChannelIds.add(e.source);
      }
    }
    const entryIds = workingNodes
      .filter(
        (n) =>
          (isEntryKind(n.kind) && (includeGuarded || !guardedEntryIds.has(n.id))) ||
          (n.kind === 'channel' &&
            inboundChannelIds.has(n.id) &&
            (includeGuarded || !guardedEntryIds.has(n.id))),
      )
      .map((n) => n.id);
    const sinkOrChannelIds = workingNodes
      .filter((n) => n.kind === 'sink' || n.kind === 'channel')
      .map((n) => n.id);

    const { forward, reverse } = buildAdjacency(workingEdges, FLOW_RELATIONS);
    const fromEntries = bfsReachable(entryIds, forward);
    const toTargets = bfsReachable(sinkOrChannelIds, reverse);

    for (const n of workingNodes) {
      if (isEntryKind(n.kind) && (includeGuarded || !guardedEntryIds.has(n.id))) {
        keptCandidateIds.add(n.id);
        if (!guardedEntryIds.has(n.id)) highlightedNodeIds.add(n.id);
      } else if (n.kind === 'middleware' && fromEntries.has(n.id)) {
        keptCandidateIds.add(n.id);
      } else if ((n.kind === 'sink' || n.kind === 'channel') && (fromEntries.has(n.id) || n.kind === 'sink')) {
        keptCandidateIds.add(n.id);
        if (fromEntries.has(n.id)) highlightedNodeIds.add(n.id);
      } else if (fromEntries.has(n.id) && toTargets.has(n.id)) {
        keptCandidateIds.add(n.id);
      }
    }

    for (const e of workingEdges) {
      if (e.relation === 'guarded_by' && keptCandidateIds.has(e.source)) {
        keptCandidateIds.add(e.target);
      }
      if (
        keptCandidateIds.has(e.source) &&
        keptCandidateIds.has(e.target) &&
        highlightedNodeIds.has(e.target)
      ) {
        highlightedEdgeKeys.add(`${e.source}|${e.target}|${e.relation}`);
      }
    }
  } else if (lens === 'cve_reachability') {
    const pkg = options.cveFilter?.package?.trim();
    const syms = (options.cveFilter?.symbols ?? []).map((s) => s.trim()).filter(Boolean);
    const knownIds = new Set(workingNodes.map((n) => n.id));
    const injectedNodes: RawCodeGraphNode[] = [];
    const injectedEdges: RawCodeGraphEdge[] = [];
    let conservativeFallbackUsed = false;

    const matchingCalls = graph.externalCalls.filter((call) => {
      if (!knownIds.has(call.callerId)) return false;
      if (!pkg) return true;
      if (call.packageName !== pkg) return false;
      if (syms.length === 0) return true;
      if (call.member === undefined) {
        conservativeFallbackUsed = true;
        return true;
      }
      return syms.includes(call.member);
    });

    for (const call of matchingCalls) {
      const idx = call.location.lastIndexOf(':');
      const file = idx >= 0 ? call.location.slice(0, idx) : call.location;
      const line = idx >= 0 ? Math.max(0, Number(call.location.slice(idx + 1)) || 0) : 0;
      const memberLabel = call.member ? `${call.packageName}.${call.member}` : call.packageName;
      const sinkId = `sink:SINK_VULN_DEP_CALL:${call.location}:${memberLabel}`;
      if (!injectedNodes.some((n) => n.id === sinkId)) {
        injectedNodes.push({
          id: sinkId,
          label: `SINK_VULN_DEP_CALL:${memberLabel}@${call.location}`,
          kind: 'sink',
          sourceFile: file,
          line,
          metadata: { sinkCategory: 'SINK_VULN_DEP_CALL' },
        });
      }
      injectedEdges.push({
        source: call.callerId,
        target: sinkId,
        relation: 'reaches_sink',
        confidence: call.member === undefined ? 'INFERRED' : 'EXTRACTED',
        location: call.location,
      });
      highlightedNodeIds.add(sinkId);
      highlightedNodeIds.add(call.callerId);
      highlightedEdgeKeys.add(`${call.callerId}|${sinkId}|reaches_sink`);
    }

    workingNodes = [...workingNodes, ...injectedNodes];
    workingEdges = [...workingEdges, ...injectedEdges];

    const sinkIds = injectedNodes.map((n) => n.id);
    const { reverse } = buildAdjacency(workingEdges, FLOW_RELATIONS);
    const ancestors = bfsReachable(sinkIds, reverse);
    keptCandidateIds = ancestors;

    // Also keep guards of any retained entrypoints
    for (const e of workingEdges) {
      if (e.relation === 'guarded_by' && keptCandidateIds.has(e.source)) {
        keptCandidateIds.add(e.target);
      }
    }

    for (const e of workingEdges) {
      if (
        keptCandidateIds.has(e.source) &&
        keptCandidateIds.has(e.target) &&
        FLOW_RELATIONS.has(e.relation)
      ) {
        if (e.confidence !== 'EXTRACTED') {
          conservativeFallbackUsed = true;
        }
        highlightedEdgeKeys.add(`${e.source}|${e.target}|${e.relation}`);
      }
    }

    if (pkg) {
      const reachablePaths = findDependencyReachability(graph, {
        package: pkg,
        symbols: syms,
        symbolsVerified: syms.length > 0,
      });
      reachabilitySummary = {
        package: pkg,
        pathCount: reachablePaths.length,
        conservativeFallbackUsed:
          conservativeFallbackUsed || (reachablePaths.length === 0 && matchingCalls.length > 0),
      };
    }
  } else if (lens === 'shared_state') {
    const storeIds = workingNodes.filter((n) => n.kind === 'state_store').map((n) => n.id);
    const { reverse } = buildAdjacency(workingEdges, FLOW_RELATIONS);
    keptCandidateIds = bfsReachable(storeIds, reverse);
    for (const storeId of storeIds) {
      if (raceCandidateStoreIds.has(storeId)) {
        highlightedNodeIds.add(storeId);
      }
    }
    for (const e of workingEdges) {
      if (e.relation === 'guarded_by' && keptCandidateIds.has(e.source)) {
        keptCandidateIds.add(e.target);
      }
      if (
        (e.relation === 'writes_state' || e.relation === 'reads_state') &&
        raceCandidateStoreIds.has(e.target)
      ) {
        highlightedEdgeKeys.add(`${e.source}|${e.target}|${e.relation}`);
      }
    }
  } else {
    // hubs_blast_radius
    allowedEdgeRelations = new Set<RawCodeGraphEdge['relation']>([
      ...FLOW_RELATIONS,
      'imports',
    ]);
    const godNodeIds = new Set(graph.artifact.godNodes.map((g) => g.id));
    const surprisingSet = new Set<string>();
    for (const sc of graph.artifact.surprisingConnections) {
      surprisingSet.add(sc.source);
      surprisingSet.add(sc.target);
      highlightedEdgeKeys.add(`${sc.source}|${sc.target}|${sc.relation}`);
    }
    for (const n of workingNodes) {
      if (
        godNodeIds.has(n.id) ||
        surprisingSet.has(n.id) ||
        effectiveDiffFiles.has(n.sourceFile) ||
        isSecurityCoreKind(n.kind)
      ) {
        keptCandidateIds.add(n.id);
        if (effectiveDiffFiles.has(n.sourceFile)) {
          highlightedNodeIds.add(n.id);
        }
      }
    }
  }

  // Filter candidate nodes & compute degree within candidate subgraph
  const candidateNodes = workingNodes.filter((n) => keptCandidateIds.has(n.id));
  const candidateIdSet = new Set(candidateNodes.map((n) => n.id));
  const candidateEdges = workingEdges.filter(
    (e) =>
      allowedEdgeRelations.has(e.relation) &&
      candidateIdSet.has(e.source) &&
      candidateIdSet.has(e.target),
  );

  const degreeById = new Map<string, number>();
  for (const e of candidateEdges) {
    degreeById.set(e.source, (degreeById.get(e.source) ?? 0) + 1);
    degreeById.set(e.target, (degreeById.get(e.target) ?? 0) + 1);
  }

  const godMap = new Map(graph.artifact.godNodes.map((g) => [g.id, g.edges]));

  // Rank candidates for truncation if > MAX_PROJECTED_NODES
  const truncated = candidateNodes.length > MAX_PROJECTED_NODES || candidateEdges.length > MAX_PROJECTED_EDGES;
  const sortedCandidates = [...candidateNodes].sort((a, b) => {
    const score = (n: RawCodeGraphNode) =>
      (effectiveDiffFiles.has(n.sourceFile) ? 1000 : 0) +
      (highlightedNodeIds.has(n.id) ? 500 : 0) +
      (isSecurityCoreKind(n.kind) ? 200 : 0) +
      (godMap.has(n.id) ? 100 : 0) +
      (degreeById.get(n.id) ?? 0);
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    const rankDiff = rankOfKind(a.kind) - rankOfKind(b.kind);
    if (rankDiff !== 0) return rankDiff;
    if (a.sourceFile !== b.sourceFile) return a.sourceFile.localeCompare(b.sourceFile);
    if (a.line !== b.line) return a.line - b.line;
    return a.id.localeCompare(b.id);
  });

  const keptNodes = sortedCandidates.slice(0, MAX_PROJECTED_NODES);
  const keptNodeIds = new Set(keptNodes.map((n) => n.id));

  // Ensure zero dangling edges
  const validEdges = candidateEdges
    .filter((e) => keptNodeIds.has(e.source) && keptNodeIds.has(e.target))
    .sort((a, b) => {
      const aHi = highlightedEdgeKeys.has(`${a.source}|${a.target}|${a.relation}`) ? 1 : 0;
      const bHi = highlightedEdgeKeys.has(`${b.source}|${b.target}|${b.relation}`) ? 1 : 0;
      return bHi - aHi;
    })
    .slice(0, MAX_PROJECTED_EDGES);

  const projectedNodes: ProjectedGraphNode[] = keptNodes.map((n) => {
    const badges: string[] = [];
    if (n.kind === 'middleware') badges.push('GUARD');
    if (n.metadata?.sinkCategory) badges.push(n.metadata.sinkCategory.replace('SINK_', ''));
    if (n.kind === 'state_store') {
      badges.push(raceCandidateStoreIds.has(n.id) ? 'RACE CANDIDATE' : 'ATOMIC HINT');
    }
    const godEdges = godMap.get(n.id);
    if (godEdges !== undefined) badges.push(`DEG ${godEdges}`);
    const inDiff = effectiveDiffFiles.has(n.sourceFile);
    if (inDiff) badges.push('BLAST RADIUS');

    const guarded = isEntryKind(n.kind) ? guardedEntryIds.has(n.id) : undefined;
    if (guarded === true) badges.push('GUARDED');

    let shieldStatus: ProjectedGraphNode['shieldStatus'];
    if (n.kind === 'entry_http') {
      const routePath = n.metadata?.routePath;
      const hit = routePath && options.shieldByRoutePath ? options.shieldByRoutePath.get(routePath) : undefined;
      shieldStatus = hit ?? 'none';
      if (shieldStatus === 'active') badges.push('SHIELD ACTIVE');
      else if (shieldStatus === 'pending_approval') badges.push('SHIELD PENDING');
    }

    const peerServiceId =
      n.kind === 'channel' && options.peerByChannelId ? options.peerByChannelId.get(n.id) : undefined;

    return {
      id: n.id,
      label: n.label,
      kind: n.kind,
      sourceFile: n.sourceFile,
      line: n.line,
      rank: rankOfKind(n.kind),
      badges: badges.slice(0, 6),
      ...(guarded !== undefined ? { guarded } : {}),
      ...(shieldStatus !== undefined ? { shieldStatus } : {}),
      ...(inDiff ? { inDiffBlastRadius: true } : {}),
      ...(peerServiceId ? { peerServiceId } : {}),
      ...(n.metadata ? { metadata: n.metadata } : {}),
    };
  });

  const projectedEdges: ProjectedGraphEdge[] = validEdges.map((e, idx) => ({
    id: `${e.source}->${e.target}:${e.relation}:${idx}`,
    source: e.source,
    target: e.target,
    relation: e.relation,
    confidence: e.confidence,
    ...(e.location ? { location: e.location } : {}),
    highlighted: highlightedEdgeKeys.has(`${e.source}|${e.target}|${e.relation}`),
  }));

  const unguardedAttackPaths = graph.artifact.attackPaths.filter((p) => p.guards.length === 0).length;

  return targetCodeGraphResponseSchema.parse({
    orgId: options.orgId,
    targetId: options.targetId,
    language: options.language,
    lens,
    cached: options.cached,
    truncated,
    stats: {
      totalNodesInRepo: graph.nodes.length,
      totalEdgesInRepo: graph.edges.length,
      shownNodes: projectedNodes.length,
      shownEdges: projectedEdges.length,
      entrypoints: projectedNodes.filter((n) => isEntryKind(n.kind)).length,
      sinks: projectedNodes.filter((n) => n.kind === 'sink').length,
      unguardedAttackPaths,
      raceCandidates: raceCandidateStoreIds.size,
    },
    reachabilitySummary,
    nodes: projectedNodes,
    edges: projectedEdges,
    artifact: graph.artifact,
  });
}

/**
 * Extracts a bounded, read-only, SecretRedactor-scrubbed code slice (max 25 lines)
 * strictly contained inside `workspaceRoot`. Throws `ForbiddenError` on `.env*`, `.git`,
 * keys, `bad-patches`, `..` traversal, or symlink escapes.
 */
export function extractContainedCodeSnippet(
  workspaceRoot: string,
  targetId: string,
  rawQuery: z.input<typeof targetCodeSnippetQuerySchema>,
  redactor: SecretRedactor,
): TargetCodeSnippetResponse {
  const query = targetCodeSnippetQuerySchema.parse(rawQuery);
  const resolved = resolveContainedPath(workspaceRoot, query.relativePath, {
    mustExist: true,
    allowRoot: false,
  });
  const content = readFileSync(resolved, 'utf-8');
  const rawLines = content.split(/\r?\n/);
  const totalLines = Math.max(1, rawLines.length);
  const focusLine = Math.min(query.line, totalLines);
  const startLine = Math.max(1, focusLine - query.contextLines);
  const endLine = Math.min(totalLines, focusLine + query.contextLines);

  const lines: Array<{ lineNumber: number; text: string }> = [];
  for (let ln = startLine; ln <= endLine && lines.length < MAX_SNIPPET_LINES; ln += 1) {
    const rawText = rawLines[ln - 1] ?? '';
    lines.push({
      lineNumber: ln,
      text: redactor.redact(rawText),
    });
  }

  return targetCodeSnippetResponseSchema.parse({
    targetId,
    relativePath: query.relativePath,
    focusLine,
    startLine,
    endLine: startLine + Math.max(0, lines.length - 1),
    lines,
  });
}
