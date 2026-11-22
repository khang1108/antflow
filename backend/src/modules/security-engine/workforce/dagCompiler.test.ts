import { describe, expect, it } from 'vitest';
import {
  DAG_LIMITS,
  compileDagSnapshot,
  validateDag,
  type DagCompilerEdge,
  type DagCompilerNode,
} from './dagCompiler';

const ACTIVE_WORKERS = new Set(['worker_recon', 'worker_redteam', 'worker_patch', 'worker_gate']);

function minimalValidDag(): { nodes: DagCompilerNode[]; edges: DagCompilerEdge[] } {
  const nodes: DagCompilerNode[] = [
    { id: 'trigger_1', kind: 'trigger', title: 'On Audit Start' },
    { id: 'agent_recon', kind: 'agent', title: 'Recon & Threat Modeler', workerId: 'worker_recon' },
    { id: 'tool_oracle', kind: 'tool', title: 'Dual Execution Oracle', toolKind: 'dual_oracle' },
    {
      id: 'cond_gate',
      kind: 'condition',
      title: 'Human Approval Gate',
      predicateKey: 'human_approval_gate',
    },
    { id: 'tool_pr', kind: 'tool', title: 'GitHub Draft PR Publisher', toolKind: 'github_draft_pr' },
  ];
  const edges: DagCompilerEdge[] = [
    { source: 'trigger_1', target: 'agent_recon' },
    { source: 'agent_recon', target: 'tool_oracle' },
    { source: 'tool_oracle', target: 'cond_gate' },
    { source: 'cond_gate', target: 'tool_pr' },
  ];
  return { nodes, edges };
}

describe('dagCompiler', () => {
  it('allows a remediation policy gate but still rejects oracle and gate bypasses', () => {
    const { nodes, edges } = minimalValidDag();
    const policyNodes = nodes.map(node => node.id === 'cond_gate' ? { ...node, predicateKey: 'remediation_policy_gate' as const } : node);
    expect(validateDag(policyNodes, edges, ACTIVE_WORKERS).valid).toBe(true);
    expect(validateDag(policyNodes, [...edges, { source: 'trigger_1', target: 'tool_pr' }], ACTIVE_WORKERS).valid).toBe(false);
    const noOracle = policyNodes.filter(node => node.id !== 'tool_oracle');
    const noOracleEdges = edges.filter(edge => edge.source !== 'tool_oracle' && edge.target !== 'tool_oracle');
    expect(validateDag(noOracle, [...noOracleEdges, { source: 'agent_recon', target: 'cond_gate' }], ACTIVE_WORKERS).valid).toBe(false);
  });
  it('accepts a valid DAG and returns a deterministic execution order', () => {
    const { nodes, edges } = minimalValidDag();
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.executionOrder).toEqual([
        'trigger_1',
        'agent_recon',
        'tool_oracle',
        'cond_gate',
        'tool_pr',
      ]);
    }
  });

  it('rejects a cycle via Kahn topological sort (guardrail 1)', () => {
    const { nodes, edges } = minimalValidDag();
    edges.push({ source: 'tool_pr', target: 'agent_recon' });
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toMatch(/cycle/i);
      expect(result.invalidNodeIds.length).toBeGreaterThan(0);
    }
  });

  it('rejects more than 1 trigger node (guardrail 2a)', () => {
    const { nodes, edges } = minimalValidDag();
    nodes.push({ id: 'trigger_2', kind: 'trigger', title: 'Second trigger' });
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toMatch(/exactly 1 trigger/i);
    }
  });

  it('rejects zero trigger nodes (guardrail 2a)', () => {
    const { nodes, edges } = minimalValidDag();
    const withoutTrigger = nodes.filter((node) => node.kind !== 'trigger');
    const prunedEdges = edges.filter((edge) => edge.source !== 'trigger_1');
    const result = validateDag(withoutTrigger, prunedEdges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toMatch(/exactly 1 trigger/i);
    }
  });

  it('rejects more than DAG_LIMITS.MAX_EXECUTABLE_NODES executable nodes (guardrail 2b)', () => {
    const { nodes, edges } = minimalValidDag();
    for (let i = 0; i < DAG_LIMITS.MAX_EXECUTABLE_NODES; i += 1) {
      nodes.push({ id: `note_${i}`, kind: 'agent', title: `Extra agent ${i}`, workerId: 'worker_recon' });
    }
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toMatch(/executable nodes/i);
    }
  });

  it('allows unlimited note nodes since they are not executable', () => {
    const { nodes, edges } = minimalValidDag();
    for (let i = 0; i < 20; i += 1) {
      nodes.push({ id: `note_${i}`, kind: 'note', title: `Annotation ${i}` });
    }
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(true);
  });

  it('rejects a fan-out of more than DAG_LIMITS.MAX_PARALLEL_BRANCHES (guardrail 2c)', () => {
    const { nodes, edges } = minimalValidDag();
    for (let i = 0; i < DAG_LIMITS.MAX_PARALLEL_BRANCHES + 1; i += 1) {
      nodes.push({ id: `branch_${i}`, kind: 'tool', title: `Branch ${i}`, toolKind: 'tt77_report' });
      edges.push({ source: 'agent_recon', target: `branch_${i}` });
    }
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toMatch(/parallel branches/i);
      expect(result.invalidNodeIds).toContain('agent_recon');
    }
  });

  it('rejects an agent node bound to a worker that is draft/not active (guardrail 3)', () => {
    const { nodes, edges } = minimalValidDag();
    nodes.push({
      id: 'agent_draft',
      kind: 'agent',
      title: 'Unqualified custom worker',
      workerId: 'worker_still_draft',
    });
    edges.push({ source: 'agent_recon', target: 'agent_draft' });
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toMatch(/active/i);
      expect(result.invalidNodeIds).toContain('agent_draft');
    }
  });

  it('rejects an agent node with no workerId at all (guardrail 3)', () => {
    const { nodes, edges } = minimalValidDag();
    nodes.push({ id: 'agent_unbound', kind: 'agent', title: 'Unbound agent' });
    edges.push({ source: 'agent_recon', target: 'agent_unbound' });
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.invalidNodeIds).toContain('agent_unbound');
    }
  });

  it('rejects a path to GitHub Draft PR Publisher missing the human_approval_gate (guardrail 4)', () => {
    const { nodes, edges } = minimalValidDag();
    const withoutGate = nodes.filter((node) => node.id !== 'cond_gate');
    const rewiredEdges = edges
      .filter((edge) => edge.source !== 'cond_gate' && edge.target !== 'cond_gate')
      .concat({ source: 'tool_oracle', target: 'tool_pr' });
    const result = validateDag(withoutGate, rewiredEdges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toMatch(/human_approval_gate/i);
      expect(result.invalidNodeIds).toContain('tool_pr');
    }
  });

  it('rejects a path to GitHub Draft PR Publisher missing the Dual Execution Oracle (guardrail 4)', () => {
    const { nodes, edges } = minimalValidDag();
    const withoutOracle = nodes.filter((node) => node.id !== 'tool_oracle');
    const rewiredEdges = edges
      .filter((edge) => edge.source !== 'tool_oracle' && edge.target !== 'tool_oracle')
      .concat({ source: 'agent_recon', target: 'cond_gate' });
    const result = validateDag(withoutOracle, rewiredEdges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.invalidNodeIds).toContain('tool_pr');
    }
  });

  it('allows a GitHub Draft PR node reached through a different, gated branch', () => {
    const { nodes, edges } = minimalValidDag();
    nodes.push({ id: 'tool_pr_2', kind: 'tool', title: 'Second PR publisher', toolKind: 'github_draft_pr' });
    edges.push({ source: 'cond_gate', target: 'tool_pr_2' });
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(true);
  });

  it('rejects a DAG where a bypass edge reaches GitHub Draft PR Publisher without passing Dual Oracle and approval gate', () => {
    const { nodes, edges } = minimalValidDag();
    // Parallel bypass straight from agent_recon to tool_pr alongside the gated branch.
    edges.push({ source: 'agent_recon', target: 'tool_pr' });
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.invalidNodeIds).toContain('tool_pr');
    }
  });

  it('rejects duplicate node ids', () => {
    const { nodes, edges } = minimalValidDag();
    nodes.push({ id: 'trigger_1', kind: 'note', title: 'Duplicate id' });
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error).toMatch(/duplicate/i);
    }
  });

  it('rejects an edge referencing an unknown node id', () => {
    const { nodes, edges } = minimalValidDag();
    edges.push({ source: 'tool_pr', target: 'ghost_node' });
    const result = validateDag(nodes, edges, ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.invalidNodeIds).toContain('ghost_node');
    }
  });

  it('rejects an empty graph', () => {
    const result = validateDag([], [], ACTIVE_WORKERS);
    expect(result.valid).toBe(false);
  });

  describe('compileDagSnapshot', () => {
    it('freezes a valid DAG into an immutable CompiledDagSnapshot (guardrail 5)', () => {
      const { nodes, edges } = minimalValidDag();
      const result = compileDagSnapshot(nodes, edges, {
        graphVersion: 3,
        isCoreBlueprint: true,
        activeWorkerIds: ACTIVE_WORKERS,
      });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.snapshot.snapshotVersion).toBe('1.0');
        expect(result.snapshot.graphVersion).toBe(3);
        expect(result.snapshot.isCoreBlueprint).toBe(true);
        expect(result.snapshot.executionOrder[0]).toBe('trigger_1');
        expect(Object.isFrozen(result.snapshot)).toBe(true);
      }
    });

    it('propagates validation failures instead of compiling a snapshot', () => {
      const { nodes, edges } = minimalValidDag();
      edges.push({ source: 'tool_pr', target: 'agent_recon' });
      const result = compileDagSnapshot(nodes, edges, {
        graphVersion: 1,
        isCoreBlueprint: false,
        activeWorkerIds: ACTIVE_WORKERS,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toMatch(/cycle/i);
      }
    });
  });
});
