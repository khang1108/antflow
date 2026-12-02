import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { computeFleetTopologyLayout } from '@/features/fleet/layout/layeredLayout';
import { collectConnectedChain } from '@/features/fleet/model/connectedChain';
import {
  type FleetKnowledgeGraph,
  type SecurityGraphLens
} from '@/shared/api/fleetGraphApi';
import {
  type Node
} from '@xyflow/react';
import { useMemo } from 'react';

interface UseFleetNodesProps {
  fleet: FleetKnowledgeGraph | null;
  selection: InspectorSelection | null;
  hoveredL1NodeId: string | null;
  hoveredL1EdgeId: string | null;
  affectedSet: Set<string>;
  drillIntoService: (targetId: string, nextLens?: SecurityGraphLens) => void;
}

export function useFleetNodes({
  fleet,
  selection,
  hoveredL1NodeId,
  hoveredL1EdgeId,
  affectedSet,
  drillIntoService,
}: UseFleetNodesProps) {
  const l1Nodes: Node[] = useMemo(() => {
    if(!fleet) return [];
    const layout = computeFleetTopologyLayout(fleet.services, fleet.crossServiceLinks);
    const posMap = new Map(layout.map((p) => [p.id, p]));
    const selectedId = selection?.kind === 'fleet_service' ? selection.service.targetId : null;

    const activeL1Node = hoveredL1NodeId ?? selectedId;
    const activeL1Edge = hoveredL1EdgeId;

    let focusedL1NodeIds: Set<string> | null = null;
    if(activeL1Node) {
      const chainEdges = fleet.crossServiceLinks.map((l) => ({
        id: `l1-${l.producerServiceId}->${l.consumerServiceId}`,
        source: l.producerServiceId,
        target: l.consumerServiceId,
      }));
      focusedL1NodeIds = collectConnectedChain(activeL1Node, chainEdges).nodeIds;
    } else if(activeL1Edge) {
      focusedL1NodeIds = new Set();
      for(const link of fleet.crossServiceLinks) {
        if(`l1-${link.producerServiceId}->${link.consumerServiceId}` === activeL1Edge) {
          focusedL1NodeIds.add(link.producerServiceId);
          focusedL1NodeIds.add(link.consumerServiceId);
        }
      }
    }

    return fleet.services.map((svc) => {
      const pos = posMap.get(svc.targetId) ?? { x: 48, y: 48 };
      return {
        id: svc.targetId,
        type: 'serviceFleet',
        position: { x: pos.x, y: pos.y },
        style: {
          opacity: focusedL1NodeIds && !focusedL1NodeIds.has(svc.targetId) ? 0.28 : 1,
          transition: 'opacity 150ms ease',
        },
        data: {
          service: svc,
          isAffectedByCve: affectedSet.has(svc.targetId),
          isSelected: selectedId === svc.targetId,
          onInspectL2: (id: string) => drillIntoService(id),
        },
      };
    });
  }, [fleet, affectedSet, selection, drillIntoService, hoveredL1NodeId, hoveredL1EdgeId]);

  return { l1Nodes };
}
