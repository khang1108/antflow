import { findDependencyReachability } from '../../../engine/code-graph/analyze/dependencyReachability';
import type { SecurityCodeGraph } from '../../../engine/code-graph/types';
import type { AdvisorySeverity, ReachablePath } from '../../../contracts/incident';
import { SINK_STATE_WRITE, type TargetManifest } from '../../../contracts/types';
import type { ExposureAssessment } from './exposure';
import {
  normalizePypiName,
  readLockfileGraph,
  traceDirectImporters,
  type DependencyScope,
  type LockfileEcosystem,
  type LockfileGraph,
} from './lockfile';
import type { OsvAdvisoryCore } from './osv';

export type ContextualReachabilityTier =
  | 'entrypoint_reachable'
  | 'internal_code_called'
  | 'ungraphable_prod_dep'
  | 'uncalled_prod_dep'
  | 'dev_only_dep';

export type SystemImpactLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';

export interface ContextualImpactAssessment {
  targetId: string;
  advisoryId: string;
  packageName: string;
  resolvedVersion: string;
  lockfilePath: string;
  dependencyScope: DependencyScope;
  reachabilityTier: ContextualReachabilityTier;
  systemImpactLevel: SystemImpactLevel;
  systemImpactScore: number;
  shouldOpenIncident: boolean;
  directImporters: string[];
  matchedEntrypoints: string[];
  hasAuthGuard: boolean;
  structuralSignals: string[];
  rationale: string;
}

export interface ContextualTargetContext {
  targetId: string;
  targetRoot: string;
  manifest: TargetManifest;
  graph?: SecurityCodeGraph | null;
  crossServiceTrustGapCount?: number;
  crossServiceAttackPathCount?: number;
  recentGatewayRequests?: number;
}

export interface StructuralTargetSensitivityInput {
  graph?: SecurityCodeGraph | null;
  candidateFiles?: readonly string[];
  entrypoints?: ReadonlyArray<string | { methodOrAction: string; location?: string }>;
  crossServiceTrustGapCount?: number;
  crossServiceAttackPathCount?: number;
  recentGatewayRequests?: number;
  baseSeverity?: AdvisorySeverity;
}

export interface StructuralTargetSensitivityResult {
  systemImpactLevel: SystemImpactLevel;
  systemImpactScore: number;
  hasUnauthenticatedEntrypoint: boolean;
  structuralSignals: string[];
  rationale: string;
}

type AffectedExposureInput =
  | Extract<ExposureAssessment, { affected: true }>
  | { package: string; resolvedVersion: string; lockfilePath: string };

const SEVERITY_TIE_BREAKER: Record<AdvisorySeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

function levelFromScore(score: number): SystemImpactLevel {
  if (score >= 80) return 'CRITICAL';
  if (score >= 65) return 'HIGH';
  if (score >= 45) return 'MEDIUM';
  if (score >= 20) return 'LOW';
  return 'NONE';
}

function cvssTieBreaker(core: Pick<OsvAdvisoryCore, 'cvss' | 'severity'>): number {
  if (typeof core.cvss === 'number' && Number.isFinite(core.cvss)) {
    if (core.cvss >= 9) return 4;
    if (core.cvss >= 7) return 3;
    if (core.cvss >= 4) return 2;
    if (core.cvss > 0) return 1;
    return 0;
  }
  return SEVERITY_TIE_BREAKER[core.severity] ?? 1;
}

function canonicalPackageName(ecosystem: LockfileEcosystem, pkg: string): string {
  if (ecosystem === 'pypi') return normalizePypiName(pkg);
  if (ecosystem === 'packagist') return pkg.trim().toLowerCase();
  return pkg.trim();
}

function matchingExternalPackageNames(
  graph: SecurityCodeGraph,
  ecosystem: LockfileEcosystem,
  pkg: string,
): string[] {
  const names = new Set<string>([pkg]);
  if (ecosystem === 'pypi') {
    const targetNorm = normalizePypiName(pkg);
    for (const call of graph.externalCalls) {
      if (normalizePypiName(call.packageName) === targetNorm) {
        names.add(call.packageName);
      }
    }
  }
  return [...names];
}

function findReachabilityForPackage(
  graph: SecurityCodeGraph,
  ecosystem: LockfileEcosystem,
  pkg: string,
): ReachablePath[] {
  const seen = new Set<string>();
  const out: ReachablePath[] = [];
  for (const name of matchingExternalPackageNames(graph, ecosystem, pkg)) {
    for (const p of findDependencyReachability(graph, {
      package: name,
      symbols: [],
      symbolsVerified: false,
    })) {
      const key = `${p.entrypoint}|${p.callSite}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(p);
      }
    }
  }
  return out;
}

function splitCallSiteFile(location: string): string {
  const colon = location.lastIndexOf(':');
  return colon > 0 ? location.slice(0, colon) : location;
}

function collectForwardReachableIds(
  graph: SecurityCodeGraph,
  seedIds: ReadonlySet<string>,
): Set<string> {
  const adj = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (
      edge.relation === 'calls' ||
      edge.relation === 'reaches_sink' ||
      edge.relation === 'writes_state' ||
      edge.relation === 'reads_state'
    ) {
      const list = adj.get(edge.source) ?? [];
      list.push(edge.target);
      adj.set(edge.source, list);
    }
  }
  const visited = new Set<string>(seedIds);
  const queue = [...seedIds];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of adj.get(cur) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

interface SubgraphSignals {
  hasStateMutationOrContention: boolean;
  hasSensitiveSinkOrIo: boolean;
}

function inspectSubgraphSignals(
  graph: SecurityCodeGraph,
  relevantFiles: ReadonlySet<string>,
  relevantEntryLabels: ReadonlySet<string>,
  relevantEntryIds: ReadonlySet<string>,
): SubgraphSignals {
  const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
  const forwardFromEntries =
    relevantEntryIds.size > 0
      ? collectForwardReachableIds(graph, relevantEntryIds)
      : new Set<string>();

  const hasScopedEntries = relevantEntryIds.size > 0;
  const scopedNodeIds = new Set<string>(forwardFromEntries);
  for (const node of graph.nodes) {
    if (relevantEntryIds.has(node.id) || relevantEntryLabels.has(node.label)) {
      scopedNodeIds.add(node.id);
      continue;
    }
    if (!hasScopedEntries && relevantFiles.has(node.sourceFile)) {
      scopedNodeIds.add(node.id);
    }
  }

  let hasStateMutationOrContention = false;
  let hasSensitiveSinkOrIo = false;

  for (const nodeId of scopedNodeIds) {
    const node = nodeById.get(nodeId);
    if (!node) continue;
    if (
      node.kind === 'state_store' ||
      node.metadata?.txScoped === false ||
      node.metadata?.hasAwaitBetweenReadAndWrite === true ||
      node.metadata?.ioEffects?.includes('DB_WRITE') ||
      node.metadata?.sinkCategory === SINK_STATE_WRITE
    ) {
      hasStateMutationOrContention = true;
    }
    if (node.kind === 'sink' || (node.metadata?.ioEffects?.length ?? 0) > 0) {
      hasSensitiveSinkOrIo = true;
    }
  }

  for (const edge of graph.edges) {
    const sourceNode = nodeById.get(edge.source);
    const sourceInScope =
      scopedNodeIds.has(edge.source) ||
      (!hasScopedEntries && Boolean(sourceNode && relevantFiles.has(sourceNode.sourceFile)));
    if (!sourceInScope) continue;

    if (edge.relation === 'writes_state' || edge.txScoped === false) {
      hasStateMutationOrContention = true;
    }
    if (edge.relation === 'reaches_sink') {
      hasSensitiveSinkOrIo = true;
    }
  }

  for (const pathItem of graph.artifact.attackPaths) {
    const matchesEntry = relevantEntryLabels.has(pathItem.entrypoint);
    const matchesFile =
      relevantEntryLabels.size === 0 && pathItem.filesInPath.some((f) => relevantFiles.has(f));
    if (!matchesEntry && !matchesFile) continue;

    if (
      pathItem.txScoped === false ||
      pathItem.sharedStateWith.length > 0 ||
      pathItem.ioEffects?.includes('DB_WRITE') ||
      pathItem.sinkCategory === SINK_STATE_WRITE
    ) {
      hasStateMutationOrContention = true;
    }
    if ((pathItem.ioEffects?.length ?? 0) > 0 || Boolean(pathItem.sink)) {
      hasSensitiveSinkOrIo = true;
    }
  }

  for (const contention of graph.artifact.sharedStateContention) {
    const touchesScope = contention.writers.some((w) =>
      relevantEntryLabels.size > 0
        ? relevantEntryLabels.has(w.entrypoint)
        : relevantFiles.has(w.file),
    );
    if (touchesScope) {
      hasStateMutationOrContention = true;
      break;
    }
  }

  return { hasStateMutationOrContention, hasSensitiveSinkOrIo };
}

/**
 * Contextual risk scoring for a matched dependency advisory: evaluates prod vs dev_only scope,
 * transitive importer reachability, unauthenticated entrypoint exposure, CPG L2 state/sink
 * signals, APIGraph L1 cross-service blast radius, and runtime Gateway traffic.
 */
export function assessContextualAdvisoryImpact(
  core: OsvAdvisoryCore,
  exposure: AffectedExposureInput,
  targetCtx: ContextualTargetContext,
): ContextualImpactAssessment {
  let lockfileGraph: LockfileGraph | null = null;
  try {
    lockfileGraph = readLockfileGraph(targetCtx.targetRoot, exposure.lockfilePath);
  } catch {
    lockfileGraph = null;
  }

  const ecosystem: LockfileEcosystem = lockfileGraph?.ecosystem ?? core.ecosystem;
  const scopeKey = canonicalPackageName(ecosystem, exposure.package);
  const dependencyScope: DependencyScope = lockfileGraph?.scopeByPackage.get(scopeKey) ?? 'prod';
  const directImporters = lockfileGraph ? traceDirectImporters(lockfileGraph, exposure.package) : [];
  const tieBreaker = cvssTieBreaker(core);

  if (dependencyScope === 'dev_only') {
    const score = clampScore(5 + tieBreaker);
    return {
      targetId: targetCtx.targetId,
      advisoryId: core.advisoryId,
      packageName: exposure.package,
      resolvedVersion: exposure.resolvedVersion,
      lockfilePath: exposure.lockfilePath,
      dependencyScope: 'dev_only',
      reachabilityTier: 'dev_only_dep',
      systemImpactLevel: 'NONE',
      systemImpactScore: score,
      shouldOpenIncident: false,
      directImporters,
      matchedEntrypoints: [],
      hasAuthGuard: false,
      structuralSignals: ['dev_only_dependency'],
      rationale: `${exposure.package}@${exposure.resolvedVersion} is strictly scoped to dev/build dependencies in ${exposure.lockfilePath}; no production runtime exposure.`,
    };
  }

  const graph = targetCtx.graph ?? null;
  const ungraphable =
    core.ecosystem === 'maven' ||
    core.ecosystem === 'packagist' ||
    targetCtx.manifest.runtime.language === 'other' ||
    !graph ||
    graph.artifact.stats.files === 0;

  if (ungraphable) {
    const score = clampScore(45 + tieBreaker);
    return {
      targetId: targetCtx.targetId,
      advisoryId: core.advisoryId,
      packageName: exposure.package,
      resolvedVersion: exposure.resolvedVersion,
      lockfilePath: exposure.lockfilePath,
      dependencyScope: 'prod',
      reachabilityTier: 'ungraphable_prod_dep',
      systemImpactLevel: 'MEDIUM',
      systemImpactScore: score,
      shouldOpenIncident: true,
      directImporters,
      matchedEntrypoints: [],
      hasAuthGuard: false,
      structuralSignals: ['ungraphable_runtime'],
      rationale: `${exposure.package}@${exposure.resolvedVersion} is a production dependency, but ${core.ecosystem} / runtime '${targetCtx.manifest.runtime.language}' lacks static call-graph coverage; triaging conservatively at MEDIUM impact.`,
    };
  }

  const directPaths = findReachabilityForPackage(graph, ecosystem, exposure.package);
  let matchedPaths: ReachablePath[] = directPaths;
  let reachedViaTransitive = false;

  if (matchedPaths.length === 0 && directImporters.length > 0) {
    const seen = new Set<string>();
    const aggregated: ReachablePath[] = [];
    for (const importer of directImporters) {
      for (const p of findReachabilityForPackage(graph, ecosystem, importer)) {
        const key = `${p.entrypoint}|${p.callSite}`;
        if (!seen.has(key)) {
          seen.add(key);
          aggregated.push(p);
        }
      }
    }
    if (aggregated.length > 0) {
      matchedPaths = aggregated;
      reachedViaTransitive = true;
    }
  }

  if (matchedPaths.length > 0) {
    const matchedEntrypoints = [...new Set(matchedPaths.map((p) => p.entrypoint))];
    const hasAuthGuard = matchedPaths.every((p) => p.guards.length > 0);
    const unauthenticated = !hasAuthGuard;
    const relevantFiles = new Set(matchedPaths.flatMap((p) => p.filesInPath));
    const entryLabelSet = new Set(matchedEntrypoints);
    const matchedEntryIds = new Set(
      graph.nodes
        .filter((n) => n.kind.startsWith('entry_') && entryLabelSet.has(n.label))
        .map((n) => n.id),
    );

    const { hasStateMutationOrContention, hasSensitiveSinkOrIo } = inspectSubgraphSignals(
      graph,
      relevantFiles,
      entryLabelSet,
      matchedEntryIds,
    );
    const hasCrossService =
      (targetCtx.crossServiceTrustGapCount ?? 0) > 0 ||
      (targetCtx.crossServiceAttackPathCount ?? 0) > 0;
    const hasActiveTraffic = (targetCtx.recentGatewayRequests ?? 0) > 0;

    const structuralSignals: string[] = [];
    if (reachedViaTransitive) structuralSignals.push('transitive_importer_reachability');
    structuralSignals.push(unauthenticated ? 'unauthenticated_entrypoint' : 'guarded_entrypoint');
    if (hasStateMutationOrContention) structuralSignals.push('state_mutation_or_contention');
    if (hasSensitiveSinkOrIo) structuralSignals.push('sensitive_sink_io');
    if (hasCrossService) structuralSignals.push('cross_service_blast_radius');
    if (hasActiveTraffic) structuralSignals.push('active_gateway_traffic');

    const rawScore =
      55 +
      (unauthenticated ? 18 : 5) +
      (hasStateMutationOrContention ? 12 : 0) +
      (hasSensitiveSinkOrIo ? 8 : 0) +
      (hasCrossService ? 5 : 0) +
      (hasActiveTraffic ? 4 : 0) +
      tieBreaker;
    const score = clampScore(rawScore);
    const level = levelFromScore(score);

    const importerNote = reachedViaTransitive
      ? ` via direct importer(s) [${directImporters.join(', ')}]`
      : '';
    const guardNote = unauthenticated
      ? 'with at least one unauthenticated entrypoint'
      : 'behind authentication guard middleware';

    return {
      targetId: targetCtx.targetId,
      advisoryId: core.advisoryId,
      packageName: exposure.package,
      resolvedVersion: exposure.resolvedVersion,
      lockfilePath: exposure.lockfilePath,
      dependencyScope: 'prod',
      reachabilityTier: 'entrypoint_reachable',
      systemImpactLevel: level,
      systemImpactScore: score,
      shouldOpenIncident: true,
      directImporters,
      matchedEntrypoints,
      hasAuthGuard,
      structuralSignals,
      rationale: `${exposure.package}@${exposure.resolvedVersion} is reachable${importerNote} from [${matchedEntrypoints.join(', ')}] ${guardNote} (${structuralSignals.join(', ')}; score=${score}).`,
    };
  }

  const candidatePackages = new Set<string>(
    [exposure.package, ...directImporters].map((name) => canonicalPackageName(ecosystem, name)),
  );
  const matchingCalls = graph.externalCalls.filter((call) =>
    candidatePackages.has(canonicalPackageName(ecosystem, call.packageName)),
  );

  if (matchingCalls.length > 0) {
    const nodeById = new Map(graph.nodes.map((n) => [n.id, n]));
    const callerFiles = new Set<string>();
    for (const call of matchingCalls) {
      const fileFromLoc = splitCallSiteFile(call.location);
      if (fileFromLoc) callerFiles.add(fileFromLoc);
      const callerNode = nodeById.get(call.callerId);
      if (callerNode?.sourceFile) callerFiles.add(callerNode.sourceFile);
    }

    const { hasStateMutationOrContention, hasSensitiveSinkOrIo } = inspectSubgraphSignals(
      graph,
      callerFiles,
      new Set(),
      new Set(),
    );
    const hasCallerRisk = hasStateMutationOrContention || hasSensitiveSinkOrIo;

    const structuralSignals = ['internal_code_called'];
    if (hasCallerRisk) structuralSignals.push('internal_caller_state_or_sink');

    const score = clampScore(45 + (hasCallerRisk ? 8 : 0) + tieBreaker);
    return {
      targetId: targetCtx.targetId,
      advisoryId: core.advisoryId,
      packageName: exposure.package,
      resolvedVersion: exposure.resolvedVersion,
      lockfilePath: exposure.lockfilePath,
      dependencyScope: 'prod',
      reachabilityTier: 'internal_code_called',
      systemImpactLevel: levelFromScore(score),
      systemImpactScore: score,
      shouldOpenIncident: true,
      directImporters,
      matchedEntrypoints: [],
      hasAuthGuard: false,
      structuralSignals,
      rationale: `${exposure.package}@${exposure.resolvedVersion} is invoked by internal code in [${[...callerFiles].join(', ')}] without a statically traced public entrypoint (${structuralSignals.join(', ')}; score=${score}).`,
    };
  }

  const uncalledScore = clampScore(12 + tieBreaker);
  return {
    targetId: targetCtx.targetId,
    advisoryId: core.advisoryId,
    packageName: exposure.package,
    resolvedVersion: exposure.resolvedVersion,
    lockfilePath: exposure.lockfilePath,
    dependencyScope: 'prod',
    reachabilityTier: 'uncalled_prod_dep',
    systemImpactLevel: 'LOW',
    systemImpactScore: uncalledScore,
    shouldOpenIncident: false,
    directImporters,
    matchedEntrypoints: [],
    hasAuthGuard: false,
    structuralSignals: ['uncalled_dependency'],
    rationale: `${exposure.package}@${exposure.resolvedVersion} is present in ${exposure.lockfilePath} as a production dependency, but no static call path or external package invocation was found.`,
  };
}

/**
 * Evaluates structural target sensitivity for Radar 2 pattern hunting / bulletin elevation
 * purely from CPG L2, APIGraph L1, and Gateway telemetry (zero fixture-name heuristics).
 */
export function scoreStructuralTargetSensitivity(
  input: StructuralTargetSensitivityInput,
): StructuralTargetSensitivityResult {
  const graph = input.graph ?? null;
  const candidateFiles = new Set(input.candidateFiles ?? []);
  const entryLabels = new Set<string>();
  const entryLocations = new Set<string>();
  for (const ep of input.entrypoints ?? []) {
    if (typeof ep === 'string') {
      entryLabels.add(ep);
    } else {
      entryLabels.add(ep.methodOrAction);
      if (ep.location) entryLocations.add(ep.location);
    }
  }

  const hasCrossService =
    (input.crossServiceTrustGapCount ?? 0) > 0 || (input.crossServiceAttackPathCount ?? 0) > 0;
  const hasTraffic = (input.recentGatewayRequests ?? 0) > 0;
  const tieBreaker = input.baseSeverity ? (SEVERITY_TIE_BREAKER[input.baseSeverity] ?? 0) : 0;

  if (!graph || graph.artifact.stats.files === 0) {
    const signals: string[] = [];
    if (candidateFiles.size > 0) signals.push('candidate_files_matched');
    if (hasCrossService) signals.push('cross_service_blast_radius');
    if (hasTraffic) signals.push('active_gateway_traffic');
    const score = clampScore(
      (candidateFiles.size > 0 ? 45 : 35) +
        (hasCrossService ? 5 : 0) +
        (hasTraffic ? 4 : 0) +
        tieBreaker,
    );
    return {
      systemImpactLevel: levelFromScore(score),
      systemImpactScore: score,
      hasUnauthenticatedEntrypoint: false,
      structuralSignals: signals,
      rationale: `Graph telemetry unavailable; baseline sensitivity scored at ${score} (${signals.join(', ') || 'baseline'}).`,
    };
  }

  const guardedEntryIds = new Set(
    graph.edges.filter((e) => e.relation === 'guarded_by').map((e) => e.source),
  );
  const entryNodes = graph.nodes.filter((n) => n.kind.startsWith('entry_'));

  const matchedEntryNodes = new Map<string, (typeof entryNodes)[number]>();
  for (const entry of entryNodes) {
    const loc = `${entry.sourceFile}:${entry.line}`;
    if (entryLabels.has(entry.label) || entryLocations.has(loc) || candidateFiles.has(entry.sourceFile)) {
      matchedEntryNodes.set(entry.id, entry);
      continue;
    }
    if (candidateFiles.size > 0) {
      const forwardIds = collectForwardReachableIds(graph, new Set([entry.id]));
      const reachesCandidate = graph.nodes.some(
        (n) => forwardIds.has(n.id) && candidateFiles.has(n.sourceFile),
      );
      if (reachesCandidate) matchedEntryNodes.set(entry.id, entry);
    }
  }

  const matchedEntryList = [...matchedEntryNodes.values()];
  const matchedEntryIds = new Set(matchedEntryList.map((n) => n.id));
  const matchedEntryLabels = new Set(matchedEntryList.map((n) => n.label));

  // If caller supplied explicit entrypoints not in `graph.nodes`, check `attackPaths` as well.
  const attackPathsByEntry = new Map<string, typeof graph.artifact.attackPaths>();
  for (const ap of graph.artifact.attackPaths) {
    const list = attackPathsByEntry.get(ap.entrypoint) ?? [];
    list.push(ap);
    attackPathsByEntry.set(ap.entrypoint, list);
  }

  let hasUnauthenticatedEntrypoint = false;
  for (const entry of matchedEntryList) {
    if (!guardedEntryIds.has(entry.id)) {
      const paths = attackPathsByEntry.get(entry.label) ?? [];
      if (paths.length === 0 || paths.some((p) => p.guards.length === 0)) {
        hasUnauthenticatedEntrypoint = true;
        break;
      }
    }
  }
  if (!hasUnauthenticatedEntrypoint && matchedEntryList.length === 0 && entryLabels.size > 0) {
    for (const label of entryLabels) {
      const paths = attackPathsByEntry.get(label) ?? [];
      if (paths.some((p) => p.guards.length === 0)) {
        hasUnauthenticatedEntrypoint = true;
        break;
      }
    }
  }

  const effectiveEntryLabels =
    matchedEntryLabels.size > 0 ? matchedEntryLabels : entryLabels;
  const { hasStateMutationOrContention, hasSensitiveSinkOrIo } = inspectSubgraphSignals(
    graph,
    candidateFiles,
    effectiveEntryLabels,
    matchedEntryIds,
  );

  const hasEntrypointSurface = matchedEntryList.length > 0 || entryLabels.size > 0;
  const structuralSignals: string[] = [];
  if (hasEntrypointSurface) {
    structuralSignals.push(
      hasUnauthenticatedEntrypoint ? 'unauthenticated_entrypoint' : 'guarded_entrypoint',
    );
  }
  if (hasStateMutationOrContention) structuralSignals.push('state_mutation_or_contention');
  if (hasSensitiveSinkOrIo) structuralSignals.push('sensitive_sink_io');
  if (hasCrossService) structuralSignals.push('cross_service_blast_radius');
  if (hasTraffic) structuralSignals.push('active_gateway_traffic');

  const base = hasEntrypointSurface ? 55 : candidateFiles.size > 0 ? 45 : 35;
  const authScore = hasEntrypointSurface ? (hasUnauthenticatedEntrypoint ? 18 : 5) : 0;
  const stateSinkScore = hasEntrypointSurface
    ? (hasStateMutationOrContention ? 12 : 0) + (hasSensitiveSinkOrIo ? 8 : 0)
    : hasStateMutationOrContention || hasSensitiveSinkOrIo
      ? 8
      : 0;

  const score = clampScore(
    base +
      authScore +
      stateSinkScore +
      (hasCrossService ? 5 : 0) +
      (hasTraffic ? 4 : 0) +
      tieBreaker,
  );
  const level = levelFromScore(score);

  return {
    systemImpactLevel: level,
    systemImpactScore: score,
    hasUnauthenticatedEntrypoint,
    structuralSignals,
    rationale: `Structural sensitivity ${level} (score=${score}) across ${candidateFiles.size} file(s) and ${matchedEntryList.length || entryLabels.size} entrypoint(s): ${structuralSignals.join(', ') || 'baseline'}.`,
  };
}
