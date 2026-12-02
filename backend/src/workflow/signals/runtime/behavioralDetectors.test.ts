import { describe, expect, it } from 'vitest';
import type { SecurityCodeGraph } from '../../../engine/code-graph';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { detectAnomalies, type AnomalyWindow, type WindowEvent } from './anomalyHeuristics';
import {
  deriveRouteBehavioralHints,
  detectBehavioralAnomalies,
  type RouteBehavioralHints,
} from './behavioralDetectors';
import { buildRequestExcerpt, parseRequestExcerpt, sliceRequest } from '../../../shield/gateway/requestExcerpt';

const BASE_MS = Date.parse('2026-11-28T02:00:00.000Z');
const redactor = createSecretRedactor();
let eventSeq = 0;

interface MakeEventInput {
  method?: string;
  path: string;
  status?: number;
  principal?: string;
  query?: string;
  body?: string;
  headers?: Record<string, string>;
  atMs?: number;
}

function makeEvent(input: MakeEventInput): WindowEvent {
  eventSeq += 1;
  const offsetMs = input.atMs ?? eventSeq * 500;
  const raw = sliceRequest({
    query: input.query ?? '',
    contentType: 'application/json',
    body: Buffer.from(input.body ?? ''),
    authorization: input.principal ? `Bearer ${input.principal}` : undefined,
    headers: input.headers,
    clientIp: '10.0.0.15',
    salt: 'behavioral-test-salt',
  });
  return {
    id: `bev-${eventSeq}`,
    method: input.method ?? 'GET',
    path: input.path,
    status: input.status ?? 200,
    blockedByRuleId: null,
    occurredAt: new Date(BASE_MS + offsetMs).toISOString(),
    requestExcerpt: buildRequestExcerpt(raw, redactor),
  };
}

function makeWindow(
  events: readonly WindowEvent[],
  extra: Partial<AnomalyWindow> = {},
): AnomalyWindow {
  return {
    targetId: 'shop-svc',
    events,
    baseline: { requests: 500, errors5xx: 0 },
    invariants: [],
    ...extra,
  };
}

describe('Graph-Guided 2xx Behavioral Detectors (Flow C)', () => {
  describe('concurrency_race_burst', () => {
    it('detects 2 concurrent POST /orders/42/redeem arriving 40ms apart by one principal with invariants: []', () => {
      const e1 = makeEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'racer-1', atMs: 1_000 });
      const e2 = makeEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'racer-1', atMs: 1_040 });

      const clusters = detectAnomalies(makeWindow([e1, e2], { invariants: [] }));
      expect(clusters).toHaveLength(1);
      expect(clusters[0]).toMatchObject({
        key: 'shop-svc:concurrency_race_burst:/orders/:id/redeem',
        kind: 'concurrency_race_burst',
        path: '/orders/:id/redeem',
        method: 'POST',
        eventCount: 2,
      });
      expect(clusters[0]?.evidence).toMatchObject({
        raceBurstCount: 2,
        minInterArrivalMs: 40,
      });
      expect(clusters[0]?.evidence.behavioralSignals).toContain('sub_100ms_mutating_2xx_burst');
    });

    it('does not flag sequential POST /orders/42/redeem spaced 250ms apart', () => {
      const sequential = [0, 250, 500, 750].map((offset) =>
        makeEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'user-legit', atMs: 5_000 + offset }),
      );
      expect(detectAnomalies(makeWindow(sequential, { invariants: [] }))).toEqual([]);
    });

    it('correlates non-transactional state-writing routes via deriveRouteBehavioralHints(graph)', () => {
      const graph: SecurityCodeGraph = {
        artifact: {
          targetId: 'shop-svc',
          auditScope: 'full_service',
          stats: { files: 1, symbols: 1, entrypoints: 1, sinks: 1, attackPaths: 1, sharedStateContentions: 1 },
          godNodes: [],
          attackPaths: [
            {
              entrypoint: 'POST /orders/:id/redeem',
              sink: 'voucherStore.update',
              guards: [],
              sharedStateWith: [],
              filesInPath: ['src/routes/orders.ts'],
              sinkCategory: 'SINK_LEDGER_WRITE',
            },
          ],
          sharedStateContention: [
            {
              storeName: 'voucherStore',
              storeId: 'store_voucher',
              writers: [
                {
                  entrypoint: 'POST /orders/:id/redeem',
                  file: 'src/routes/orders.ts',
                  line: 18,
                  hasAtomicLockHint: false,
                },
              ],
            },
          ],
          surprisingConnections: [],
          diffBlastRadiusFiles: [],
        },
        nodes: [
          {
            id: 'entry_redeem',
            label: 'POST /orders/:id/redeem',
            kind: 'entry_http',
            sourceFile: 'src/routes/orders.ts',
            line: 18,
            metadata: { httpMethod: 'POST', routePath: '/orders/:id/redeem', hasAtomicLockHint: false },
          },
          {
            id: 'store_voucher',
            label: 'voucherStore',
            kind: 'state_store',
            sourceFile: 'src/routes/orders.ts',
            line: 4,
            metadata: { storeName: 'voucherStore' },
          },
        ],
        edges: [
          {
            source: 'entry_redeem',
            target: 'store_voucher',
            relation: 'writes_state',
            confidence: 'EXTRACTED',
          },
        ],
        externalCalls: [],
      };

      const graphHints = deriveRouteBehavioralHints(graph);
      expect(graphHints.routes).toContainEqual(
        expect.objectContaining({
          path: '/orders/:id/redeem',
          method: 'POST',
          writesState: true,
          transactional: false,
        }),
      );

      const burst = [
        makeEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'racer-1', atMs: 10_000 }),
        makeEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'racer-1', atMs: 10_040 }),
      ];
      const clusters = detectBehavioralAnomalies({ targetId: 'shop-svc', events: burst, graphHints });
      expect(clusters).toHaveLength(1);
      expect(clusters[0]?.evidence.unprotectedWriteInGraph).toBe(true);
      expect(clusters[0]?.evidence.behavioralSignals).toContain('unprotected_graph_write');
    });

    it('suppresses false-positive race bursts when attackPaths.txScoped proves the route is transactional', () => {
      const txGraph: SecurityCodeGraph = {
        artifact: {
          targetId: 'shop-svc',
          auditScope: 'full_service',
          stats: { files: 1, symbols: 2, entrypoints: 1, sinks: 1, attackPaths: 1, sharedStateContentions: 0 },
          godNodes: [],
          attackPaths: [
            {
              entrypoint: 'POST /wallets/:id/debit',
              sink: 'SINK_LEDGER_WRITE:ledgerStore.debit',
              guards: ['requireAuth'],
              sharedStateWith: [],
              filesInPath: ['src/routes/wallets.ts'],
              sinkCategory: 'SINK_LEDGER_WRITE',
              txScoped: true,
              ioEffects: ['DB_READ', 'DB_WRITE', 'TX_SCOPE'],
            },
          ],
          sharedStateContention: [],
          surprisingConnections: [],
          diffBlastRadiusFiles: [],
        },
        nodes: [
          {
            id: 'entry_debit',
            label: 'POST /wallets/:id/debit',
            kind: 'entry_http',
            sourceFile: 'src/routes/wallets.ts',
            line: 10,
            metadata: { httpMethod: 'POST', routePath: '/wallets/:id/debit' },
          },
          {
            id: 'fn_debit',
            label: 'debit()',
            kind: 'function',
            sourceFile: 'src/store/ledgerStore.ts',
            line: 25,
            metadata: { txScoped: true, ioEffects: ['DB_WRITE', 'TX_SCOPE'] },
          },
          {
            id: 'store_ledger',
            label: 'ledgerStore',
            kind: 'state_store',
            sourceFile: 'src/store/ledgerStore.ts',
            line: 5,
            metadata: { storeName: 'ledgerStore' },
          },
        ],
        edges: [
          {
            source: 'entry_debit',
            target: 'fn_debit',
            relation: 'calls',
            confidence: 'EXTRACTED',
            location: 'src/routes/wallets.ts:12',
          },
          {
            source: 'entry_debit',
            target: 'store_ledger',
            relation: 'writes_state',
            confidence: 'EXTRACTED',
            location: 'src/routes/wallets.ts:12',
          },
        ],
        externalCalls: [],
      };

      const graphHints = deriveRouteBehavioralHints(txGraph);
      expect(graphHints.routes).toContainEqual(
        expect.objectContaining({
          path: '/wallets/:id/debit',
          method: 'POST',
          writesState: true,
          transactional: true,
        }),
      );

      const txBurst = [
        makeEvent({ method: 'POST', path: '/wallets/w1/debit', principal: 'user-1', atMs: 12_000 }),
        makeEvent({ method: 'POST', path: '/wallets/w1/debit', principal: 'user-1', atMs: 12_020 }),
      ];
      expect(detectBehavioralAnomalies({ targetId: 'shop-svc', events: txBurst, graphHints })).toEqual([]);
    });
  });

  describe('schema_payload_drift', () => {
    it('detects 200 OK negative numeric boundary abuse against positive baseline and DTO positiveOnly hints', () => {
      const baselineEvents = [
        makeEvent({ method: 'POST', path: '/cart/items', principal: 'buyer-1', body: '{"quantity":2}', atMs: -20_000 }),
        makeEvent({ method: 'POST', path: '/cart/items', principal: 'buyer-2', body: '{"quantity":3}', atMs: -15_000 }),
      ];
      const negativeAttack = makeEvent({
        method: 'POST',
        path: '/cart/items',
        principal: 'mallory',
        body: '{"quantity":-5}',
        atMs: 20_000,
      });

      const fromBaseline = detectBehavioralAnomalies({
        targetId: 'shop-svc',
        baselineEvents,
        events: [negativeAttack],
      });
      expect(fromBaseline).toHaveLength(1);
      expect(fromBaseline[0]?.kind).toBe('schema_payload_drift');
      expect(fromBaseline[0]?.evidence.driftFields).toContain('quantity');
      expect(fromBaseline[0]?.evidence.behavioralSignals).toContain('numeric_boundary_abuse');

      const dtoHints: RouteBehavioralHints = {
        routes: [
          {
            path: '/cart/items',
            method: 'POST',
            writesState: true,
            dtoFields: [{ name: 'quantity', expectedType: 'number', positiveOnly: true }],
          },
        ],
      };
      const fromDto = detectBehavioralAnomalies({
        targetId: 'shop-svc',
        events: [negativeAttack],
        graphHints: dtoHints,
      });
      expect(fromDto).toHaveLength(1);
      expect(fromDto[0]?.evidence.driftFields).toContain('quantity');
      expect(fromDto[0]?.evidence.behavioralSignals).toContain('numeric_boundary_abuse');
    });

    it('detects 200 OK operator and prototype key injection with zero baseline', () => {
      const operatorInject = makeEvent({
        method: 'POST',
        path: '/users/search',
        principal: 'mallory',
        body: '{"filter":{"$ne":null}}',
        atMs: 30_000,
      });
      const protoInject = makeEvent({
        method: 'PATCH',
        path: '/users/preferences',
        principal: 'mallory',
        body: '{"__proto__":{"isPremium":true}}',
        atMs: 31_000,
      });

      const clusters = detectBehavioralAnomalies({
        targetId: 'shop-svc',
        events: [operatorInject, protoInject],
      });
      expect(clusters).toHaveLength(2);
      for (const cluster of clusters) {
        expect(cluster.kind).toBe('schema_payload_drift');
        expect(cluster.evidence.behavioralSignals).toContain('prototype_or_operator_injection');
      }
      const byPath = new Map(clusters.map((c) => [c.path, c]));
      expect(byPath.get('/users/search')?.evidence.driftFields).toContain('$ne');
      expect(byPath.get('/users/preferences')?.evidence.driftFields).toContain('__proto__');
    });

    it('detects 200 OK scalar-to-object type confusion and mass-assignment privilege keys', () => {
      const baselineEvents = [
        makeEvent({ method: 'POST', path: '/payouts', principal: 'u1', body: '{"accountId":"acc-1"}', atMs: -30_000 }),
        makeEvent({ method: 'POST', path: '/payouts', principal: 'u2', body: '{"accountId":"acc-2"}', atMs: -25_000 }),
        makeEvent({ method: 'PATCH', path: '/profile', principal: 'u1', body: '{"displayName":"Alice"}', atMs: -20_000 }),
        makeEvent({ method: 'PATCH', path: '/profile', principal: 'u2', body: '{"displayName":"Carol"}', atMs: -15_000 }),
      ];
      const typeConfusion = makeEvent({
        method: 'POST',
        path: '/payouts',
        principal: 'mallory',
        body: '{"accountId":{"nested":"x"}}',
        atMs: 40_000,
      });
      const massAssign = makeEvent({
        method: 'PATCH',
        path: '/profile',
        principal: 'bob',
        body: '{"displayName":"Bob","isAdmin":true}',
        atMs: 41_000,
      });

      const clusters = detectBehavioralAnomalies({
        targetId: 'shop-svc',
        baselineEvents,
        events: [typeConfusion, massAssign],
      });
      const byPath = new Map(clusters.map((c) => [c.path, c]));

      const payoutCluster = byPath.get('/payouts');
      expect(payoutCluster?.evidence.behavioralSignals).toContain('scalar_type_confusion');
      expect(payoutCluster?.evidence.driftFields).toContain('accountId');

      const profileCluster = byPath.get('/profile');
      expect(profileCluster?.evidence.driftFields).toContain('isAdmin');
      expect(profileCluster?.evidence.behavioralSignals).toEqual(
        expect.arrayContaining(['undeclared_privilege_key', 'unbaselined_privilege_escalation']),
      );
    });
  });

  describe('bola_enumeration', () => {
    it('detects a single principal sweeping 8 distinct concrete IDs returning 200 OK', () => {
      const sweep = Array.from({ length: 8 }, (_, idx) =>
        makeEvent({
          method: 'GET',
          path: `/api/v2/workspaces/ws_${101 + idx}`,
          status: 200,
          principal: 'scraper-1',
          atMs: 50_000 + idx * 300,
        }),
      );
      const clusters = detectBehavioralAnomalies({ targetId: 'shop-svc', events: sweep });
      expect(clusters).toHaveLength(1);
      expect(clusters[0]).toMatchObject({
        kind: 'bola_enumeration',
        path: '/api/v2/workspaces/:id',
        eventCount: 8,
        evidence: { distinctTargets: 8, principals: 1 },
      });
      expect(clusters[0]?.evidence.behavioralSignals).toContain('high_cardinality_id_sweep');
    });

    it('detects PII-masked <num> mixed 200 + 404 sweeps', () => {
      const maskedSweep = [
        ...Array.from({ length: 4 }, (_, i) =>
          makeEvent({ method: 'GET', path: '/accounts/<num>', status: 200, principal: 'mallory', atMs: 60_000 + i * 300 }),
        ),
        ...Array.from({ length: 4 }, (_, i) =>
          makeEvent({ method: 'GET', path: '/accounts/<num>', status: 404, principal: 'mallory', atMs: 62_000 + i * 300 }),
        ),
      ];
      const clusters = detectBehavioralAnomalies({ targetId: 'shop-svc', events: maskedSweep });
      expect(clusters).toHaveLength(1);
      expect(clusters[0]?.kind).toBe('bola_enumeration');
      expect(clusters[0]?.path).toBe('/accounts/:id');
      expect(clusters[0]?.evidence.behavioralSignals).toContain('masked_id_2xx_404_sweep');
    });

    it('does not flag a legitimate principal reading their own single resource 10 times', () => {
      const repeatedOwn = [
        ...Array.from({ length: 10 }, (_, i) =>
          makeEvent({ method: 'GET', path: '/api/v2/workspaces/ws_101', status: 200, principal: 'alice', atMs: 70_000 + i * 300 }),
        ),
        ...Array.from({ length: 10 }, (_, i) =>
          makeEvent({ method: 'GET', path: '/accounts/<num>', status: 200, principal: 'alice', atMs: 75_000 + i * 300 }),
        ),
      ];
      expect(detectBehavioralAnomalies({ targetId: 'shop-svc', events: repeatedOwn })).toEqual([]);
    });
  });

  describe('trust_sequence_drift', () => {
    it('detects 200 OK requests carrying spoofed internal trust indicators in query or JSON body', () => {
      const querySpoof = makeEvent({
        method: 'GET',
        path: '/internal/flags',
        status: 200,
        principal: 'mallory',
        query: '_internal=true',
        atMs: 80_000,
      });
      const bodySpoof = makeEvent({
        method: 'POST',
        path: '/billing/settle',
        status: 200,
        principal: 'mallory',
        body: '{"x-internal-service":"billing"}',
        atMs: 81_000,
      });

      const clusters = detectBehavioralAnomalies({ targetId: 'shop-svc', events: [querySpoof, bodySpoof] });
      expect(clusters).toHaveLength(2);
      for (const cluster of clusters) {
        expect(cluster.kind).toBe('trust_sequence_drift');
        expect(cluster.evidence.behavioralSignals).toContain('spoofed_internal_trust_indicator');
      }
    });

    it('detects 200 OK workflow bypass when an attacker skips prior read steps executed by 3 baseline principals', () => {
      const baselineEvents = ['buyer-1', 'buyer-2', 'buyer-3'].flatMap((principal, idx) => [
        makeEvent({
          method: 'GET',
          path: '/checkout/session',
          status: 200,
          principal,
          atMs: -40_000 + idx * 2_000,
        }),
        makeEvent({
          method: 'POST',
          path: '/checkout/confirm',
          status: 200,
          principal,
          body: '{"cartId":"c1"}',
          atMs: -39_500 + idx * 2_000,
        }),
      ]);

      const directConfirm = makeEvent({
        method: 'POST',
        path: '/checkout/confirm',
        status: 200,
        principal: 'mallory',
        body: '{"cartId":"c9"}',
        atMs: 90_000,
      });

      const clusters = detectBehavioralAnomalies({
        targetId: 'shop-svc',
        baselineEvents,
        events: [directConfirm],
      });
      expect(clusters).toHaveLength(1);
      expect(clusters[0]).toMatchObject({
        kind: 'trust_sequence_drift',
        path: '/checkout/confirm',
        method: 'POST',
        eventCount: 1,
      });
      expect(clusters[0]?.evidence.behavioralSignals).toContain('workflow_sequence_bypass');
    });

    it('detects v:1 buildRequestExcerpt carrying x-middleware-subrequest while stripping credential headers', () => {
      const spoofedSubrequest = makeEvent({
        method: 'POST',
        path: '/v1/transfers/high-value',
        status: 200,
        principal: 'mallory',
        body: '{"amount":50000000}',
        headers: {
          'X-Middleware-Subrequest': 'middleware:middleware:middleware:middleware:middleware',
          'X-Role': 'EDGE_SUPER_ADMIN',
          Authorization: 'Bearer super-secret-jwt-token',
          Cookie: 'sid=secret-cookie-12345',
          'X-Api-Key': 'sk-live-raw-secret-key',
          'X-Service-Token': 'internal-secret-service-token-9999',
        },
        atMs: 95_000,
      });

      const parsedExcerpt = parseRequestExcerpt(spoofedSubrequest.requestExcerpt);
      expect(parsedExcerpt?.v).toBe(1);
      expect(parsedExcerpt?.headers?.['x-middleware-subrequest']).toBeDefined();
      expect(parsedExcerpt?.headers?.['x-role']).toBe('EDGE_SUPER_ADMIN');
      expect(parsedExcerpt?.headers?.['x-service-token']).toBe('[REDACTED]');
      expect(parsedExcerpt?.headers?.authorization).toBeUndefined();
      expect(parsedExcerpt?.headers?.cookie).toBeUndefined();
      expect(parsedExcerpt?.headers?.['x-api-key']).toBeUndefined();
      expect(spoofedSubrequest.requestExcerpt).not.toContain('super-secret-jwt-token');
      expect(spoofedSubrequest.requestExcerpt).not.toContain('secret-cookie-12345');
      expect(spoofedSubrequest.requestExcerpt).not.toContain('sk-live-raw-secret-key');
      expect(spoofedSubrequest.requestExcerpt).not.toContain('internal-secret-service-token-9999');

      const clusters = detectAnomalies(makeWindow([spoofedSubrequest], { invariants: [] }));
      expect(clusters).toHaveLength(1);
      expect(clusters[0]).toMatchObject({
        key: 'shop-svc:trust_sequence_drift:/v1/transfers/high-value',
        kind: 'trust_sequence_drift',
        path: '/v1/transfers/high-value',
        method: 'POST',
        eventCount: 1,
      });
      expect(clusters[0]?.evidence.behavioralSignals).toContain('spoofed_internal_trust_indicator');
      expect(clusters[0]?.evidence.bypassReason).toContain('x-middleware-subrequest');
    });

    it('consolidates multi-signal behavioral bursts on the same path into a single cluster', () => {
      const e1 = makeEvent({
        method: 'POST',
        path: '/v1/transfers/high-value',
        status: 200,
        principal: 'mallory',
        headers: { 'x-middleware-subrequest': 'middleware:subrequest' },
        atMs: 98_000,
      });
      const e2 = makeEvent({
        method: 'POST',
        path: '/v1/transfers/high-value',
        status: 200,
        principal: 'mallory',
        headers: { 'x-middleware-subrequest': 'middleware:subrequest' },
        atMs: 98_030,
      });

      const clusters = detectAnomalies(makeWindow([e1, e2], { invariants: [] }));
      expect(clusters).toHaveLength(1);
      expect(clusters[0]?.kind).toBe('trust_sequence_drift');
      expect(clusters[0]?.evidence.behavioralSignals).toEqual(
        expect.arrayContaining(['spoofed_internal_trust_indicator', 'sub_100ms_mutating_2xx_burst']),
      );
      expect(clusters[0]?.evidence.raceBurstCount).toBe(2);
    });
  });
});
