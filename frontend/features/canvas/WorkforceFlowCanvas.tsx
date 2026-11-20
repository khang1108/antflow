import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeTypes,
} from '@xyflow/react';
import { Box, Play, RotateCcw, Sparkles } from 'lucide-react';
import { useWorkforceStore } from '../../store/useWorkforceStore';
import { GettingStartedChecklist } from './GettingStartedChecklist';
import { NodeInspector } from './NodeInspector';
import { SpawnDock } from './SpawnDock';
import { WorkforceNode } from './nodes/WorkforceNode';
import type { WorkforceNode as WorkforceNodeType, WorkforceNodeKind } from './types';

const nodeTypes: NodeTypes = {
  workforceNode: WorkforceNode,
};

function createDefaultNodeData(kind: WorkforceNodeKind, count: number): WorkforceNodeType['data'] {
  switch (kind) {
    case 'agent':
      return {
        kind: 'agent',
        title: `New Digital Worker ${count}`,
        subtitle: 'Unassigned role · Bind a DigitalWorker in inspector',
        initials: 'DW',
        accentColor: 'teal',
        whenToCall: 'Specify when the orchestrator should delegate work to this agent.',
        capabilities: ['workspace.read'],
        hasWarning: true,
      };
    case 'tool':
      return {
        kind: 'tool',
        title: `Tool Node ${count}`,
        subtitle: 'Local CLI, Git worktree, or MCP capability',
        capabilities: ['tool.exec'],
      };
    case 'trigger':
      return {
        kind: 'trigger',
        title: `Trigger ${count}`,
        subtitle: 'Starts workforce flow on assignment or message',
      };
    case 'condition':
      return {
        kind: 'condition',
        title: `Approval Gate ${count}`,
        subtitle: 'Policy-bound human review before privileged action',
      };
    case 'note':
      return {
        kind: 'note',
        title: `Architecture Note ${count}`,
        subtitle: 'Document handoff rules, invariants, or SLAs.',
      };
  }
}

interface WorkforceFlowInnerProps {
  onSwitchToOffice?: () => void;
}

function WorkforceFlowInner({ onSwitchToOffice }: WorkforceFlowInnerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition } = useReactFlow();

  const workers = useWorkforceStore((s) => s.workers);
  const sessions = useWorkforceStore((s) => s.sessions);
  const nodes = useWorkforceStore((s) => s.canvasNodes);
  const edges = useWorkforceStore((s) => s.canvasEdges);
  const onNodesChange = useWorkforceStore((s) => s.onNodesChange);
  const onEdgesChange = useWorkforceStore((s) => s.onEdgesChange);
  const onConnect = useWorkforceStore((s) => s.onConnect);
  const addCanvasNode = useWorkforceStore((s) => s.addCanvasNode);
  const updateCanvasNodeData = useWorkforceStore((s) => s.updateCanvasNodeData);
  const deleteCanvasNode = useWorkforceStore((s) => s.deleteCanvasNode);
  const resetCanvasGraph = useWorkforceStore((s) => s.resetCanvasGraph);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const showToast = useWorkforceStore((s) => s.showToast);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [testingGraph, setTestingGraph] = useState(false);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

  const hasRunSession = sessions.length > 0;

  const spawnAtPosition = useCallback(
    (kind: WorkforceNodeKind, position: { x: number; y: number }) => {
      const id = `node-${kind}-${Date.now().toString(36)}`;
      const count = nodes.filter((n) => n.data.kind === kind).length + 1;
      const newNode: WorkforceNodeType = {
        id,
        type: 'workforceNode',
        position,
        data: createDefaultNodeData(kind, count),
      };
      addCanvasNode(newNode);
      setSelectedNodeId(id);
      showToast(`Spawned ${kind} node on canvas`);
    },
    [addCanvasNode, nodes, showToast],
  );

  const handleSpawnFromDock = useCallback(
    (kind: WorkforceNodeKind) => {
      const rect = wrapperRef.current?.getBoundingClientRect();
      const center = rect
        ? screenToFlowPosition({
            x: rect.left + rect.width / 2 + (Math.random() * 80 - 40),
            y: rect.top + rect.height / 2 + (Math.random() * 60 - 30),
          })
        : { x: 240 + nodes.length * 24, y: 180 + nodes.length * 20 };
      spawnAtPosition(kind, center);
    },
    [nodes.length, screenToFlowPosition, spawnAtPosition],
  );

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const kind = event.dataTransfer.getData('application/antflow-node-kind') as WorkforceNodeKind | '';
      if (!kind) return;
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      spawnAtPosition(kind, position);
    },
    [screenToFlowPosition, spawnAtPosition],
  );

  const handleValidateGraph = () => {
    setTestingGraph(true);
    window.setTimeout(() => setTestingGraph(false), 900);

    if (nodes.length === 0) {
      showToast('Canvas is empty. Spawn nodes from the bottom dock first.');
      return;
    }

    const triggers = nodes.filter((n) => n.data.kind === 'trigger');
    const unboundAgents = nodes.filter((n) => n.data.kind === 'agent' && !n.data.workerId);
    const connectedIds = new Set(edges.flatMap((e) => [e.source, e.target]));
    const disconnectedCount =
      nodes.length > 1 ? nodes.filter((n) => !connectedIds.has(n.id)).length : 0;

    const issues: string[] = [];
    if (triggers.length === 0) issues.push('missing Trigger');
    if (unboundAgents.length > 0) issues.push(`${unboundAgents.length} unbound Agent(s)`);
    if (disconnectedCount > 0) issues.push(`${disconnectedCount} disconnected node(s)`);

    if (issues.length === 0) {
      showToast(`Graph valid: ${nodes.length} nodes, ${edges.length} connections.`);
    } else {
      showToast(`Validation: ${issues.join(', ')}.`);
    }
  };

  return (
    <div ref={wrapperRef} className="relative h-full w-full overflow-hidden bg-[#09090b]">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onNodeClick={(_, node) => setSelectedNodeId(node.id)}
        onPaneClick={() => setSelectedNodeId(null)}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        defaultEdgeOptions={{
          type: 'smoothstep',
          animated: testingGraph,
          style: { stroke: '#3c5073', strokeWidth: 1.5, strokeDasharray: '5 4' },
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1.2}
          color="#27272a"
        />
        <Controls
          position="bottom-left"
          showInteractive
          className="!bottom-5 !left-5 !rounded-xl !border !border-[#27272a] !bg-[#16161b]/95 !shadow-xl"
        />
      </ReactFlow>

      {nodes.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
          <div className="max-w-md rounded-2xl border border-[#26344c] bg-[#0e1729]/90 px-6 py-5 text-center shadow-2xl backdrop-blur">
            <p className="text-sm font-semibold text-[#edf3ff]">
              Workforce Canvas is empty
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#8898b3]">
              Drag or click <strong className="text-[#b4c2d7]">Agent</strong>,{' '}
              <strong className="text-[#b4c2d7]">Tool</strong>,{' '}
              <strong className="text-[#b4c2d7]">Trigger</strong>, or{' '}
              <strong className="text-[#b4c2d7]">Condition</strong> in the bottom dock to start building your workflow.
            </p>
          </div>
        </div>
      )}

      {/* Top-right floating canvas actions */}
      <div className="absolute right-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-end gap-3 sm:right-4 sm:top-4">
        {onSwitchToOffice && (
          <button
            type="button"
            onClick={onSwitchToOffice}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#356AC3] bg-[#356AC3]/90 px-3 py-1.5 text-xs font-semibold text-white shadow-lg transition-colors hover:bg-[#356AC3]"
          >
            <Box className="h-3.5 w-3.5" />
            <span>3D Office</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            resetCanvasGraph();
            setSelectedNodeId(null);
            showToast('Canvas cleared');
          }}
          title="Clear canvas graph"
          className="inline-flex cursor-pointer items-center gap-1.5 px-1 py-1 text-xs font-medium text-[#f87171] transition-colors hover:text-[#fca5a5]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Clear
        </button>
        <button
          type="button"
          onClick={handleValidateGraph}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3 py-1.5 text-xs font-semibold text-[#0a1020] shadow-lg transition-colors hover:bg-[#fb923c]"
        >
          <Play className="h-3.5 w-3.5" />
          {testingGraph ? 'Checking…' : 'Validate Flow'}
        </button>
      </div>

      {/* Top-left canvas stats */}
      <div className="pointer-events-none absolute left-3 top-3 z-10 hidden items-center gap-1.5 py-1.5 text-xs font-medium text-[#f4be69] sm:left-4 sm:top-4 sm:inline-flex">
        <Sparkles className="h-3.5 w-3.5 text-[#fb923c]" />
        <span>
          {nodes.length} nodes · {edges.length} edges
        </span>
      </div>

      {/* Top-left checklist */}
      <GettingStartedChecklist
        nodes={nodes}
        edges={edges}
        hasRunSession={hasRunSession}
        onGoToRun={() => setRoute('sessions')}
      />

      {/* Bottom Spawn Dock */}
      <SpawnDock onSpawnNode={handleSpawnFromDock} />

      {/* Right Node Inspector */}
      {selectedNode && (
        <NodeInspector
          node={selectedNode}
          workers={workers}
          onClose={() => setSelectedNodeId(null)}
          onUpdateNode={updateCanvasNodeData}
          onDeleteNode={(nodeId) => {
            deleteCanvasNode(nodeId);
            setSelectedNodeId(null);
            showToast('Node removed from canvas');
          }}
          onOpenWorkerProfile={(workerId) => {
            selectWorker(workerId);
            setRoute('profile');
          }}
        />
      )}
    </div>
  );
}

interface WorkforceFlowCanvasProps {
  onSwitchToOffice?: () => void;
}

export function WorkforceFlowCanvas({ onSwitchToOffice }: WorkforceFlowCanvasProps) {
  return (
    <ReactFlowProvider>
      <WorkforceFlowInner onSwitchToOffice={onSwitchToOffice} />
    </ReactFlowProvider>
  );
}
