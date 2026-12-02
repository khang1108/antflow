import { GraphInspectorRail, type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import { NODE_TYPES } from '@/features/fleet/model/nodeTypes';
import {
  type SecurityGraphLens,
  type TargetCodeGraphResponse
} from '@/shared/api/fleetGraphApi';
import {
  Background,
  Controls,
  ReactFlow,
  type Edge,
  type Node
} from '@xyflow/react';
import type { Dispatch, SetStateAction } from 'react';

interface ServiceGraphCanvasProps {
  l2Nodes: Node[];
  l2Edges: Edge[];
  l2Graph: TargetCodeGraphResponse | null;
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  scheduleHoverFocus: (apply: () => void) => void;
  setHoveredL2EdgeId: Dispatch<SetStateAction<string | null>>;
  setHoveredL2NodeId: Dispatch<SetStateAction<string | null>>;
  clearHoverFocus: () => void;
  selection: InspectorSelection | null;
  drillIntoService: (targetId: string, nextLens?: SecurityGraphLens) => void;
}

export function ServiceGraphCanvas({
  l2Nodes,
  l2Edges,
  l2Graph,
  setSelection,
  scheduleHoverFocus,
  setHoveredL2EdgeId,
  setHoveredL2NodeId,
  clearHoverFocus,
  selection,
  drillIntoService,
}: ServiceGraphCanvasProps) {
  return (
    <div className="af-island flex flex-col overflow-hidden bg-[#0b0b0f]/95 lg:h-[560px] lg:flex-row">
      <div className="h-[460px] flex-1 lg:h-full">
        <ReactFlow
          nodes={l2Nodes}
          edges={l2Edges}
          nodeTypes={NODE_TYPES}
          onNodeClick={(_ev, node) => {
            if(!l2Graph || node.type === 'rankHeader') return;
            const found = l2Graph.nodes.find((n) => n.id === node.id);
            if(found) {
              setSelection({ kind: 'l2_node', targetId: l2Graph.targetId, node: found });
            }
          }}
          onNodeMouseEnter={(_ev, node) => {
            if(node.type !== 'rankHeader') {
              scheduleHoverFocus(() => {
                setHoveredL2EdgeId(null);
                setHoveredL2NodeId(node.id);
              });
            }
          }}
          onNodeMouseLeave={clearHoverFocus}
          onEdgeMouseEnter={(_ev, edge) =>
            scheduleHoverFocus(() => {
              setHoveredL2NodeId(null);
              setHoveredL2EdgeId(edge.id);
            })
          }
          onEdgeMouseLeave={clearHoverFocus}
          onEdgeClick={(_ev, edge) => {
            if(!l2Graph) return;
            const found = l2Graph.edges.find((e) => e.id === edge.id);
            if(found) {
              setSelection({ kind: 'l2_edge', targetId: l2Graph.targetId, edge: found });
            }
          }}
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
        onJumpToPeer={(peerId) => drillIntoService(peerId)}
      />
    </div>
  );
}
