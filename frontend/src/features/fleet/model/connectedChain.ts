
export function collectConnectedChain(
  startId: string,
  edges: readonly { id: string; source: string; target: string }[],
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>([startId]);
  const edgeIds = new Set<string>();

  const downQueue = [startId];
  const downVisited = new Set<string>([startId]);
  while(downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for(const e of edges) {
      if(e.source === cur) {
        edgeIds.add(e.id);
        nodeIds.add(e.target);
        if(!downVisited.has(e.target)) {
          downVisited.add(e.target);
          downQueue.push(e.target);
        }
      }
    }
  }

  const upQueue = [startId];
  const upVisited = new Set<string>([startId]);
  while(upQueue.length > 0) {
    const cur = upQueue.shift()!;
    for(const e of edges) {
      if(e.target === cur) {
        edgeIds.add(e.id);
        nodeIds.add(e.source);
        if(!upVisited.has(e.source)) {
          upVisited.add(e.source);
          upQueue.push(e.source);
        }
      }
    }
  }

  return { nodeIds, edgeIds };
}
