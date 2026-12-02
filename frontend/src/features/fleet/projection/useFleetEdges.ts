import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { collectConnectedChain } from '@/features/fleet/model/connectedChain';
import {
  type FleetKnowledgeGraph
} from '@/shared/api/fleetGraphApi';
import {
  MarkerType,
  type Edge,
  type Node
} from '@xyflow/react';
import { useMemo } from 'react';

interface UseFleetEdgesProps {
  fleet: FleetKnowledgeGraph | null;
  l1Nodes: Node[];
  hoveredL1NodeId: string | null;
  selection: InspectorSelection | null;
  affectedSet: Set<string>;
  hoveredL1EdgeId: string | null;
  showL1EdgeLabels: boolean;
}

export function useFleetEdges({
  fleet,
  l1Nodes,
  hoveredL1NodeId,
  selection,
  affectedSet,
  hoveredL1EdgeId,
  showL1EdgeLabels,
}: UseFleetEdgesProps) {
  const l1Edges: Edge[] = useMemo(() => {
    if(!fleet) return [];
    const posById = new Map(l1Nodes.map((n) => [n.id, n.position]));
    const activeL1Node =
      hoveredL1NodeId ?? (selection?.kind === 'fleet_service' ? selection.service.targetId : null);

    const grouped = new Map<string, typeof fleet.crossServiceLinks>();
    for(const link of fleet.crossServiceLinks) {
      const key = `${link.producerServiceId}->${link.consumerServiceId}`;
      const list = grouped.get(key) ?? [];
      list.push(link);
      grouped.set(key, list);
    }

    const groupedEntries = [...grouped.entries()];
    const focusedL1EdgeIds = activeL1Node
      ? collectConnectedChain(
        activeL1Node,
        groupedEntries.map(([key, group]) => ({
          id: `l1-${key}`,
          source: group[0]!.producerServiceId,
          target: group[0]!.consumerServiceId,
        })),
      ).edgeIds
      : null;

    return groupedEntries.map(([key, group]) => {
      const first = group[0]!;
      const isAffected =
        affectedSet.has(first.producerServiceId) || affectedSet.has(first.consumerServiceId);
      const hasTrustGap = group.some((l) => l.trustGap === true);
      const baseLabel =
        group.length <= 2
          ? group.map((l) => `${l.protocol.toUpperCase()} ${l.channelName}`).join(' | ')
          : `${group.length} channels (${[...new Set(group.map((l) => l.protocol.toUpperCase()))].join(', ')})`;
      const label = !isAffected && hasTrustGap ? `${baseLabel} · TRUST GAP` : baseLabel;
      const isEdgeHovered = hoveredL1EdgeId === `l1-${key}`;
      const isFocused = isEdgeHovered || (focusedL1EdgeIds?.has(`l1-${key}`) ?? false);
      const stroke = isAffected
        ? '#fb923c'
        : hasTrustGap
          ? '#fb7185'
          : isFocused
            ? '#e4e4e7'
            : '#a1a1aa';
      const markerColor = isAffected
        ? '#fb923c'
        : hasTrustGap
          ? '#fb7185'
          : isFocused
            ? '#f4f4f5'
            : '#d4d4d8';

      const srcPos = posById.get(first.producerServiceId);
      const tgtPos = posById.get(first.consumerServiceId);
      const sameCol = Boolean(srcPos && tgtPos && srcPos.x === tgtPos.x);
      const sourceHandle = sameCol
        ? srcPos!.y < tgtPos!.y
          ? 'bottom-source'
          : 'top-source'
        : undefined;
      const targetHandle = sameCol
        ? srcPos!.y < tgtPos!.y
          ? 'top-target'
          : 'bottom-target'
        : undefined;

      return {
        id: `l1-${key}`,
        source: first.producerServiceId,
        target: first.consumerServiceId,
        ...(sourceHandle ? { sourceHandle } : {}),
        ...(targetHandle ? { targetHandle } : {}),
        label: showL1EdgeLabels || isFocused ? label : undefined,
        animated: isAffected || hasTrustGap,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: markerColor,
        },
        style: {
          stroke,
          strokeWidth: isEdgeHovered ? 2.4 : isAffected || hasTrustGap || isFocused ? 2 : 1.25,
          opacity:
            activeL1Node !== null || hoveredL1EdgeId !== null
              ? isFocused
                ? 1
                : 0.22
              : isAffected || hasTrustGap
                ? 1
                : 0.75,
        },
      };
    });
  }, [fleet, affectedSet, showL1EdgeLabels, l1Nodes, hoveredL1NodeId, hoveredL1EdgeId, selection]);

  return { l1Edges };
}
