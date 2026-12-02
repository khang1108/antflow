import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { computeLayeredGraphLayout } from '@/features/fleet/layout/layeredLayout';
import { collectConnectedChain } from '@/features/fleet/model/connectedChain';
import {
  type SecurityGraphLens,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import {
  MarkerType,
  type Edge,
  type Node
} from '@xyflow/react';
import { useMemo } from 'react';

interface UseServiceGraphProps {
  l2Graph: TargetCodeGraphResponse | null;
  selection: InspectorSelection | null;
  hoveredL2NodeId: string | null;
  hoveredL2EdgeId: string | null;
  drillIntoService: (targetId: string, nextLens?: SecurityGraphLens) => void;
  lens: SecurityGraphLens;
  includeGuarded: boolean;
}

export function useServiceGraph({
  l2Graph,
  selection,
  hoveredL2NodeId,
  hoveredL2EdgeId,
  drillIntoService,
  lens,
  includeGuarded,
}: UseServiceGraphProps) {
  const { l2Nodes, l2Edges } = useMemo(() => {
    if(!l2Graph) return { l2Nodes: [] as Node[], l2Edges: [] as Edge[] };
    const { positions, headers } = computeLayeredGraphLayout(l2Graph.nodes, l2Graph.edges);
    const posMap = new Map(positions.map((p) => [p.id, p]));
    const selectedNodeId = selection?.kind === 'l2_node' ? selection.node.id : null;
    const selectedEdgeId = selection?.kind === 'l2_edge' ? selection.edge.id : null;
    const activeL2Node = hoveredL2NodeId ?? selectedNodeId;
    const activeL2Edge = hoveredL2EdgeId ?? selectedEdgeId;

    let focusedL2NodeIds: Set<string> | null = null;
    let focusedL2EdgeIds: Set<string> | null = null;
    if(activeL2Node) {
      const chain = collectConnectedChain(activeL2Node, l2Graph.edges);
      focusedL2NodeIds = chain.nodeIds;
      focusedL2EdgeIds = chain.edgeIds;
    } else if(activeL2Edge) {
      const targetEdge = l2Graph.edges.find((e) => e.id === activeL2Edge);
      if(targetEdge) {
        focusedL2NodeIds = new Set([targetEdge.source, targetEdge.target]);
        focusedL2EdgeIds = new Set([targetEdge.id]);
      }
    }

    const headerNodes: Node[] = headers.map((h) => ({
      id: h.id,
      type: 'rankHeader',
      position: { x: h.x, y: h.y },
      selectable: false,
      draggable: false,
      data: { title: h.title, count: h.count },
    }));

    const entityNodes: Node[] = l2Graph.nodes.map((n) => {
      const pos = posMap.get(n.id) ?? { x: 48, y: 76 };
      if(n.kind === 'channel') {
        return {
          id: n.id,
          type: 'channelBridge',
          position: { x: pos.x, y: pos.y },
          style: {
            opacity: focusedL2NodeIds && !focusedL2NodeIds.has(n.id) ? 0.25 : 1,
            transition: 'opacity 150ms ease',
          },
          data: {
            entity: n,
            isSelected: selectedNodeId === n.id,
            onJumpToPeer: (peerId: string) => drillIntoService(peerId),
          },
        };
      }
      const dimmed =
        lens === 'attack_surface' &&
        (n.kind === 'entry_http' || n.kind === 'entry_bridge' || n.kind === 'entry_ai_tool') &&
        n.guarded === true &&
        includeGuarded;

      return {
        id: n.id,
        type: 'securityEntity',
        position: { x: pos.x, y: pos.y },
        style: {
          opacity: focusedL2NodeIds && !focusedL2NodeIds.has(n.id) ? 0.25 : 1,
          transition: 'opacity 150ms ease',
        },
        data: {
          entity: n,
          isSelected: selectedNodeId === n.id,
          dimmed,
        },
      };
    });

    const hasL2Focus = activeL2Node !== null || activeL2Edge !== null;
    const edges: Edge[] = l2Graph.edges.map((e) => {
      const isSelected = selectedEdgeId === e.id;
      const isEdgeHovered = hoveredL2EdgeId === e.id;
      const isConnectedToFocus = isEdgeHovered || (focusedL2EdgeIds?.has(e.id) ?? false);
      const isPriorityEdge =
        isSelected || e.highlighted || e.relation === 'guarded_by' || e.relation === 'writes_state';
      const stroke = isSelected
        ? '#f4f4f5'
        : e.highlighted
          ? '#fb923c'
          : e.relation === 'guarded_by'
            ? '#34d399'
            : e.relation === 'writes_state'
              ? '#fb7185'
              : isConnectedToFocus
                ? '#e4e4e7'
                : '#a1a1aa';
      const showLabel = hasL2Focus ? isConnectedToFocus || isSelected : isPriorityEdge;
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: showLabel ? e.relation : undefined,
        animated: e.highlighted && e.confidence === 'EXTRACTED',
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
        style: {
          stroke,
          strokeWidth: isEdgeHovered ? 2.4 : isSelected || e.highlighted || isConnectedToFocus ? 2 : 1.25,
          opacity: hasL2Focus
            ? isConnectedToFocus || isSelected
              ? 1
              : 0.14
            : isPriorityEdge
              ? 0.9
              : 0.45,
          ...(e.confidence !== 'EXTRACTED' ? { strokeDasharray: '5 4' } : {}),
        },
      };
    });

    return { l2Nodes: [...headerNodes, ...entityNodes], l2Edges: edges };
  }, [l2Graph, selection, lens, includeGuarded, drillIntoService, hoveredL2NodeId, hoveredL2EdgeId]);

  return { l2Nodes, l2Edges };
}
