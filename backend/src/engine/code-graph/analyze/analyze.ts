import type {
  CodeGraphArtifact,
  CodeGraphConfidence,
  SinkCategory,
  TechnicalIoEffect,
} from '../../../contracts/types';
import type { RawCodeGraphEdge, RawCodeGraphNode } from '../types';

const MAX_ATTACK_PATH_DEPTH = 6;
const MAX_CONTENTION_DEPTH = 6;

const SINK_PRIORITY: Record<SinkCategory, number> = {
  SINK_VULN_DEP_CALL: 0,
  SINK_LEDGER_WRITE: 1,
  SINK_FS_ARCHIVE: 2,
  SINK_HTTP_OUTBOUND: 3,
  SINK_REDIRECT: 4,
  SINK_LLM_PROMPT: 5,
  SINK_DB_QUERY: 6,
  SINK_AUTH_VERIFY: 7,
};

const CONFIDENCE_RANK: Record<CodeGraphConfidence, number> = {
  AMBIGUOUS: 0,
  INFERRED: 1,
  EXTRACTED: 2,
};

const FLOW_RELATIONS = new Set(['calls', 'reads_state', 'writes_state', 'reaches_sink']);

function isFileOrMethodStub(node: RawCodeGraphNode, degree: number): boolean {
  if (node.kind === 'file') return true;
  if (node.label.endsWith('()') && degree <= 1) return true;
  return false;
}

function nodeHasTxScope(node: RawCodeGraphNode | undefined): boolean {
  if (!node?.metadata) return false;
  if (node.metadata.txScoped !== undefined) return node.metadata.txScoped;
  return Boolean(node.metadata.hasAtomicLockHint);
}

export function computeGodNodes(
  nodes: readonly RawCodeGraphNode[],
  edges: readonly RawCodeGraphEdge[],
  topN = 10,
): CodeGraphArtifact['godNodes'] {
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
    degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
  }

  return nodes
    .map((node) => ({ node, deg: degree.get(node.id) ?? 0 }))
    .filter(({ node, deg }) => deg > 0 && !isFileOrMethodStub(node, deg))
    .sort((a, b) => b.deg - a.deg || a.node.id.localeCompare(b.node.id))
    .slice(0, topN)
    .map(({ node, deg }) => ({
      id: node.id,
      label: node.label,
      edges: deg,
      kind: node.kind,
      sourceFile: node.sourceFile,
    }));
}

export function computeSharedStateContention(
  nodes: readonly RawCodeGraphNode[],
  edges: readonly RawCodeGraphEdge[],
): CodeGraphArtifact['sharedStateContention'] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const callAdj = new Map<string, string[]>();
  const callsByLocation = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.relation === 'calls') {
      const list = callAdj.get(edge.source) ?? [];
      list.push(edge.target);
      callAdj.set(edge.source, list);
      if (edge.location) {
        const locKey = `${edge.source}@${edge.location}`;
        const locList = callsByLocation.get(locKey) ?? [];
        locList.push(edge.target);
        callsByLocation.set(locKey, locList);
      }
    }
  }

  const directWrites = new Map<
    string,
    Array<{ callerId: string; hasLock: boolean; hasAwaitRace: boolean }>
  >();

  for (const edge of edges) {
    if (edge.relation === 'writes_state') {
      const caller = nodeMap.get(edge.source);
      const calleesAtSite = edge.location
        ? (callsByLocation.get(`${edge.source}@${edge.location}`) ?? [])
        : [];
      const calleeSynchronized =
        calleesAtSite.length > 0 &&
        calleesAtSite.every((calleeId) => nodeHasTxScope(nodeMap.get(calleeId)));
      const list = directWrites.get(edge.target) ?? [];
      list.push({
        callerId: edge.source,
        hasLock: (edge.txScoped ?? nodeHasTxScope(caller)) || calleeSynchronized,
        hasAwaitRace:
          edge.txScoped === true ? false : Boolean(caller?.metadata?.hasAwaitBetweenReadAndWrite),
      });
      directWrites.set(edge.target, list);
    }
  }

  const entryNodes = nodes.filter((n) => n.kind.startsWith('entry_'));
  const results: CodeGraphArtifact['sharedStateContention'] = [];

  for (const storeNode of nodes.filter((n) => n.kind === 'state_store')) {
    const writers: CodeGraphArtifact['sharedStateContention'][number]['writers'] = [];
    const seenEntrypoints = new Set<string>();
    const storeWriters = directWrites.get(storeNode.id) ?? [];
    if (storeWriters.length === 0) continue;
    const writerMap = new Map(
      storeWriters.map((w) => [w.callerId, { hasLock: w.hasLock, hasAwaitRace: w.hasAwaitRace }]),
    );

    for (const entry of entryNodes) {
      const queue: Array<{ id: string; depth: number; pathHasLock: boolean }> = [
        { id: entry.id, depth: 0, pathHasLock: nodeHasTxScope(entry) },
      ];
      const visited = new Set<string>([entry.id]);
      let matchedWriter: {
        file: string;
        line: number;
        hasAtomicLockHint: boolean;
        txScoped: boolean;
        hasAwaitBetweenReadAndWrite?: boolean;
      } | null = null;

      while (queue.length > 0 && !matchedWriter) {
        const current = queue.shift()!;
        const directInfo = writerMap.get(current.id);
        if (directInfo !== undefined) {
          const writerNode = nodeMap.get(current.id);
          const txScoped = current.pathHasLock || directInfo.hasLock;
          const awaitRace =
            !txScoped &&
            (directInfo.hasAwaitRace || Boolean(entry.metadata?.hasAwaitBetweenReadAndWrite));
          matchedWriter = {
            file: writerNode?.sourceFile ?? entry.sourceFile,
            line: writerNode?.line ?? entry.line,
            hasAtomicLockHint: txScoped,
            txScoped,
            ...(awaitRace ? { hasAwaitBetweenReadAndWrite: true } : {}),
          };
          break;
        }
        if (current.depth >= MAX_CONTENTION_DEPTH) continue;
        for (const nextId of callAdj.get(current.id) ?? []) {
          if (!visited.has(nextId)) {
            visited.add(nextId);
            const nextNode = nodeMap.get(nextId);
            queue.push({
              id: nextId,
              depth: current.depth + 1,
              pathHasLock: current.pathHasLock || nodeHasTxScope(nextNode),
            });
          }
        }
      }

      if (matchedWriter && !seenEntrypoints.has(entry.label)) {
        seenEntrypoints.add(entry.label);
        writers.push({
          entrypoint: entry.label,
          ...matchedWriter,
        });
      }
    }

    if (
      (writers.length >= 2 && writers.some((w) => !w.hasAtomicLockHint)) ||
      writers.some((w) => w.hasAwaitBetweenReadAndWrite === true && !w.hasAtomicLockHint)
    ) {
      results.push({
        storeName: storeNode.metadata?.storeName ?? storeNode.label,
        storeId: storeNode.id,
        writers,
      });
    }
  }

  return results;
}

export function computeAttackPaths(
  nodes: readonly RawCodeGraphNode[],
  edges: readonly RawCodeGraphEdge[],
  contentions: readonly CodeGraphArtifact['sharedStateContention'][number][],
): CodeGraphArtifact['attackPaths'] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const flowAdj = new Map<string, string[]>();
  const guardsByNode = new Map<string, Set<string>>();

  for (const edge of edges) {
    if (FLOW_RELATIONS.has(edge.relation)) {
      const list = flowAdj.get(edge.source) ?? [];
      list.push(edge.target);
      flowAdj.set(edge.source, list);
    } else if (edge.relation === 'guarded_by') {
      const mwNode = nodeMap.get(edge.target);
      if (mwNode) {
        const set = guardsByNode.get(edge.source) ?? new Set<string>();
        set.add(mwNode.metadata?.guardName ?? mwNode.label);
        guardsByNode.set(edge.source, set);
      }
    }
  }

  const sharedPeersByEntrypoint = new Map<string, Set<string>>();
  for (const cont of contentions) {
    const names = cont.writers.map((w) => w.entrypoint);
    for (const w of names) {
      const peers = sharedPeersByEntrypoint.get(w) ?? new Set<string>();
      for (const other of names) {
        if (other !== w) peers.add(other);
      }
      sharedPeersByEntrypoint.set(w, peers);
    }
  }

  const paths: CodeGraphArtifact['attackPaths'] = [];
  const seenEntrySink = new Set<string>();
  const entryNodes = nodes.filter((n) => n.kind.startsWith('entry_'));

  for (const entry of entryNodes) {
    const queue: Array<{
      id: string;
      depth: number;
      files: string[];
      guards: Set<string>;
      pathTxProtected: boolean;
      pathEffects: Set<TechnicalIoEffect>;
    }> = [
      {
        id: entry.id,
        depth: 0,
        files: [entry.sourceFile],
        guards: new Set(guardsByNode.get(entry.id) ?? []),
        pathTxProtected: nodeHasTxScope(entry),
        pathEffects: new Set(entry.metadata?.ioEffects ?? []),
      },
    ];
    const visited = new Set<string>([entry.id]);

    while (queue.length > 0) {
      const current = queue.shift()!;
      const curNode = nodeMap.get(current.id);
      if (!curNode) continue;

      if (curNode.kind === 'sink') {
        const key = `${entry.label}|${curNode.label}`;
        if (!seenEntrySink.has(key)) {
          seenEntrySink.add(key);
          const effectiveTx =
            entry.metadata?.txScoped !== undefined
              ? entry.metadata.txScoped
              : current.pathTxProtected;
          const ioList = Array.from(current.pathEffects);
          paths.push({
            entrypoint: entry.label,
            sink: curNode.label,
            sinkCategory: curNode.metadata?.sinkCategory,
            guards: Array.from(current.guards),
            sharedStateWith: Array.from(sharedPeersByEntrypoint.get(entry.label) ?? []),
            filesInPath: Array.from(new Set(current.files)),
            hopCount: Math.max(1, current.depth),
            ...(entry.metadata?.txScoped !== undefined ||
            curNode.metadata?.sinkCategory === 'SINK_LEDGER_WRITE'
              ? { txScoped: effectiveTx }
              : {}),
            ...(ioList.length > 0 ? { ioEffects: ioList } : {}),
          });
        }
        continue;
      }

      if (current.depth >= MAX_ATTACK_PATH_DEPTH) continue;

      for (const nextId of flowAdj.get(current.id) ?? []) {
        if (visited.has(nextId)) continue;
        visited.add(nextId);
        const nextNode = nodeMap.get(nextId);
        if (!nextNode) continue;
        const mergedGuards = new Set(current.guards);
        for (const g of guardsByNode.get(nextId) ?? []) {
          mergedGuards.add(g);
        }
        const mergedEffects = new Set(current.pathEffects);
        for (const eff of nextNode.metadata?.ioEffects ?? []) {
          mergedEffects.add(eff);
        }
        queue.push({
          id: nextId,
          depth: current.depth + 1,
          files: [...current.files, nextNode.sourceFile],
          guards: mergedGuards,
          pathTxProtected: current.pathTxProtected || nodeHasTxScope(nextNode),
          pathEffects: mergedEffects,
        });
      }
    }
  }

  return paths.sort((a, b) => {
    const aUnguarded = a.guards.length === 0 ? 0 : 1;
    const bUnguarded = b.guards.length === 0 ? 0 : 1;
    if (aUnguarded !== bUnguarded) return aUnguarded - bUnguarded;

    const aPrio = a.sinkCategory ? (SINK_PRIORITY[a.sinkCategory] ?? 99) : 99;
    const bPrio = b.sinkCategory ? (SINK_PRIORITY[b.sinkCategory] ?? 99) : 99;
    if (aPrio !== bPrio) return aPrio - bPrio;

    return (a.hopCount ?? 99) - (b.hopCount ?? 99);
  });
}

export function computeSurprisingConnections(
  nodes: readonly RawCodeGraphNode[],
  edges: readonly RawCodeGraphEdge[],
  topN = 8,
): CodeGraphArtifact['surprisingConnections'] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const crossFile: CodeGraphArtifact['surprisingConnections'] = [];

  for (const edge of edges) {
    if (edge.relation === 'contains') continue;
    const src = nodeMap.get(edge.source);
    const tgt = nodeMap.get(edge.target);
    if (!src || !tgt) continue;
    if (
      src.kind === 'file' ||
      tgt.kind === 'file' ||
      src.kind === 'middleware' ||
      tgt.kind === 'middleware'
    ) {
      continue;
    }
    if (!src.sourceFile || !tgt.sourceFile || src.sourceFile === tgt.sourceFile) {
      continue;
    }

    crossFile.push({
      source: src.id,
      target: tgt.id,
      relation: edge.relation,
      confidence: edge.confidence,
      sourceFile: src.sourceFile,
      targetFile: tgt.sourceFile,
    });
  }

  return crossFile
    .sort((a, b) => CONFIDENCE_RANK[a.confidence] - CONFIDENCE_RANK[b.confidence])
    .slice(0, topN);
}

export function computeDiffBlastRadius(
  nodes: readonly RawCodeGraphNode[],
  edges: readonly RawCodeGraphEdge[],
  diffChangedFiles: readonly string[],
): string[] {
  if (diffChangedFiles.length === 0) {
    return [];
  }

  const changedSet = new Set(diffChangedFiles);
  const reverseAdj = new Map<string, string[]>();
  for (const edge of edges) {
    const list = reverseAdj.get(edge.target) ?? [];
    list.push(edge.source);
    reverseAdj.set(edge.target, list);
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const queue: string[] = [];
  const visited = new Set<string>();
  const impactedFiles = new Set<string>();

  for (const node of nodes) {
    if (changedSet.has(node.sourceFile)) {
      queue.push(node.id);
      visited.add(node.id);
      impactedFiles.add(node.sourceFile);
    }
  }

  while (queue.length > 0) {
    const curId = queue.shift()!;
    for (const callerId of reverseAdj.get(curId) ?? []) {
      if (visited.has(callerId)) continue;
      visited.add(callerId);
      const callerNode = nodeMap.get(callerId);
      if (callerNode?.sourceFile) {
        impactedFiles.add(callerNode.sourceFile);
      }
      queue.push(callerId);
    }
  }

  return Array.from(impactedFiles).sort();
}
