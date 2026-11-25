import { describe, expect, it } from 'vitest';
import type { ProjectedGraphEdge, ProjectedGraphNode } from '@/shared/api/fleetGraphApi';
import {
  computeFleetTopologyLayout,
  computeLayeredGraphLayout,
  type PositionedBox,
} from './layeredLayout';

function hasOverlap(boxes: readonly PositionedBox[]): boolean {
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
      const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
      if (overlapX && overlapY) return true;
    }
  }
  return false;
}

describe('Knowledge Graph Layered Layout Engine', () => {
  it('places L1 producers before consumers with zero bounding-box overlaps', () => {
    const boxes = computeFleetTopologyLayout(
      [
        { targetId: 'minibank-mobile', files: 10, entrypoints: 5, sinks: 2, externalCalls: 4 },
        { targetId: 'finledger-pay', files: 12, entrypoints: 4, sinks: 3, externalCalls: 2 },
        { targetId: 'docflow-vault-py', files: 6, entrypoints: 3, sinks: 3, externalCalls: 1 },
      ],
      [
        {
          producerServiceId: 'minibank-mobile',
          consumerServiceId: 'finledger-pay',
          protocol: 'http',
          channelName: '/wallets/:id/withdraw',
          source: 'declared',
          confidence: 'EXTRACTED',
        },
      ],
    );

    const minibank = boxes.find((b) => b.id === 'minibank-mobile')!;
    const finledger = boxes.find((b) => b.id === 'finledger-pay')!;
    expect(minibank.x).toBeLessThan(finledger.x);
    expect(hasOverlap(boxes)).toBe(false);
  });

  it('lays out 150 L2 security nodes across ranks 0..4 with zero bounding-box overlaps', () => {
    const nodes: ProjectedGraphNode[] = Array.from({ length: 150 }, (_, i) => {
      const rank = i % 5;
      const kind =
        rank === 0
          ? 'entry_http'
          : rank === 1
            ? 'middleware'
            : rank === 2
              ? 'function'
              : rank === 3
                ? 'sink'
                : 'channel';
      return {
        id: `n_${i}`,
        label: `node_${i}`,
        kind,
        sourceFile: `src/f${i % 10}.ts`,
        line: i + 1,
        rank,
        badges: [],
      };
    });

    const edges: ProjectedGraphEdge[] = Array.from({ length: 120 }, (_, i) => ({
      id: `e_${i}`,
      source: `n_${i}`,
      target: `n_${i + 1}`,
      relation: 'calls',
      confidence: 'EXTRACTED',
      highlighted: false,
    }));

    const { positions, headers } = computeLayeredGraphLayout(nodes, edges);
    expect(positions).toHaveLength(150);
    expect(headers).toHaveLength(5);
    expect(hasOverlap(positions)).toBe(false);
  });
});
