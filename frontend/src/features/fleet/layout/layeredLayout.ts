import type {
  CrossServiceLink,
  FleetServiceSummary,
  ProjectedGraphEdge,
  ProjectedGraphNode,
} from '@/shared/api/fleetGraphApi';

export interface PositionedBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rank: number;
}

export interface RankColumnHeader {
  id: string;
  rank: number;
  title: string;
  count: number;
  x: number;
  y: number;
  width: number;
}

export const FLEET_NODE_WIDTH = 256;
export const FLEET_NODE_HEIGHT = 104;
export const ENTITY_NODE_WIDTH = 244;
export const ENTITY_NODE_HEIGHT = 84;

const RANK_TITLES: Record<number, string> = {
  0: 'ENTRYPOINTS',
  1: 'AUTH GUARDS',
  2: 'CALL HANDLERS',
  3: 'SINKS & STORES',
  4: 'PEER CHANNELS',
};

/**
 * Arranges L1 microservices from left to right according to dataflow role
 * (Col 0: producers, Col 1: bridges/standalone, Col 2: pure consumers).
 */
export function computeFleetTopologyLayout(
  services: readonly FleetServiceSummary[],
  links: readonly CrossServiceLink[],
): PositionedBox[] {
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const s of services) {
    inDegree.set(s.targetId, 0);
    outDegree.set(s.targetId, 0);
  }
  for (const l of links) {
    outDegree.set(l.producerServiceId, (outDegree.get(l.producerServiceId) ?? 0) + 1);
    inDegree.set(l.consumerServiceId, (inDegree.get(l.consumerServiceId) ?? 0) + 1);
  }

  const cols: [FleetServiceSummary[], FleetServiceSummary[], FleetServiceSummary[]] = [[], [], []];
  const sorted = [...services].sort((a, b) => a.targetId.localeCompare(b.targetId));
  for (const svc of sorted) {
    const ins = inDegree.get(svc.targetId) ?? 0;
    const outs = outDegree.get(svc.targetId) ?? 0;
    if (outs > 0 && ins === 0) cols[0].push(svc);
    else if (ins > 0 && outs === 0) cols[2].push(svc);
    else cols[1].push(svc);
  }

  // Compact empty columns while keeping relative left-to-right flow
  const nonEmptyCols = cols.filter((c) => c.length > 0);
  const out: PositionedBox[] = [];
  const colGap = 480;
  const rowGap = 148;
  const originX = 48;
  const originY = 48;

  nonEmptyCols.forEach((colItems, colIdx) => {
    colItems.forEach((svc, rowIdx) => {
      out.push({
        id: svc.targetId,
        rank: colIdx,
        x: originX + colIdx * colGap,
        y: originY + rowIdx * rowGap,
        width: FLEET_NODE_WIDTH,
        height: FLEET_NODE_HEIGHT,
      });
    });
  });

  return out;
}

/**
 * Pure Sugiyama-style layered column layout for L2 Intra-Service graphs (`rank 0..4`).
 * Uses 1-pass barycenter sorting across ranks 1..4 to minimize edge crossings and guarantees
 * zero bounding-box overlap up to the 150-node backend cap.
 */
export function computeLayeredGraphLayout(
  nodes: readonly ProjectedGraphNode[],
  edges: readonly ProjectedGraphEdge[],
): { positions: PositionedBox[]; headers: RankColumnHeader[] } {
  const byRank = new Map<number, ProjectedGraphNode[]>();
  for (const n of nodes) {
    const rank = Math.max(0, Math.min(4, n.rank));
    const list = byRank.get(rank) ?? [];
    list.push(n);
    byRank.set(rank, list);
  }

  const incomingByNode = new Map<string, string[]>();
  for (const e of edges) {
    const list = incomingByNode.get(e.target) ?? [];
    list.push(e.source);
    incomingByNode.set(e.target, list);
  }

  // Keep only active columns so sparse lenses (e.g. shared_state without channels) don't leave huge blank gaps
  const activeRanks = [0, 1, 2, 3, 4].filter((r) => (byRank.get(r)?.length ?? 0) > 0);
  const rowIndexById = new Map<string, number>();

  for (const r of activeRanks) {
    const items = [...(byRank.get(r) ?? [])];
    if (r === 0) {
      items.sort((a, b) => a.label.localeCompare(b.label) || a.line - b.line);
    } else {
      items.sort((a, b) => {
        const avgRow = (id: string): number => {
          const parents = (incomingByNode.get(id) ?? [])
            .map((pid) => rowIndexById.get(pid))
            .filter((idx): idx is number => idx !== undefined);
          if (parents.length === 0) return Number.MAX_SAFE_INTEGER;
          return parents.reduce((sum, v) => sum + v, 0) / parents.length;
        };
        const diff = avgRow(a.id) - avgRow(b.id);
        if (diff !== 0) return diff;
        return a.label.localeCompare(b.label) || a.line - b.line;
      });
    }
    items.forEach((item, idx) => rowIndexById.set(item.id, idx));
    byRank.set(r, items);
  }

  const colGap = ENTITY_NODE_WIDTH + 112;
  const rowGap = 108;
  const originX = 48;
  const originY = 76;

  const positions: PositionedBox[] = [];
  const headers: RankColumnHeader[] = [];

  activeRanks.forEach((rank, colIdx) => {
    const items = byRank.get(rank) ?? [];
    const x = originX + colIdx * colGap;
    headers.push({
      id: `rank-header-${rank}`,
      rank,
      title: RANK_TITLES[rank] ?? `RANK ${rank}`,
      count: items.length,
      x,
      y: 20,
      width: ENTITY_NODE_WIDTH,
    });
    items.forEach((item, rowIdx) => {
      positions.push({
        id: item.id,
        rank,
        x,
        y: originY + rowIdx * rowGap,
        width: ENTITY_NODE_WIDTH,
        height: ENTITY_NODE_HEIGHT,
      });
    });
  });

  return { positions, headers };
}
