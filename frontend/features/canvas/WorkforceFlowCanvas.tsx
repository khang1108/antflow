import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeTypes,
} from '@xyflow/react';
import { Box, Play, RotateCcw, ShieldCheck, Sparkles } from 'lucide-react';
import { securityApi } from '@/shared/api/securityApi';
import { useWorkforceStore } from '../../store/useWorkforceStore';
import { NewSecurityAuditModal } from '../sessions/NewSecurityAuditModal';
import { GettingStartedChecklist } from './GettingStartedChecklist';
import { NodeInspector } from './NodeInspector';
import { SpawnDock } from './SpawnDock';
import { WorkforceNode } from './nodes/WorkforceNode';
import type {
  WorkforceEdge,
  WorkforceNode as WorkforceNodeType,
  WorkforceNodeKind,
} from './types';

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
  const setCanvasGraph = useWorkforceStore((s) => s.setCanvasGraph);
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

  const dagNodeStatuses = useWorkforceStore((s) => s.security.dagNodeStatuses);
  const [invalidNodeIds, setInvalidNodeIds] = useState<string[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [auditModalOpen, setAuditModalOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void securityApi
      .getCanvas()
      .then((res) => {
        if (cancelled) return;
        if (Array.isArray(res.nodes) && res.nodes.length > 0) {
          setCanvasGraph(
            res.nodes as WorkforceNodeType[],
            (Array.isArray(res.edges) ? res.edges : []) as WorkforceEdge[],
          );
        }
      })
      .catch(() => {
        // Offline / preview mode keeps local canvas state
      });
    return () => {
      cancelled = true;
    };
  }, [setCanvasGraph]);

  const styledNodes = useMemo(
    () =>
      nodes.map((node) => {
        const isInvalid = invalidNodeIds.includes(node.id);
        const liveStatus = dagNodeStatuses[node.id];
        let style = node.style;
        if (isInvalid) {
          style = {
            ...style,
            boxShadow: '0 0 0 2px #ef4444, 0 0 18px rgba(239,68,68,0.45)',
            borderRadius: 14,
          };
        } else if (liveStatus === 'running') {
          style = {
            ...style,
            boxShadow: '0 0 0 2px #5a8dee, 0 0 20px rgba(90,141,238,0.55)',
            borderRadius: 14,
          };
        } else if (liveStatus === 'completed') {
          style = {
            ...style,
            boxShadow: '0 0 0 2px #34d399',
            borderRadius: 14,
          };
        } else if (liveStatus === 'skipped') {
          style = { ...style, opacity: 0.45 };
        }
        return style === node.style ? node : { ...node, style };
      }),
    [nodes, invalidNodeIds, dagNodeStatuses],
  );

  const handleValidateGraph = async () => {
    setTestingGraph(true);
    setValidationError(null);
    setInvalidNodeIds([]);

    if (nodes.length === 0) {
      setTestingGraph(false);
      showToast('Canvas is empty. Spawn nodes from the bottom dock first.');
      return;
    }

    try {
      const res = await securityApi.validateCanvas({ nodes, edges });
      if (res.valid) {
        await securityApi.saveCanvas({ nodes, edges }).catch(() => undefined);
        showToast(
          `DAG valid & saved (${res.executionOrder.length} executable nodes).`,
        );
      } else {
        setInvalidNodeIds(res.invalidNodeIds);
        setValidationError(res.error);
        showToast(`DAG Guardrail 422: ${res.error}`);
      }
    } catch {
      const triggers = nodes.filter((n) => n.data.kind === 'trigger');
      const unboundAgents = nodes.filter(
        (n) => n.data.kind === 'agent' && !n.data.workerId,
      );
      const issues: string[] = [];
      const badIds: string[] = [];
      if (triggers.length !== 1) issues.push('requires exactly 1 Trigger');
      if (unboundAgents.length > 0) {
        issues.push(`${unboundAgents.length} unbound Agent(s)`);
        badIds.push(...unboundAgents.map((n) => n.id));
      }
      setInvalidNodeIds(badIds);
      if (issues.length === 0) {
        showToast(`Local check passed: ${nodes.length} nodes, ${edges.length} edges.`);
      } else {
        setValidationError(issues.join(', '));
        showToast(`Validation: ${issues.join(', ')}.`);
      }
    } finally {
      setTestingGraph(false);
    }
  };

  const handleResetCoreBlueprint = async () => {
    setInvalidNodeIds([]);
    setValidationError(null);
    try {
      const res = await securityApi.resetCanvas();
      setCanvasGraph(
        res.nodes as WorkforceNodeType[],
        res.edges as WorkforceEdge[],
      );
      setSelectedNodeId(null);
      showToast('Reset to AntFlow Core Blueprint (4 Workers)');
    } catch {
      resetCanvasGraph();
      setSelectedNodeId(null);
      showToast('Canvas reset locally');
    }
  };

  return (
    <div ref={wrapperRef} className="relative h-full w-full overflow-hidden bg-[#09090b]">
      <ReactFlow
        nodes={styledNodes}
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

      {validationError && (
        <div className="absolute left-1/2 top-14 z-20 -translate-x-1/2 rounded-xl border border-red-500/50 bg-[#2a1218]/95 px-4 py-2 text-xs font-medium text-red-200 shadow-2xl">
          DAG Validation (422): {validationError}
        </div>
      )}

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
      <div className="absolute right-3 top-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-end gap-2.5 sm:right-4 sm:top-4">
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
          onClick={() => void handleResetCoreBlueprint()}
          title="Reset to AntFlow Core Blueprint"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#3a2832] bg-[#1a131a]/90 px-2.5 py-1.5 text-xs font-medium text-[#fca5a5] transition-colors hover:border-[#f87171]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Blueprint
        </button>
        <button
          type="button"
          onClick={() => void handleValidateGraph()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3 py-1.5 text-xs font-semibold text-[#0a1020] shadow-lg transition-colors hover:bg-[#fb923c]"
        >
          <Play className="h-3.5 w-3.5" />
          {testingGraph ? 'Validating…' : 'Save & Validate DAG'}
        </button>
        <button
          type="button"
          onClick={() => setAuditModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#4d84ff] bg-[#1b2e4f] px-3 py-1.5 text-xs font-semibold text-[#edf3ff] shadow-lg transition-colors hover:bg-[#243c66]"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-[#5a8dee]" />
          Run Audit
        </button>
      </div>

      <NewSecurityAuditModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
      />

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
