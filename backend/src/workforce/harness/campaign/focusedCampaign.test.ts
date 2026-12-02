import { describe, expect, it } from 'vitest';
import type { SecurityCodeGraph } from '../../../engine/code-graph/types';
import { routesFromOpenApi, withOpenApiEntrypoints } from '../../../engine/code-graph/openapiSurface';
import { loadAllPlaybookDefinitions } from '../definitions/playbooks';
import { FOCUS_FALLBACK_PLAYBOOK, selectFocusedPlaybooks } from './campaignRunner';

/**
 * Plan 6.10 / 6.11: a focused run executes the playbook chosen for the signal (never nothing), on
 * the observed route when the graph has it; a graph-less (T2) target gets its surface from OpenAPI.
 */
const playbooks = loadAllPlaybookDefinitions();
const emptyGraph: SecurityCodeGraph = { artifact: {} as SecurityCodeGraph['artifact'], externalCalls: [], nodes: [], edges: [] };
const route = (id: string, method: string, path: string) => ({
  id, label: `${method} ${path}`, kind: 'entry_http' as const, sourceFile: 'x', line: 1, metadata: { httpMethod: method, routePath: path },
});
const graph: SecurityCodeGraph = {
  ...emptyGraph,
  nodes: [route('a', 'GET', '/wallets/:id'), route('b', 'GET', '/orders/:id')],
  edges: [
    { source: 'a', target: 'mw', relation: 'guarded_by', confidence: 'EXTRACTED' },
    { source: 'b', target: 'mw', relation: 'guarded_by', confidence: 'EXTRACTED' },
  ],
};
const members = (g: SecurityCodeGraph) => [{ targetId: 't', codeGraph: g }];

describe('focused campaigns', () => {
  it('runs the focus playbook regardless of campaign_kinds, narrowed to the observed route', () => {
    expect(playbooks.get('api1-bola')!.frontmatter.campaign_kinds).not.toContain('runtime');
    const [bola, ...rest] = selectFocusedPlaybooks(playbooks, members(graph), { playbookIds: ['api1-bola'], routes: [{ method: 'GET', path: '/wallets/{walletId}' }] });
    expect(rest).toEqual([]);
    expect(bola!.playbook.frontmatter.id).toBe('api1-bola');
    expect(bola!.matchedRoutes).toEqual(['GET /wallets/:id']);
  });

  it('falls back to open-hunt instead of running nothing', () => {
    const onRoute = selectFocusedPlaybooks(playbooks, members(graph), { playbookIds: ['api6-flow-race'], routes: [{ method: 'GET', path: '/orders/:id' }] });
    expect(onRoute.map((e) => [e.playbook.frontmatter.id, e.matchedRoutes])).toEqual([[FOCUS_FALLBACK_PLAYBOOK, ['GET /orders/:id']]]);
    const graphless = selectFocusedPlaybooks(playbooks, members(emptyGraph), { playbookIds: ['api1-bola'] });
    expect(graphless.map((e) => [e.playbook.frontmatter.id, e.cells.length])).toEqual([[FOCUS_FALLBACK_PLAYBOOK, 0]]);
  });

  it('turns an OpenAPI document into entrypoints; only declared security becomes a guard', () => {
    const routes = routesFromOpenApi({
      security: [{ bearer: [] }],
      paths: {
        '/wallets/{id}': { get: {}, delete: { security: [] } },
        '/health': { get: { security: [] } },
        'not-a-path': { get: {} },
      },
    });
    expect(routes).toEqual([
      { method: 'GET', path: '/wallets/:id', secured: true },
      { method: 'DELETE', path: '/wallets/:id', secured: false },
      { method: 'GET', path: '/health', secured: false },
    ]);
    const g = withOpenApiEntrypoints(emptyGraph, { file: 'openapi.yaml', routes });
    expect(g.nodes.filter((n) => n.kind === 'entry_http')).toHaveLength(3);
    expect(g.edges.map((e) => [g.nodes.find((n) => n.id === e.source)!.label, e.confidence])).toEqual([['GET /wallets/:id', 'INFERRED']]);
    expect(g.nodes.some((n) => n.kind === 'state_store' || n.kind === 'sink')).toBe(false);
    const bola = selectFocusedPlaybooks(playbooks, members(g), { playbookIds: ['api1-bola'] });
    expect(bola.map((e) => e.matchedRoutes)).toEqual([['GET /wallets/:id']]);
  });
});
