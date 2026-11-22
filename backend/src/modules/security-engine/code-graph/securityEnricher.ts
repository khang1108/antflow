import path from 'node:path';
import type {
  FileExtraction,
  RawCodeGraphEdge,
  RawCodeGraphNode,
  RouterMountHint,
} from './types';

function resolveRelativeImport(
  fromFile: string,
  specifier: string,
  knownFiles: ReadonlySet<string>,
): string | null {
  const fromDir = path.posix.dirname(fromFile);
  let candidateBase: string | null = null;

  if (specifier.startsWith('.')) {
    const cleanSpec = specifier.replace(/^\.(?=\.)?/, (m) => m);
    if (cleanSpec.includes('/') || cleanSpec === '.' || cleanSpec === '..') {
      candidateBase = path.posix.normalize(path.posix.join(fromDir, cleanSpec));
    } else {
      // Python relative import like ".routes" or "..auth"
      const dotsMatch = specifier.match(/^(\.+)(.*)$/);
      if (dotsMatch) {
        const upLevels = (dotsMatch[1]?.length ?? 1) - 1;
        const modPart = (dotsMatch[2] ?? '').replace(/\./g, '/');
        let baseDir = fromDir;
        for (let i = 0; i < upLevels; i += 1) {
          baseDir = path.posix.dirname(baseDir);
        }
        candidateBase = path.posix.normalize(path.posix.join(baseDir, modPart));
      }
    }
  } else if (!specifier.includes('/') && specifier.includes('.')) {
    // Python package-style dotted import e.g. "app.routes.docs"
    candidateBase = specifier.replace(/\./g, '/');
  } else {
    return null;
  }

  if (!candidateBase) return null;

  const candidates = [
    candidateBase,
    `${candidateBase}.ts`,
    `${candidateBase}.tsx`,
    `${candidateBase}.js`,
    `${candidateBase}.mjs`,
    `${candidateBase}.py`,
    `${candidateBase}/index.ts`,
    `${candidateBase}/index.js`,
    `${candidateBase}/__init__.py`,
  ];

  for (const cand of candidates) {
    const stripped = cand.replace(/^\.\//, '');
    if (knownFiles.has(stripped)) {
      return stripped;
    }
  }

  return null;
}

export function mergeAndEnrichExtractions(extractions: readonly FileExtraction[]): {
  nodes: RawCodeGraphNode[];
  edges: RawCodeGraphEdge[];
} {
  const nodesMap = new Map<string, RawCodeGraphNode>();
  const edgeKeys = new Set<string>();
  const edges: RawCodeGraphEdge[] = [];
  const knownFiles = new Set(extractions.map((e) => e.relativePath));

  const addNode = (node: RawCodeGraphNode) => {
    if (!nodesMap.has(node.id)) {
      nodesMap.set(node.id, node);
    }
  };

  const addEdge = (edge: RawCodeGraphEdge) => {
    const key = `${edge.source}|${edge.target}|${edge.relation}`;
    if (!edgeKeys.has(key)) {
      edgeKeys.add(key);
      edges.push(edge);
    }
  };

  for (const ext of extractions) {
    for (const node of ext.nodes) addNode(node);
    for (const edge of ext.edges) addEdge(edge);
  }

  // Index functions/classes by name and (file, name), plus imported local symbol -> target file
  const nodesByBareName = new Map<string, RawCodeGraphNode[]>();
  const importTargetByFileAndSymbol = new Map<string, string>(); // `${fromFile}:${localName}` -> targetFile
  const importedFilesByFile = new Map<string, Set<string>>();

  for (const node of nodesMap.values()) {
    if (node.kind === 'function' || node.kind === 'class') {
      const bare = node.label.replace(/^\./, '').replace(/\(\)$/, '');
      const list = nodesByBareName.get(bare) ?? [];
      list.push(node);
      nodesByBareName.set(bare, list);
    }
  }

  for (const ext of extractions) {
    const fileImports = new Set<string>();
    for (const imp of ext.imports) {
      const targetFile = resolveRelativeImport(imp.fromFile, imp.specifier, knownFiles);
      if (!targetFile) continue;
      fileImports.add(targetFile);
      addEdge({
        source: `file:${ext.relativePath}`,
        target: `file:${targetFile}`,
        relation: 'imports',
        confidence: 'EXTRACTED',
      });
      for (const sym of imp.importedNames) {
        importTargetByFileAndSymbol.set(`${ext.relativePath}:${sym.localName}`, targetFile);
      }
    }
    importedFilesByFile.set(ext.relativePath, fileImports);
  }

  // Resolve cross-file and intra-file calls
  for (const ext of extractions) {
    const callerImports = importedFilesByFile.get(ext.relativePath) ?? new Set<string>();
    for (const call of ext.unresolvedCalls) {
      const candidates = nodesByBareName.get(call.calleeName);
      if (!candidates || candidates.length === 0) continue;

      // Prefer exact local symbol import, then qualifier/imported file, then same file, then unique global
      const directFile = importTargetByFileAndSymbol.get(`${ext.relativePath}:${call.calleeName}`);
      const qualifierFile = call.qualifier
        ? importTargetByFileAndSymbol.get(`${ext.relativePath}:${call.qualifier}`)
        : undefined;

      const preferred =
        candidates.find((c) => c.sourceFile === directFile || c.sourceFile === qualifierFile) ??
        candidates.find((c) => c.sourceFile === ext.relativePath) ??
        candidates.find((c) => callerImports.has(c.sourceFile));

      const targetNode = preferred ?? (candidates.length === 1 ? candidates[0] : undefined);
      if (targetNode && targetNode.id !== call.callerId) {
        addEdge({
          source: call.callerId,
          target: targetNode.id,
          relation: 'calls',
          confidence: preferred ? 'EXTRACTED' : 'INFERRED',
          location: call.location,
        });
      }
    }
  }

  // Resolve router mounts and propagate GUARDED_BY middleware chains from parent routers to leaf routes
  const allMounts: RouterMountHint[] = extractions.flatMap((e) => e.mounts);
  const entryNodes = Array.from(nodesMap.values()).filter((n) => n.kind.startsWith('entry_'));

  const ensureMiddleware = (guardName: string, sourceFile: string, line: number): string => {
    const mwId = `mw:${guardName}`;
    addNode({
      id: mwId,
      label: guardName,
      kind: 'middleware',
      sourceFile,
      line,
      metadata: { guardName },
    });
    return mwId;
  };

  // 1) Direct file-level global middleware `.use(mw)` on the same router var before the route
  for (const entry of entryNodes) {
    const routerVar = entry.metadata?.routerVar;
    if (!routerVar) continue;
    for (const mount of allMounts) {
      if (
        mount.mountFile === entry.sourceFile &&
        mount.childTargetHint === '*' &&
        mount.parentRouterName === routerVar &&
        mount.mountLine <= entry.line
      ) {
        for (const mw of mount.middlewares) {
          const mwId = ensureMiddleware(mw, mount.mountFile, mount.mountLine);
          addEdge({
            source: entry.id,
            target: mwId,
            relation: 'guarded_by',
            confidence: 'INFERRED',
            location: `${mount.mountFile}:${mount.mountLine}`,
          });
        }
      }
    }
  }

  // 2) Cross-file mounted routers: `app.use('/admin', requireRole(...), adminRouter)`
  for (const mount of allMounts) {
    if (mount.childTargetHint === '*') continue;
    const targetFile =
      importTargetByFileAndSymbol.get(`${mount.mountFile}:${mount.childTargetHint}`) ??
      importTargetByFileAndSymbol.get(
        `${mount.mountFile}:${mount.childTargetHint.split('.')[0] ?? mount.childTargetHint}`,
      );
    if (!targetFile) continue;

    // Collect preceding wildcard middlewares on the parent router in the same mount scope
    const inheritedFromParent = allMounts
      .filter(
        (m) =>
          m.mountFile === mount.mountFile &&
          m.mountFunctionId === mount.mountFunctionId &&
          m.parentRouterName === mount.parentRouterName &&
          m.childTargetHint === '*' &&
          m.mountLine <= mount.mountLine,
      )
      .flatMap((m) => m.middlewares);

    const combinedGuards = Array.from(new Set([...inheritedFromParent, ...mount.middlewares]));
    const childEntries = entryNodes.filter((e) => e.sourceFile === targetFile);

    for (const entry of childEntries) {
      addEdge({
        source: mount.mountFunctionId,
        target: entry.id,
        relation: 'mounts',
        confidence: 'EXTRACTED',
        location: `${mount.mountFile}:${mount.mountLine}`,
      });

      if (mount.prefix && entry.metadata?.routePath && !entry.metadata.routePath.startsWith(mount.prefix)) {
        const joinedRoute = path.posix.join('/', mount.prefix, entry.metadata.routePath);
        entry.metadata.routePath = joinedRoute;
        if (entry.metadata.httpMethod) {
          entry.label = `${entry.metadata.httpMethod} ${joinedRoute}`;
        }
      }

      for (const mw of combinedGuards) {
        const mwId = ensureMiddleware(mw, mount.mountFile, mount.mountLine);
        addEdge({
          source: entry.id,
          target: mwId,
          relation: 'guarded_by',
          confidence: 'EXTRACTED',
          location: `${mount.mountFile}:${mount.mountLine}`,
        });
      }
    }
  }

  // Strip degree-0 isolated helper nodes (following Graphify build.py hygiene while preserving files/entries/sinks)
  const degreeMap = new Map<string, number>();
  for (const edge of edges) {
    degreeMap.set(edge.source, (degreeMap.get(edge.source) ?? 0) + 1);
    degreeMap.set(edge.target, (degreeMap.get(edge.target) ?? 0) + 1);
  }

  const prunedNodes = Array.from(nodesMap.values()).filter((node) => {
    if (
      node.kind === 'file' ||
      node.kind.startsWith('entry_') ||
      node.kind === 'sink' ||
      node.kind === 'state_store' ||
      node.kind === 'middleware'
    ) {
      return true;
    }
    return (degreeMap.get(node.id) ?? 0) > 0;
  });

  const activeNodeIds = new Set(prunedNodes.map((n) => n.id));
  const prunedEdges = edges.filter((e) => activeNodeIds.has(e.source) && activeNodeIds.has(e.target));

  return {
    nodes: prunedNodes,
    edges: prunedEdges,
  };
}
