import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { useFleetEdges } from '@/features/fleet/projection/useFleetEdges';
import { useFleetNodes } from '@/features/fleet/projection/useFleetNodes';
import { useServiceGraph } from '@/features/fleet/projection/useServiceGraph';
import {
  type FleetDispatchPlanResponse,
  type FleetKnowledgeGraph,
  type SecurityGraphLens,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import { useMemo } from 'react';

interface UseGraphProjectionProps {
  dispatchPlan: FleetDispatchPlanResponse | null;
  fleet: FleetKnowledgeGraph | null;
  selection: InspectorSelection | null;
  hoveredL1NodeId: string | null;
  hoveredL1EdgeId: string | null;
  drillIntoService: (targetId: string, nextLens?: SecurityGraphLens) => void;
  showL1EdgeLabels: boolean;
  l2Graph: TargetCodeGraphResponse | null;
  hoveredL2NodeId: string | null;
  hoveredL2EdgeId: string | null;
  lens: SecurityGraphLens;
  includeGuarded: boolean;
}

export function useGraphProjection({
  dispatchPlan,
  fleet,
  selection,
  hoveredL1NodeId,
  hoveredL1EdgeId,
  drillIntoService,
  showL1EdgeLabels,
  l2Graph,
  hoveredL2NodeId,
  hoveredL2EdgeId,
  lens,
  includeGuarded,
}: UseGraphProjectionProps) {
  const affectedSet = useMemo(
    () => new Set(dispatchPlan?.affectedServices ?? []),
    [dispatchPlan],
  );

  const { l1Nodes } = useFleetNodes({
    fleet,
    selection,
    hoveredL1NodeId,
    hoveredL1EdgeId,
    affectedSet,
    drillIntoService,
  });
  const { l1Edges } = useFleetEdges({
    fleet,
    l1Nodes,
    hoveredL1NodeId,
    selection,
    affectedSet,
    hoveredL1EdgeId,
    showL1EdgeLabels,
  });
  const { l2Nodes, l2Edges } = useServiceGraph({
    l2Graph,
    selection,
    hoveredL2NodeId,
    hoveredL2EdgeId,
    drillIntoService,
    lens,
    includeGuarded,
  });
  return { l1Nodes, l1Edges, l2Nodes, l2Edges };
}
