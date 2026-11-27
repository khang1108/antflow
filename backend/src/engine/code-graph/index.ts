import { ValidationError } from '../../core/errors';
import { codeGraphArtifactSchema } from '../contracts/types';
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
import { mergeAndEnrichExtractions } from './securityEnricher';
import type {
  BuildCodeGraphOptions,
  CodeGraphQueryInput,
  FileExtraction,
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

  const { nodes, edges } = mergeAndEnrichExtractions(extractions);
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
): Record<string, unknown> {
  const limit = Math.max(1, Math.min(input.limit ?? 20, 50));

  if (input.query === 'dependency_reachability') {
    const reachablePaths = findDependencyReachability(graph, input.filter);
    return { total: reachablePaths.length, reachablePaths: reachablePaths.slice(0, limit) };
  }

  const filter = input.filter?.trim().toLowerCase();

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
  }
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
