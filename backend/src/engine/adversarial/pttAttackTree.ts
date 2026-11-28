import type { SecurityCodeGraph } from '../code-graph/types';
import type { VulnClass } from '../contracts/incident';
import { subjectReachablePaths, subjectVulnClass, type ExploitSubject } from './exploitSubject';

export type PttNodeStatus = 'untested' | 'in_progress' | 'confirmed' | 'failed' | 'blocked';
export type PttLane =
  | 'http_routes'
  | 'auth_rbac'
  | 'state_race'
  | 'ssrf_io'
  | 'prompt_injection'
  | 'files_archive'
  | 'other';

export interface PttNode {
  id: string;
  parentId: string | null;
  lane: PttLane;
  label: string;
  endpoint?: string;
  status: PttNodeStatus;
  evidence?: string;
  children: string[];
  depth: number;
}

export interface SurfaceAttackTree {
  subjectId: string;
  rootId: string;
  nodes: Record<string, PttNode>;
  updatedAt: string;
}

export type PttMutation =
  | { op: 'update_leaf'; nodeId: string; status: PttNodeStatus; evidence?: string }
  | {
      op: 'add_child';
      parentId: string;
      label: string;
      lane?: PttLane;
      endpoint?: string;
      status?: PttNodeStatus;
      evidence?: string;
    };

export interface PttTask {
  nodeId: string;
  lane: PttLane;
  label: string;
  endpoint?: string;
  depth: number;
}

export class LeafOnlyViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LeafOnlyViolationError';
  }
}

const LANE_LABELS: Record<PttLane, string> = {
  http_routes: 'HTTP Routes',
  auth_rbac: 'Auth & RBAC',
  state_race: 'State & Race Conditions',
  ssrf_io: 'SSRF & Outbound I/O',
  prompt_injection: 'Prompt & AI Injection',
  files_archive: 'Files & Archives',
  other: 'Other Surfaces',
};

function inferLane(text: string, vulnClass: VulnClass, sinkCategory?: string): PttLane {
  if (
    sinkCategory?.includes('HTTP_OUTBOUND') ||
    /\b(?:fetch|webhook|ssrf|url|callback|redirect|preview)\b/i.test(text)
  ) {
    return 'ssrf_io';
  }
  if (/\b(?:race|transfer|withdraw|balance|ledger|saga|wallet|lock)\b/i.test(text)) {
    return 'state_race';
  }
  if (/\b(?:prompt|llm|ai|bill|split|chat|rag)\b/i.test(text)) {
    return 'prompt_injection';
  }
  if (/\b(?:file|zip|upload|download|archive|path|tar|traversal)\b/i.test(text)) {
    return 'files_archive';
  }
  if (/\b(?:auth|rbac|account|tenant|role|admin|login|session|token|jwt|oauth|permission|bola|idor)\b/i.test(text)) {
    return 'auth_rbac';
  }
  switch (vulnClass) {
    case 'auth_bypass':
      return 'auth_rbac';
    case 'ssrf':
      return 'ssrf_io';
    case 'path_traversal':
      return 'files_archive';
    case 'prototype_pollution':
    case 'injection':
    case 'rce':
      return 'http_routes';
    default:
      return 'other';
  }
}

interface SeedLeaf {
  lane: PttLane;
  label: string;
  endpoint?: string;
}

function cloneNodes(nodes: Record<string, PttNode>): Record<string, PttNode> {
  const copy: Record<string, PttNode> = {};
  for (const [id, node] of Object.entries(nodes)) {
    copy[id] = { ...node, children: [...node.children] };
  }
  return copy;
}

export function createSurfaceAttackTree(input: {
  subject: ExploitSubject;
  codeGraph?: SecurityCodeGraph | null;
}): SurfaceAttackTree {
  const { subject, codeGraph } = input;
  const subjectId = subject.kind === 'hypothesis' ? subject.hypothesis.id : subject.digest.advisoryId;
  const vulnClass = subjectVulnClass(subject);
  const rootId = 'root';

  const candidates: SeedLeaf[] = [];
  const seen = new Set<string>();
  const addCandidate = (leaf: SeedLeaf) => {
    const key = `${leaf.lane}::${leaf.endpoint ?? leaf.label}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(leaf);
  };

  if (subject.kind === 'hypothesis') {
    for (const ep of subject.hypothesis.entrypoints) {
      addCandidate({
        lane: inferLane(`${ep.methodOrAction} ${subject.hypothesis.attackVector}`, vulnClass),
        label: `Test ${ep.methodOrAction}`,
        endpoint: ep.methodOrAction,
      });
    }
  }

  for (const rp of subjectReachablePaths(subject)) {
    addCandidate({
      lane: inferLane(rp.entrypoint, vulnClass),
      label: `Test ${rp.entrypoint}`,
      endpoint: rp.entrypoint,
    });
  }

  if (codeGraph) {
    for (const ap of codeGraph.artifact.attackPaths) {
      addCandidate({
        lane: inferLane(`${ap.entrypoint} ${ap.sink}`, vulnClass, ap.sinkCategory),
        label: `Test ${ap.entrypoint} -> ${ap.sink}`,
        endpoint: ap.entrypoint,
      });
    }
    for (const contention of codeGraph.artifact.sharedStateContention) {
      for (const writer of contention.writers) {
        addCandidate({
          lane: 'state_race',
          label: `Race probe on ${contention.storeName} (${writer.entrypoint})`,
          endpoint: writer.entrypoint,
        });
      }
    }
  }

  if (candidates.length === 0) {
    addCandidate({
      lane: inferLane('', vulnClass),
      label: `Primary surface probe for ${subjectId}`,
    });
  }

  const nodes: Record<string, PttNode> = {
    [rootId]: {
      id: rootId,
      parentId: null,
      lane: 'other',
      label: `Attack Surface (${subjectId})`,
      status: 'in_progress',
      children: [],
      depth: 0,
    },
  };

  const laneLeafCounts = new Map<PttLane, number>();
  for (const candidate of candidates) {
    const laneId = `lane-${candidate.lane}`;
    if (!nodes[laneId]) {
      nodes[laneId] = {
        id: laneId,
        parentId: rootId,
        lane: candidate.lane,
        label: LANE_LABELS[candidate.lane],
        status: 'untested',
        children: [],
        depth: 1,
      };
      nodes[rootId]!.children.push(laneId);
    }
    const nextIdx = (laneLeafCounts.get(candidate.lane) ?? 0) + 1;
    laneLeafCounts.set(candidate.lane, nextIdx);
    const leafId = `leaf-${candidate.lane}-${nextIdx}`;
    nodes[leafId] = {
      id: leafId,
      parentId: laneId,
      lane: candidate.lane,
      label: candidate.label,
      ...(candidate.endpoint !== undefined ? { endpoint: candidate.endpoint } : {}),
      status: 'untested',
      children: [],
      depth: 2,
    };
    nodes[laneId]!.children.push(leafId);
  }

  return {
    subjectId,
    rootId,
    nodes,
    updatedAt: new Date().toISOString(),
  };
}

export function applyLeafOnlyUpdate(
  tree: SurfaceAttackTree,
  mutation: PttMutation,
): SurfaceAttackTree {
  const nodes = cloneNodes(tree.nodes);

  if (mutation.op === 'update_leaf') {
    const target = nodes[mutation.nodeId];
    if (!target) {
      throw new LeafOnlyViolationError(`Unknown PTT node '${mutation.nodeId}'`);
    }
    if (target.id === tree.rootId || target.children.length > 0) {
      throw new LeafOnlyViolationError(`Cannot update non-leaf PTT node '${mutation.nodeId}'`);
    }
    if (target.status === 'confirmed') {
      throw new LeafOnlyViolationError(`Cannot overwrite confirmed PTT node '${mutation.nodeId}'`);
    }
    nodes[mutation.nodeId] = {
      ...target,
      status: mutation.status,
      ...(mutation.evidence !== undefined ? { evidence: mutation.evidence } : {}),
    };
    return {
      ...tree,
      nodes,
      updatedAt: new Date().toISOString(),
    };
  }

  const parent = nodes[mutation.parentId];
  if (!parent) {
    throw new LeafOnlyViolationError(`Unknown parent PTT node '${mutation.parentId}'`);
  }
  let suffix = parent.children.length + 1;
  let childId = `${parent.id}-c${suffix}`;
  while (nodes[childId]) {
    suffix += 1;
    childId = `${parent.id}-c${suffix}`;
  }
  const endpoint = mutation.endpoint ?? parent.endpoint;
  nodes[childId] = {
    id: childId,
    parentId: parent.id,
    lane: mutation.lane ?? parent.lane,
    label: mutation.label,
    ...(endpoint !== undefined ? { endpoint } : {}),
    status: mutation.status ?? 'untested',
    ...(mutation.evidence !== undefined ? { evidence: mutation.evidence } : {}),
    children: [],
    depth: parent.depth + 1,
  };
  parent.children.push(childId);

  return {
    ...tree,
    nodes,
    updatedAt: new Date().toISOString(),
  };
}

function bfsOrderAndLanes(tree: SurfaceAttackTree): {
  orderedIds: string[];
  topLaneOf: Map<string, string>;
  laneAttempts: Map<string, number>;
} {
  const orderedIds: string[] = [];
  const topLaneOf = new Map<string, string>();
  const laneAttempts = new Map<string, number>();
  const visited = new Set<string>();
  const queue: Array<{ id: string; topLane: string | null }> = [{ id: tree.rootId, topLane: null }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.id)) continue;
    visited.add(current.id);
    const node = tree.nodes[current.id];
    if (!node) continue;
    orderedIds.push(node.id);
    const laneAncestor =
      current.topLane ?? (node.parentId === tree.rootId ? node.id : node.id !== tree.rootId ? node.id : null);
    if (laneAncestor) topLaneOf.set(node.id, laneAncestor);

    if (
      laneAncestor &&
      node.id !== tree.rootId &&
      node.children.length === 0 &&
      (node.status === 'failed' || node.status === 'confirmed' || node.status === 'blocked')
    ) {
      laneAttempts.set(laneAncestor, (laneAttempts.get(laneAncestor) ?? 0) + 1);
    }

    for (const childId of node.children) {
      queue.push({ id: childId, topLane: laneAncestor });
    }
  }

  return { orderedIds, topLaneOf, laneAttempts };
}

export function selectNextBreadthTask(tree: SurfaceAttackTree): PttTask | null {
  const { orderedIds, topLaneOf, laneAttempts } = bfsOrderAndLanes(tree);
  const bfsRank = new Map<string, number>();
  orderedIds.forEach((id, index) => bfsRank.set(id, index));

  const candidates: PttNode[] = [];
  for (const id of orderedIds) {
    const node = tree.nodes[id];
    if (!node || node.id === tree.rootId || node.children.length > 0) continue;
    if (node.status === 'untested' || node.status === 'in_progress') {
      candidates.push(node);
    }
  }
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const aStatusScore = a.status === 'untested' ? 0 : 1;
    const bStatusScore = b.status === 'untested' ? 0 : 1;
    if (aStatusScore !== bStatusScore) return aStatusScore - bStatusScore;

    if (a.depth !== b.depth) return a.depth - b.depth;

    const aLaneAttempts = laneAttempts.get(topLaneOf.get(a.id) ?? '') ?? 0;
    const bLaneAttempts = laneAttempts.get(topLaneOf.get(b.id) ?? '') ?? 0;
    if (aLaneAttempts !== bLaneAttempts) return aLaneAttempts - bLaneAttempts;

    const aParentFailed = a.parentId && tree.nodes[a.parentId]?.status === 'failed' ? 1 : 0;
    const bParentFailed = b.parentId && tree.nodes[b.parentId]?.status === 'failed' ? 1 : 0;
    if (aParentFailed !== bParentFailed) return aParentFailed - bParentFailed;

    return (bfsRank.get(a.id) ?? 0) - (bfsRank.get(b.id) ?? 0);
  });

  const best = candidates[0]!;
  return {
    nodeId: best.id,
    lane: best.lane,
    label: best.label,
    ...(best.endpoint !== undefined ? { endpoint: best.endpoint } : {}),
    depth: best.depth,
  };
}

export function renderPttPromptView(tree: SurfaceAttackTree, maxNodes = 24): string {
  const limit = Math.max(1, Math.floor(maxNodes));
  const { orderedIds } = bfsOrderAndLanes(tree);
  const nonRootIds = orderedIds.filter((id) => id !== tree.rootId);
  const shown = nonRootIds.slice(0, limit);

  const lines = [`PTT subject=${tree.subjectId} (${shown.length}/${nonRootIds.length} nodes)`];
  for (const id of shown) {
    const node = tree.nodes[id];
    if (!node) continue;
    const indent = '  '.repeat(Math.max(0, node.depth - 1));
    const ep = node.endpoint ? ` [${node.endpoint}]` : '';
    const ev = node.evidence ? ` :: ${node.evidence.slice(0, 80)}` : '';
    lines.push(`${indent}- ${node.id} [${node.lane}] (${node.status}) ${node.label}${ep}${ev}`);
  }
  return lines.join('\n');
}
