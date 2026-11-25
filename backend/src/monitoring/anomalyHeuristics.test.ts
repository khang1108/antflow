import { describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../db/client';
import { organizations } from '../db/schema';
import { hypothesisSubject } from '../engine/adversarial/exploitSubject';
import type { GatewayRule, IncidentStatus } from '../engine/contracts/incident';
import { createSecretRedactor } from '../engine/guardrails/secretRedactor';
import type { SecurityTargetRecord } from '../targets/targets.repository';
import { createAnomalyService, summarizeProbeValue, type AnomalyServiceDeps } from './anomaly.job';
import { createAnomalyClustersRepository } from './anomalyClusters.repository';
import { ANOMALY_THRESHOLDS, detectAnomalies, routeShape, type AnomalyWindow, type WindowEvent } from './anomalyHeuristics';
import { buildRequestExcerpt, sliceRequest } from './requestExcerpt';
import { resolveRouteFiles, verdictToHypothesis, type TriageVerdict } from './triage';

const T0 = Date.parse('2026-11-25T10:00:00.000Z');
const redactor = createSecretRedactor();
let seq = 0;

function event(input: { path: string; status: number; method?: string; principal?: string; body?: string; blocked?: string }): WindowEvent {
  seq += 1;
  const raw = sliceRequest({
    query: '',
    contentType: 'application/json',
    body: Buffer.from(input.body ?? ''),
    authorization: input.principal ? `Bearer ${input.principal}` : undefined,
    clientIp: '10.0.0.9',
    salt: 'salt',
  });
  return {
    id: `tev-${seq}`,
    method: input.method ?? 'GET',
    path: input.path,
    status: input.status,
    blockedByRuleId: input.blocked ?? null,
    occurredAt: new Date(T0 + seq * 100).toISOString(),
    requestExcerpt: buildRequestExcerpt(raw, redactor),
  };
}

function window(events: WindowEvent[], extra: Partial<AnomalyWindow> = {}): AnomalyWindow {
  return { targetId: 'minibank', events, baseline: { requests: 1000, errors5xx: 10 }, invariants: [], ...extra };
}

const healthy = Array.from({ length: 50 }, (_, i) => event({ path: `/accounts/${i % 5}`, status: 200, principal: `user-${i % 5}` }));

describe('I-8 — Flow C: heuristics detect each anomaly kind', () => {
  it('detects a 5xx spike against the baseline, and not a baseline-level error rate', () => {
    const spike = Array.from({ length: 20 }, () => event({ method: 'POST', path: '/transfers', status: 500 }));
    const clusters = detectAnomalies(window([...healthy, ...spike, ...Array.from({ length: 10 }, () => event({ method: 'POST', path: '/transfers', status: 200 }))]));
    expect(clusters).toHaveLength(1);
    expect(clusters[0]).toMatchObject({ key: 'minibank:error_spike:/transfers', kind: 'error_spike', method: 'POST', eventCount: 20 });

    // Same 20 errors, but this route always fails this much: no spike.
    expect(detectAnomalies(window([...spike, ...healthy], { baseline: { requests: 100, errors5xx: 90 } }))).toEqual([]);
    expect(detectAnomalies(window([...healthy, ...spike.slice(0, ANOMALY_THRESHOLDS.spikeMinErrors - 1)]))).toEqual([]);
  });

  it('detects a 401/403 chain from one principal across ids of one route shape', () => {
    const enumeration = Array.from({ length: 12 }, (_, i) => event({ path: `/accounts/${100 + i}`, status: 403, principal: 'mallory' }));
    const clusters = detectAnomalies(window([...healthy, ...enumeration]));
    expect(clusters).toHaveLength(1);
    expect(clusters[0]).toMatchObject({ key: 'minibank:auth_failures:/accounts/:id', kind: 'auth_failures', eventCount: 12 });
    expect(clusters[0]?.evidence).toMatchObject({ principals: 1, maxFailuresPerPrincipal: 12 });

    // Twelve denials spread over twelve principals is not a chain.
    const spread = Array.from({ length: 12 }, (_, i) => event({ path: `/accounts/${i}`, status: 403, principal: `u-${i}` }));
    expect(detectAnomalies(window([...healthy, ...spread]))).toEqual([]);
    // Requests a containment rule blocked are the known exploit being stopped.
    const blocked = Array.from({ length: 12 }, (_, i) => event({ path: `/accounts/${i}`, status: 403, principal: 'mallory', blocked: 'r1' }));
    expect(detectAnomalies(window([...healthy, ...blocked]))).toEqual([]);
  });

  it('detects a violated invariant probe', () => {
    const clusters = detectAnomalies(
      window(healthy, { invariants: [{ probePath: '/debug/ledger', holds: false }, { probePath: '/health', holds: true }] }),
    );
    expect(clusters.map((c) => [c.key, c.evidence.failedProbes])).toEqual([['minibank:invariant_violation:/debug/ledger', ['/debug/ledger']]]);
    expect(routeShape('/accounts/<num>/cards/42/')).toBe('/accounts/:id/cards/:id');
  });

  it('gives a violated invariant its expected/actual values and the window writes that may have caused it', () => {
    const reads = Array.from({ length: 3 }, () => event({ path: '/me/limits', status: 200, principal: 'mallory' }));
    const pollution = Array.from({ length: 3 }, () =>
      event({ method: 'PATCH', path: '/me/preferences', status: 200, principal: 'mallory', body: '{"constructor":{"prototype":{"isPremium":true}}}' }),
    );
    const violation = { probePath: '/me/limits', jsonPath: '$.isPremium', op: 'eq', expected: false, actual: summarizeProbeValue(true) };
    const [cluster, ...rest] = detectAnomalies(
      window([...healthy, ...pollution, ...reads], { invariants: [{ probePath: '/me/limits', holds: false, violation }] }),
    );
    expect(rest).toEqual([]);
    expect(cluster).toMatchObject({
      key: 'minibank:invariant_violation:/me/limits',
      method: 'GET',
      eventCount: 3,
      evidence: { violations: [violation], suspectWrites: [{ method: 'PATCH', path: '/me/preferences', count: 3 }] },
    });
    // The crafted writes reach triage (and signature matching), not only the symptomatic reads.
    for (const write of pollution) expect(cluster!.sampleEventIds).toContain(write.id);

    const hypothesis = verdictToHypothesis(cluster!, LIKELY_POLLUTION, ['src/routes/me.ts']);
    expect(hypothesis.entrypoints.map((entry) => entry.methodOrAction)).toEqual(['GET /me/limits', 'PATCH /me/preferences']);

    // Probe values are summaries, never raw documents or PII.
    expect(summarizeProbeValue('mallory@evil.test')).toBe('<email>');
    expect(summarizeProbeValue({ owner: 'bob' })).toBe('<object>');
    expect(summarizeProbeValue('x'.repeat(500))).toHaveLength(64);
  });
});

const LIKELY_POLLUTION: TriageVerdict = { label: 'likely_attack', rationale: 'constructor.prototype in PATCH body', cweId: 'CWE-1321' };

describe('I-8 — Flow C: one cluster -> at most one open runtime incident; known signatures attach', () => {
  const TARGET = { orgId: 'org1', targetId: 'minibank', ownerPrincipalId: 'hp1' } as SecurityTargetRecord;
  const LIKELY: TriageVerdict = { label: 'likely_attack', rationale: 'Sequential ids from one principal', cweId: 'CWE-639', severity: 'HIGH' };
  const enumeration = Array.from({ length: 12 }, (_, i) => event({ path: `/accounts/${200 + i}`, status: 403, principal: 'mallory' }));

  async function harness(options: { verdict?: TriageVerdict | null; files?: string[]; known?: { incidentId: string; rule: GatewayRule }[] } = {}) {
    const dbClient = createDatabaseClient(':memory:');
    await dbClient.db.insert(organizations).values({ id: 'org1', name: 'Org', createdAt: 'now', updatedAt: 'now' });
    // Incidents are faked through the ports; their FK target (security_incidents) is not seeded here.
    dbClient.raw.exec('PRAGMA foreign_keys = OFF;');
    let now = T0 + 60_000;
    const statuses = new Map<string, IncidentStatus>();
    const calls = { triage: 0, opened: [] as string[], attached: [] as string[] };
    const deps: AnomalyServiceDeps = {
      repo: createAnomalyClustersRepository(dbClient),
      clock: { now: () => new Date(now) },
      knownSignatures: async () => options.known ?? [],
      incidentStatus: async (_ctx, id) => statuses.get(id) ?? null,
      attach: async (_ctx, incidentId) => {
        calls.attached.push(incidentId);
      },
      triage: async () => {
        calls.triage += 1;
        return options.verdict === undefined ? LIKELY : options.verdict;
      },
      routeFiles: async () => options.files ?? ['src/routes/accounts.ts'],
      openRuntimeIncident: async () => {
        const id = `inc_${calls.opened.length + 1}`;
        calls.opened.push(id);
        statuses.set(id, 'exploiting');
        return id;
      },
    };
    const service = createAnomalyService(deps);
    const run = () => service.processClusters(TARGET, detectAnomalies(window([...healthy, ...enumeration])), [...healthy, ...enumeration]);
    return { run, calls, statuses, advance: (ms: number) => (now += ms) };
  }

  it('opens one incident for a likely attack, then tracks the same cluster key instead of opening a second', async () => {
    const h = await harness();
    expect(await h.run()).toEqual([{ key: 'minibank:auth_failures:/accounts/:id', outcome: 'incident_opened', incidentId: 'inc_1' }]);
    h.advance(2 * 60 * 60_000);
    expect((await h.run())[0]?.outcome).toBe('tracked_open_incident');
    expect((await h.run())[0]?.outcome).toBe('tracked_open_incident');
    expect(h.calls.opened).toEqual(['inc_1']);
    expect(h.calls.triage).toBe(1);

    // Once that incident is closed, the analyst may look again, but at most once per hour.
    h.statuses.set('inc_1', 'resolved');
    await h.run();
    expect(h.calls.opened).toEqual(['inc_1', 'inc_2']);
    h.statuses.set('inc_2', 'not_exploitable');
    expect((await h.run())[0]?.outcome).toBe('tracked_rate_limited');
    expect(h.calls.triage).toBe(2);
  });

  it('attaches signature-matching traffic to the incident that owns the signature, without triage', async () => {
    const pollution = Array.from({ length: 12 }, () =>
      event({ method: 'PATCH', path: '/me/preferences', status: 500, body: '{"__proto__":{"isPremium":true}}' }),
    );
    const known = [
      {
        incidentId: 'inc_known',
        rule: {
          id: 'r1',
          kind: 'block_signature',
          method: null,
          path: '/me/preferences',
          matchers: [{ location: 'body', pattern: '__proto__' }],
          description: 'Block __proto__',
        } satisfies GatewayRule,
      },
    ];
    const dbClient = createDatabaseClient(':memory:');
    await dbClient.db.insert(organizations).values({ id: 'org1', name: 'Org', createdAt: 'now', updatedAt: 'now' });
    // Incidents are faked through the ports; their FK target (security_incidents) is not seeded here.
    dbClient.raw.exec('PRAGMA foreign_keys = OFF;');
    const calls = { triage: 0, opened: 0, attached: [] as string[] };
    const service = createAnomalyService({
      repo: createAnomalyClustersRepository(dbClient),
      clock: { now: () => new Date(T0 + 60_000) },
      knownSignatures: async () => known,
      incidentStatus: async () => 'contained_remediating',
      attach: async (_ctx, id) => {
        calls.attached.push(id);
      },
      triage: async () => {
        calls.triage += 1;
        return LIKELY;
      },
      routeFiles: async () => ['src/routes/preferences.ts'],
      openRuntimeIncident: async () => {
        calls.opened += 1;
        return 'inc_new';
      },
    });
    const events = [...healthy, ...pollution];
    const clusters = detectAnomalies(window(events));
    expect(clusters.map((c) => c.kind)).toEqual(['error_spike']);
    expect(await service.processClusters(TARGET, clusters, events)).toEqual([
      { key: 'minibank:error_spike:/me/preferences', outcome: 'attached', incidentId: 'inc_known' },
    ]);
    await service.processClusters(TARGET, clusters, events);
    expect(calls).toEqual({ triage: 0, opened: 0, attached: ['inc_known'] });
  });

  it('opens nothing without a verdict, for a non-attack label, or without a route file to anchor on', async () => {
    const cases: [Parameters<typeof harness>[0], string][] = [
      [{ verdict: null }, 'triage_unavailable'],
      [{ verdict: { label: 'noise', rationale: 'load test' } }, 'triaged'],
      [{ files: [] }, 'needs_human'],
    ];
    for (const [options, outcome] of cases) {
      const h = await harness(options);
      expect((await h.run())[0]?.outcome).toBe(outcome);
      expect(h.calls.opened).toEqual([]);
    }
  });

  it('turns a likely_attack verdict into a triage hypothesis the exploit step accepts', () => {
    const [cluster] = detectAnomalies(window([...healthy, ...enumeration]));
    const graph = {
      nodes: [
        { id: 'e1', label: 'GET /accounts/:id', kind: 'entry_http', sourceFile: 'src/routes/accounts.ts', line: 9, metadata: { httpMethod: 'GET', routePath: '/accounts/:id' } },
        { id: 'e2', label: 'POST /transfers', kind: 'entry_http', sourceFile: 'src/routes/transfers.ts', line: 4, metadata: { httpMethod: 'POST', routePath: '/transfers' } },
      ],
    } as unknown as Parameters<typeof resolveRouteFiles>[0];
    const files = resolveRouteFiles(graph, cluster!.method, cluster!.path);
    expect(files).toEqual(['src/routes/accounts.ts']);
    const hypothesis = verdictToHypothesis(cluster!, LIKELY, files);
    expect(hypothesis).toMatchObject({ origin: 'triage', cweId: 'CWE-639', severity: 'HIGH', affectedFiles: ['src/routes/accounts.ts'] });
    expect(hypothesisSubject(hypothesis)).toMatchObject({ kind: 'hypothesis', vulnClass: 'auth_bypass' });
  });
});
