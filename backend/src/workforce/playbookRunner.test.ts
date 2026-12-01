import { describe, expect, it } from 'vitest';
import { ValidationError } from '../core/errors';
import type { SecurityCodeGraph } from '../engine/code-graph/types';
import { evaluateAppliesWhen, expandMatrix } from './playbookRunner';

const graph: SecurityCodeGraph = {
  artifact: {} as SecurityCodeGraph['artifact'],
  externalCalls: [],
  nodes: [
    {
      id: 'route_withdraw',
      label: 'POST /wallets/:id/withdraw',
      kind: 'entry_http',
      sourceFile: 'src/routes/wallets.ts',
      line: 10,
      metadata: { routePath: '/wallets/:id/withdraw', httpMethod: 'POST' },
    },
    {
      id: 'route_health',
      label: 'GET /health',
      kind: 'entry_http',
      sourceFile: 'src/routes/health.ts',
      line: 1,
      metadata: { routePath: '/health', httpMethod: 'GET' },
    },
  ],
  edges: [{ source: 'route_withdraw', target: 'mw_requireAuth', relation: 'guarded_by', confidence: 'EXTRACTED' }],
};

describe('evaluateAppliesWhen — api1-bola graph query', () => {
  it('matches a guarded route with an id-like path param', () => {
    const matched = evaluateAppliesWhen(graph, 'entry_http where path has id-like param and guards non-empty');
    expect(matched.map((n) => n.id)).toEqual(['route_withdraw']);
  });

  it('excludes a route with no id-like param even if guarded', () => {
    const matched = evaluateAppliesWhen(graph, 'entry_http where path has id-like param');
    expect(matched.map((n) => n.id)).toEqual(['route_withdraw']);
  });

  it('throws on an unknown predicate instead of silently matching nothing', () => {
    expect(() => evaluateAppliesWhen(graph, 'entry_http where some unknown predicate')).toThrow(ValidationError);
  });
});

describe('expandMatrix', () => {
  it('expands <applies_when> into one value per matched node, crossed with literal dimensions', () => {
    const matched = evaluateAppliesWhen(graph, 'entry_http where path has id-like param and guards non-empty');
    const cells = expandMatrix(
      [
        { name: 'route', values: '<applies_when>' },
        { name: 'principal', values: ['owner', 'other_user'] },
      ],
      matched,
    );
    expect(cells).toEqual([
      { route: 'POST /wallets/:id/withdraw', principal: 'owner' },
      { route: 'POST /wallets/:id/withdraw', principal: 'other_user' },
    ]);
  });

  it('throws when <applies_when> is used but no nodes matched', () => {
    expect(() => expandMatrix([{ name: 'route', values: '<applies_when>' }], [])).toThrow(ValidationError);
  });
});

describe('evaluateAppliesWhen — api6-flow-race graph query', () => {
  const raceGraph: SecurityCodeGraph = {
    ...graph,
    edges: [
      ...graph.edges,
      { source: 'route_withdraw', target: 'fn_debit', relation: 'calls', confidence: 'EXTRACTED' },
      { source: 'fn_debit', target: 'store_wallets', relation: 'writes_state', confidence: 'EXTRACTED' },
      { source: 'route_health', target: 'fn_ping', relation: 'calls', confidence: 'EXTRACTED' },
    ],
  };

  it('matches only a mutating route whose call chain reaches a state write', () => {
    const matched = evaluateAppliesWhen(raceGraph, 'entry_http where method is mutating and reaches state write and guards non-empty');
    expect(matched.map((n) => n.id)).toEqual(['route_withdraw']);
  });

  it('does not match when the state write is not reachable through calls', () => {
    expect(evaluateAppliesWhen(graph, 'entry_http where reaches state write')).toEqual([]);
  });
});

describe('evaluateAppliesWhen — verify playbooks are scoped to the incident path', () => {
  const advisoryPath = { entrypoint: 'POST /wallets/:id/withdraw', guards: [], callSite: 'src/x.ts:3', filesInPath: [] };

  it('matches only the route the advisory exposure report names', () => {
    const matched = evaluateAppliesWhen(graph, 'entry_http where on advisory path', {
      incidentPaths: { kind: 'advisory', paths: [advisoryPath] },
    });
    expect(matched.map((n) => n.id)).toEqual(['route_withdraw']);
  });

  it('never matches without incident context or for the other incident kind', () => {
    expect(evaluateAppliesWhen(graph, 'entry_http where on advisory path')).toEqual([]);
    expect(
      evaluateAppliesWhen(graph, 'entry_http where on hypothesis path', {
        incidentPaths: { kind: 'advisory', paths: [advisoryPath] },
      }),
    ).toEqual([]);
  });
});
