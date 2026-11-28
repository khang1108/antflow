import { describe, expect, it } from 'vitest';
import type { SecurityCodeGraph } from '../code-graph/types';
import type { ExploitSubject } from './exploitSubject';
import {
  applyLeafOnlyUpdate,
  createSurfaceAttackTree,
  LeafOnlyViolationError,
  renderPttPromptView,
  selectNextBreadthTask,
  type SurfaceAttackTree,
} from './pttAttackTree';

const SUBJECT: ExploitSubject = {
  kind: 'hypothesis',
  vulnClass: 'auth_bypass',
  reachablePaths: [
    {
      entrypoint: 'GET /accounts/:id',
      guards: [],
      callSite: 'src/routes/accounts.ts:18',
      filesInPath: ['src/routes/accounts.ts'],
    },
  ],
  hypothesis: {
    id: 'hyp-bola-1',
    origin: 'recon',
    title: 'Missing tenant check on GET /accounts/:id',
    cweId: 'CWE-639',
    severity: 'HIGH',
    attackVector: 'Swap account id parameter without matching session owner',
    affectedFiles: ['src/routes/accounts.ts'],
    entrypoints: [
      { kind: 'http_route', methodOrAction: 'GET /accounts/:id', location: 'src/routes/accounts.ts:18' },
    ],
  },
};

const CODE_GRAPH: SecurityCodeGraph = {
  artifact: {
    targetId: 'finledger-pay',
    auditScope: 'full_service',
    stats: {
      files: 3,
      symbols: 8,
      entrypoints: 3,
      sinks: 2,
      attackPaths: 2,
      sharedStateContentions: 1,
    },
    godNodes: [{ id: 'n-ledger', label: 'ledgerStore', edges: 5 }],
    attackPaths: [
      {
        entrypoint: 'GET /accounts/:id',
        guards: [],
        sink: 'db.query',
        sinkCategory: 'SINK_DB_QUERY',
        sharedStateWith: [],
        filesInPath: ['src/routes/accounts.ts'],
      },
      {
        entrypoint: 'POST /fetch-preview',
        guards: ['requireAuth'],
        sink: 'fetch',
        sinkCategory: 'SINK_HTTP_OUTBOUND',
        sharedStateWith: [],
        filesInPath: ['src/routes/preview.ts'],
      },
    ],
    sharedStateContention: [
      {
        storeName: 'walletBalance',
        storeId: 'store-wallet',
        writers: [
          {
            entrypoint: 'POST /transfer',
            file: 'src/routes/transfer.ts',
            line: 44,
            hasAtomicLockHint: false,
          },
        ],
      },
    ],
    surprisingConnections: [],
    diffBlastRadiusFiles: [],
  },
  nodes: [],
  edges: [],
  externalCalls: [],
};

function makeLiteralTree(): SurfaceAttackTree {
  return {
    subjectId: 'hyp-bola-1',
    rootId: 'root',
    updatedAt: '2026-11-26T00:00:00.000Z',
    nodes: {
      root: {
        id: 'root',
        parentId: null,
        lane: 'other',
        label: 'Surface Root',
        status: 'in_progress',
        children: ['lane-auth', 'lane-ssrf'],
        depth: 0,
      },
      'lane-auth': {
        id: 'lane-auth',
        parentId: 'root',
        lane: 'auth_rbac',
        label: 'Auth & RBAC',
        status: 'in_progress',
        children: ['leaf-auth-1'],
        depth: 1,
      },
      'leaf-auth-1': {
        id: 'leaf-auth-1',
        parentId: 'lane-auth',
        lane: 'auth_rbac',
        label: 'Test GET /accounts/:id',
        endpoint: 'GET /accounts/:id',
        status: 'untested',
        children: [],
        depth: 2,
      },
      'lane-ssrf': {
        id: 'lane-ssrf',
        parentId: 'root',
        lane: 'ssrf_io',
        label: 'SSRF & I/O',
        status: 'untested',
        children: ['leaf-ssrf-1'],
        depth: 1,
      },
      'leaf-ssrf-1': {
        id: 'leaf-ssrf-1',
        parentId: 'lane-ssrf',
        lane: 'ssrf_io',
        label: 'Test POST /fetch-preview',
        endpoint: 'POST /fetch-preview',
        status: 'untested',
        children: [],
        depth: 2,
      },
    },
  };
}

describe('REQ-010 — PentestGPT SurfaceAttackTree (PTT) with leaf-only verification', () => {
  it('REQ_010_createSurfaceAttackTree_seeds_surface_lanes_and_untested_leaves_from_subject_and_graph', () => {
    const tree = createSurfaceAttackTree({ subject: SUBJECT, codeGraph: CODE_GRAPH });

    expect(tree.subjectId).toBe('hyp-bola-1');
    const root = tree.nodes[tree.rootId];
    expect(root).toBeDefined();
    expect(root?.depth).toBe(0);
    expect(root?.children.length).toBeGreaterThanOrEqual(2);

    const allNodes = Object.values(tree.nodes);
    const leaves = allNodes.filter((node) => node.children.length === 0 && node.id !== tree.rootId);
    expect(leaves.length).toBeGreaterThanOrEqual(2);
    for (const leaf of leaves) {
      expect(leaf.status).toBe('untested');
      expect(leaf.depth).toBeGreaterThanOrEqual(1);
    }
    expect(allNodes.some((node) => node.endpoint?.includes('/accounts/:id'))).toBe(true);
    expect(allNodes.some((node) => node.lane === 'state_race' || node.endpoint?.includes('/transfer'))).toBe(true);
  });

  it('REQ_010_applyLeafOnlyUpdate_updates_leaf_status_immutably_and_appends_child_leaves', () => {
    const initial = makeLiteralTree();

    const updated = applyLeafOnlyUpdate(initial, {
      op: 'update_leaf',
      nodeId: 'leaf-auth-1',
      status: 'failed',
      evidence: '403 Forbidden returned for cross-tenant id',
    });

    // Original tree must remain unmutated.
    expect(initial.nodes['leaf-auth-1']?.status).toBe('untested');
    expect(updated.nodes['leaf-auth-1']?.status).toBe('failed');
    expect(updated.nodes['leaf-auth-1']?.evidence).toContain('403 Forbidden');

    const expanded = applyLeafOnlyUpdate(updated, {
      op: 'add_child',
      parentId: 'leaf-auth-1',
      label: 'Header spoof X-Tenant-Id',
      endpoint: 'GET /accounts/:id',
    });

    const parent = expanded.nodes['leaf-auth-1'];
    expect(parent?.children).toHaveLength(1);
    const childId = parent!.children[0]!;
    expect(expanded.nodes[childId]).toMatchObject({
      parentId: 'leaf-auth-1',
      lane: 'auth_rbac',
      label: 'Header spoof X-Tenant-Id',
      status: 'untested',
      depth: 3,
      children: [],
    });
  });

  it('REQ_010_applyLeafOnlyUpdate_throws_LeafOnlyViolationError_on_non_leaf_or_confirmed_overwrite', () => {
    const base = makeLiteralTree();
    base.nodes['leaf-confirmed'] = {
      id: 'leaf-confirmed',
      parentId: 'lane-auth',
      lane: 'auth_rbac',
      label: 'Confirmed BOLA',
      endpoint: 'GET /accounts/2',
      status: 'confirmed',
      evidence: 'Returned bob IBAN',
      children: [],
      depth: 2,
    };
    base.nodes['lane-auth']!.children.push('leaf-confirmed');

    // Non-leaf node cannot be updated directly.
    expect(() =>
      applyLeafOnlyUpdate(base, { op: 'update_leaf', nodeId: 'lane-auth', status: 'failed' }),
    ).toThrow(LeafOnlyViolationError);

    // Root node cannot be updated directly.
    expect(() =>
      applyLeafOnlyUpdate(base, { op: 'update_leaf', nodeId: 'root', status: 'confirmed' }),
    ).toThrow(LeafOnlyViolationError);

    // Prior confirmed result cannot be overwritten.
    expect(() =>
      applyLeafOnlyUpdate(base, { op: 'update_leaf', nodeId: 'leaf-confirmed', status: 'failed' }),
    ).toThrow(LeafOnlyViolationError);

    // Unknown parent or node fails with LeafOnlyViolationError.
    expect(() =>
      applyLeafOnlyUpdate(base, { op: 'add_child', parentId: 'missing-node', label: 'orphan' }),
    ).toThrow(LeafOnlyViolationError);
  });

  it('REQ_010_selectNextBreadthTask_prioritizes_untested_sibling_lanes_before_deepening_failed_lane', () => {
    const tree: SurfaceAttackTree = {
      subjectId: 'hyp-bola-1',
      rootId: 'root',
      updatedAt: '2026-11-26T00:00:00.000Z',
      nodes: {
        root: {
          id: 'root',
          parentId: null,
          lane: 'other',
          label: 'Root',
          status: 'in_progress',
          children: ['lane-auth', 'lane-ssrf'],
          depth: 0,
        },
        'lane-auth': {
          id: 'lane-auth',
          parentId: 'root',
          lane: 'auth_rbac',
          label: 'Auth Lane',
          status: 'in_progress',
          children: ['leaf-auth-fail'],
          depth: 1,
        },
        'leaf-auth-fail': {
          id: 'leaf-auth-fail',
          parentId: 'lane-auth',
          lane: 'auth_rbac',
          label: 'Direct GET /accounts/2',
          endpoint: 'GET /accounts/2',
          status: 'failed',
          children: ['leaf-auth-deep'],
          depth: 2,
        },
        'leaf-auth-deep': {
          id: 'leaf-auth-deep',
          parentId: 'leaf-auth-fail',
          lane: 'auth_rbac',
          label: 'Deep follow-up under failed leaf',
          endpoint: 'GET /accounts/2',
          status: 'untested',
          children: [],
          depth: 3,
        },
        'lane-ssrf': {
          id: 'lane-ssrf',
          parentId: 'root',
          lane: 'ssrf_io',
          label: 'SSRF Lane',
          status: 'untested',
          children: ['leaf-ssrf-1'],
          depth: 1,
        },
        'leaf-ssrf-1': {
          id: 'leaf-ssrf-1',
          parentId: 'lane-ssrf',
          lane: 'ssrf_io',
          label: 'Probe POST /fetch-preview',
          endpoint: 'POST /fetch-preview',
          status: 'untested',
          children: [],
          depth: 2,
        },
      },
    };

    const next = selectNextBreadthTask(tree);
    expect(next).not.toBeNull();
    expect(next?.nodeId).toBe('leaf-ssrf-1');
    expect(next?.lane).toBe('ssrf_io');
    expect(next?.depth).toBe(2);

    // Once all leaves are terminal, returns null.
    const exhausted: SurfaceAttackTree = {
      ...tree,
      nodes: {
        ...tree.nodes,
        'leaf-auth-deep': { ...tree.nodes['leaf-auth-deep']!, status: 'failed' },
        'leaf-ssrf-1': { ...tree.nodes['leaf-ssrf-1']!, status: 'confirmed' },
      },
    };
    expect(selectNextBreadthTask(exhausted)).toBeNull();
  });

  it('REQ_010_renderPttPromptView_renders_bounded_structured_attack_tree_view', () => {
    const tree = makeLiteralTree();
    const view = renderPttPromptView(tree, 3);

    expect(typeof view).toBe('string');
    expect(view.length).toBeGreaterThan(0);
    expect(view).toContain('auth_rbac');
    expect(view).toContain('untested');
    // Max nodes cap should limit rendered lines/entries cleanly.
    const fullView = renderPttPromptView(tree, 50);
    expect(fullView.length).toBeGreaterThanOrEqual(view.length);
  });
});
