import { GraphInspectorRail, type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { NODE_TYPES } from '@/features/fleet/model/nodeTypes';
import {
  type FleetKnowledgeGraph,
  type SecurityGraphLens
} from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';
import {
  Background,
  Controls,
  ReactFlow,
  type Edge,
  type Node
} from '@xyflow/react';
import type { Dispatch, SetStateAction } from 'react';

interface FleetTopologyCanvasProps {
  showL1EdgeLabels: boolean;
  setShowL1EdgeLabels: Dispatch<SetStateAction<boolean>>;
  l1Nodes: Node[];
  l1Edges: Edge[];
  fleet: FleetKnowledgeGraph;
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  scheduleHoverFocus: (apply: () => void) => void;
  setHoveredL1EdgeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL1NodeId: Dispatch<SetStateAction<string | null>>;
  clearHoverFocus: () => void;
  drillIntoService: (targetId: string, nextLens?: SecurityGraphLens) => void;
  selection: InspectorSelection | null;
}

export function FleetTopologyCanvas({
  showL1EdgeLabels,
  setShowL1EdgeLabels,
  l1Nodes,
  l1Edges,
  fleet,
  setSelection,
  scheduleHoverFocus,
  setHoveredL1EdgeId,
  setHoveredL1NodeId,
  clearHoverFocus,
  drillIntoService,
  selection,
}: FleetTopologyCanvasProps) {
  return (
    <div className="af-island flex flex-col overflow-hidden bg-[#0b0b0f]/95 lg:h-[460px] lg:flex-row">
      <div className="relative h-[400px] flex-1 lg:h-full">
        <Button
          type="button"
          variant="secondary"
          size="xs"
          aria-pressed={showL1EdgeLabels}
          data-testid="toggle-l1-edge-labels"
          onClick={() => setShowL1EdgeLabels((v) => !v)}
          className="absolute top-3 right-3 z-10"
        >
          {showL1EdgeLabels ? 'Hide edge labels' : 'Show edge labels'}
        </Button>
        <ReactFlow
          nodes={l1Nodes}
          edges={l1Edges}
          nodeTypes={NODE_TYPES}
          onNodeClick={(_ev, node) => {
            const svc = fleet.services.find((s) => s.targetId === node.id);
            if(!svc) return;
            const relatedLinks = fleet.crossServiceLinks.filter(
              (l) => l.producerServiceId === svc.targetId || l.consumerServiceId === svc.targetId,
            );
            setSelection({ kind: 'fleet_service', service: svc, relatedLinks });
          }}
          onNodeMouseEnter={(_ev, node) =>
            scheduleHoverFocus(() => {
              setHoveredL1EdgeId(null);
              setHoveredL1NodeId(node.id);
            })
          }
          onNodeMouseLeave={clearHoverFocus}
          onEdgeMouseEnter={(_ev, edge) =>
            scheduleHoverFocus(() => {
              setHoveredL1NodeId(null);
              setHoveredL1EdgeId(edge.id);
            })
          }
          onEdgeMouseLeave={clearHoverFocus}
          onNodeDoubleClick={(_ev, node) => drillIntoService(node.id)}
          fitView
          minZoom={0.2}
        >
          <Background color="#27272a" gap={20} />
          <Controls />
        </ReactFlow>
      </div>
      <GraphInspectorRail
        selection={selection}
        onClose={() => setSelection(null)}
        onInspectL2={(id) => drillIntoService(id)}
      />
    </div>
  );
}
