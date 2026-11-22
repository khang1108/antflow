import type {
  CompiledDagSnapshot,
  DagNodeKind,
  DagPredicateKey,
  DagToolKind,
} from '../contracts/types';

export interface DagCompilerNode {
  id: string;
  kind: DagNodeKind;
  title: string;
  workerId?: string;
  jdVersionId?: string;
  toolKind?: DagToolKind;
  predicateKey?: DagPredicateKey;
}

export interface DagCompilerEdge {
  source: string;
  target: string;
  label?: string;
}

/**
 * Structural bounds enforced at compile time (guardrail 2). The tool-step and
 * timeout bounds are execution-time limits for dagExecutor.ts (F12) — they are
 * exported here so both stages share one source of truth.
 */
export const DAG_LIMITS = {
  MAX_EXECUTABLE_NODES: 10,
  MAX_PARALLEL_BRANCHES: 3,
  MAX_TOOL_STEPS_PER_AGENT_NODE: 12,
  NODE_TIMEOUT_SECONDS: 180,
} as const;

export interface DagValidationSuccess {
  valid: true;
  executionOrder: string[];
}

export interface DagValidationFailure {
  valid: false;
  error: string;
  invalidNodeIds: string[];
}

export type DagValidationResult = DagValidationSuccess | DagValidationFailure;

function fail(error: string, invalidNodeIds: string[] = []): DagValidationFailure {
  return { valid: false, error, invalidNodeIds };
}

function kahnTopologicalSort(
  nodeIds: ReadonlySet<string>,
  edges: readonly DagCompilerEdge[],
): { acyclic: true; order: string[] } | { acyclic: false; remainingNodeIds: string[] } {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();
  for (const id of nodeIds) {
    inDegree.set(id, 0);
    adjacency.set(id, []);
  }
  for (const edge of edges) {
    adjacency.get(edge.source)?.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  // Sort ties so the result is deterministic across runs/tests.
  const queue = [...inDegree.entries()].filter(([, deg]) => deg === 0).map(([id]) => id).sort();

  const order: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    order.push(current);
    const unlocked: string[] = [];
    for (const target of adjacency.get(current) ?? []) {
      const nextDegree = (inDegree.get(target) ?? 0) - 1;
      inDegree.set(target, nextDegree);
      if (nextDegree === 0) unlocked.push(target);
    }
    unlocked.sort();
    queue.push(...unlocked);
  }

  if (order.length !== nodeIds.size) {
    const visited = new Set(order);
    const remainingNodeIds = [...nodeIds].filter((id) => !visited.has(id));
    return { acyclic: false, remainingNodeIds };
  }
  return { acyclic: true, order };
}

function collectAncestors(nodeId: string, reverseAdjacency: Map<string, string[]>): Set<string> {
  const visited = new Set<string>();
  const stack = [...(reverseAdjacency.get(nodeId) ?? [])];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (visited.has(current)) continue;
    visited.add(current);
    stack.push(...(reverseAdjacency.get(current) ?? []));
  }
  return visited;
}

function canReachWithout(
  startId: string,
  targetId: string,
  outgoing: ReadonlyMap<string, string[]>,
  blockedIds: ReadonlySet<string>,
): boolean {
  if (blockedIds.has(startId) || blockedIds.has(targetId)) {
    return false;
  }
  const visited = new Set<string>([startId]);
  const stack = [startId];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === targetId) return true;
    for (const next of outgoing.get(current) ?? []) {
      if (blockedIds.has(next) || visited.has(next)) continue;
      visited.add(next);
      stack.push(next);
    }
  }
  return false;
}

/**
 * Validates a Free-Form DAG against the 5 hard guardrails from
 * docs/momo_shieldops_spec.md §3.4 before it may be frozen into a
 * CompiledDagSnapshot (guardrails 1-4 here; guardrail 5 — freezing the
 * workflow_snapshot — is the caller's responsibility via compileDagSnapshot()).
 *
 * `activeWorkerIds` must already be scoped to the caller's orgId — this
 * function has no DB access by design, matching the rest of the engine's
 * 0-token deterministic layer.
 */
export function validateDag(
  nodes: readonly DagCompilerNode[],
  edges: readonly DagCompilerEdge[],
  activeWorkerIds: ReadonlySet<string>,
): DagValidationResult {
  if (nodes.length === 0) {
    return fail('DAG must contain at least one node');
  }

  const nodeIds = new Set(nodes.map((node) => node.id));
  if (nodeIds.size !== nodes.length) {
    return fail('DAG contains duplicate node ids');
  }

  const unknownEdgeNodeIds = new Set<string>();
  for (const edge of edges) {
    if (!nodeIds.has(edge.source)) unknownEdgeNodeIds.add(edge.source);
    if (!nodeIds.has(edge.target)) unknownEdgeNodeIds.add(edge.target);
  }
  if (unknownEdgeNodeIds.size > 0) {
    return fail('Edge references a node id that is not in the graph', [...unknownEdgeNodeIds]);
  }

  // Guardrail 2a: exactly 1 trigger node.
  const triggerNodes = nodes.filter((node) => node.kind === 'trigger');
  if (triggerNodes.length !== 1) {
    return fail(
      `DAG must have exactly 1 trigger node (found ${triggerNodes.length})`,
      triggerNodes.map((node) => node.id),
    );
  }

  // Guardrail 2b: max executable nodes — 'note' nodes are annotations only.
  const executableNodes = nodes.filter((node) => node.kind !== 'note');
  if (executableNodes.length > DAG_LIMITS.MAX_EXECUTABLE_NODES) {
    return fail(
      `DAG exceeds the maximum of ${DAG_LIMITS.MAX_EXECUTABLE_NODES} executable nodes (found ${executableNodes.length})`,
      executableNodes.map((node) => node.id),
    );
  }

  // Guardrail 2c: max parallel branches — fan-out from any single node.
  const outgoing = new Map<string, string[]>();
  for (const edge of edges) {
    const targets = outgoing.get(edge.source) ?? [];
    targets.push(edge.target);
    outgoing.set(edge.source, targets);
  }
  for (const [sourceId, targets] of outgoing) {
    if (targets.length > DAG_LIMITS.MAX_PARALLEL_BRANCHES) {
      return fail(
        `Node '${sourceId}' fans out into ${targets.length} parallel branches, exceeding the max of ${DAG_LIMITS.MAX_PARALLEL_BRANCHES}`,
        [sourceId],
      );
    }
  }

  // Guardrail 3: every agent node must be bound to a Worker active in this org.
  const unboundAgentIds = nodes
    .filter((node) => node.kind === 'agent')
    .filter((node) => !node.workerId || !activeWorkerIds.has(node.workerId))
    .map((node) => node.id);
  if (unboundAgentIds.length > 0) {
    return fail(
      'Every agent node must be bound to a Worker that is active in this organization',
      unboundAgentIds,
    );
  }

  // Guardrail 1: Kahn topological sort — reject any cycle.
  const topo = kahnTopologicalSort(nodeIds, edges);
  if (!topo.acyclic) {
    return fail(
      'DAG contains a cycle; the execution graph must be acyclic',
      topo.remainingNodeIds,
    );
  }

  // Guardrail 4: every path reaching a GitHub Draft PR Publisher tool node must
  // pass through a Dual Execution Oracle and either a human approval or remediation
  // policy condition. Runtime publisher eligibility remains mandatory.
  const reverseAdjacency = new Map<string, string[]>();
  for (const edge of edges) {
    const sources = reverseAdjacency.get(edge.target) ?? [];
    sources.push(edge.source);
    reverseAdjacency.set(edge.target, sources);
  }
  const triggerId = triggerNodes[0]!.id;
  const oracleIds = new Set(
    nodes.filter((node) => node.kind === 'tool' && node.toolKind === 'dual_oracle').map((node) => node.id),
  );
  const gateIds = new Set(
    nodes
      .filter((node) => node.kind === 'condition' && (node.predicateKey === 'human_approval_gate' || node.predicateKey === 'remediation_policy_gate'))
      .map((node) => node.id),
  );
  const prPublisherNodes = nodes.filter(
    (node) => node.kind === 'tool' && node.toolKind === 'github_draft_pr',
  );
  const missingGateNodeIds = prPublisherNodes
    .filter((prNode) => {
      const ancestors = collectAncestors(prNode.id, reverseAdjacency);
      const hasDualOracle = [...oracleIds].some((id) => ancestors.has(id));
      const hasApprovalGate = [...gateIds].some((id) => ancestors.has(id));
      const bypassesOracle = canReachWithout(triggerId, prNode.id, outgoing, oracleIds);
      const bypassesGate = canReachWithout(triggerId, prNode.id, outgoing, gateIds);
      return !hasDualOracle || !hasApprovalGate || bypassesOracle || bypassesGate;
    })
    .map((node) => node.id);
  if (missingGateNodeIds.length > 0) {
    return fail(
      'Every path to a GitHub Draft PR Publisher tool node must pass through both a Dual Execution Oracle and a human_approval_gate or remediation_policy_gate condition',
      missingGateNodeIds,
    );
  }

  return { valid: true, executionOrder: topo.order };
}

export interface CompileDagSnapshotOptions {
  graphVersion: number;
  isCoreBlueprint: boolean;
  activeWorkerIds: ReadonlySet<string>;
}

export type CompileDagSnapshotResult =
  | { ok: true; snapshot: CompiledDagSnapshot }
  | { ok: false; error: string; invalidNodeIds: string[] };

/**
 * Guardrail 5: freezes a validated DAG into an immutable CompiledDagSnapshot
 * (the `workflow_snapshot` artifact). The caller is responsible for persisting
 * this snapshot once a session starts running — it must not change mid-run.
 */
export function compileDagSnapshot(
  nodes: readonly DagCompilerNode[],
  edges: readonly DagCompilerEdge[],
  options: CompileDagSnapshotOptions,
): CompileDagSnapshotResult {
  const result = validateDag(nodes, edges, options.activeWorkerIds);
  if (!result.valid) {
    return { ok: false, error: result.error, invalidNodeIds: result.invalidNodeIds };
  }

  const snapshot: CompiledDagSnapshot = {
    snapshotVersion: '1.0',
    graphVersion: options.graphVersion,
    isCoreBlueprint: options.isCoreBlueprint,
    executionOrder: result.executionOrder,
    nodes: nodes.map((node) => ({ ...node })),
    edges: edges.map((edge) => ({ ...edge })),
  };
  return { ok: true, snapshot: Object.freeze(snapshot) };
}
