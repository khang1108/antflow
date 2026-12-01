import type { AuditFocus } from '../audit/audits.service';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../../container';
import { createDatabaseClient } from '../../../db/client';
import { organizations } from '../../../db/schema';
import { hypothesisSubject } from '../../../workforce/harness/exploitSubject';
import type { GatewayRule, IncidentStatus } from '../../../contracts/incident';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import {
  createAnomalyPorts,
  createAnomalyService,
  summarizeProbeValue,
  TRANSIENT_TRIAGE_BACKOFF_MS,
  type AnomalyServiceDeps,
} from './anomaly.job';
import { createAnomalyClustersRepository } from './anomalyClusters.repository';
import { ANOMALY_THRESHOLDS, detectAnomalies, routeShape, type AnomalyWindow, type WindowEvent } from './anomalyHeuristics';
import { buildRequestExcerpt, sliceRequest } from '../../../shield/gateway/requestExcerpt';
import { resolveRouteFiles, verdictToHypothesis, type TriageVerdict } from '../../../workforce/roles/triage-hunt-analyst/triage';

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
    const runs = new Map<string, boolean>();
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
      startRuntimeCampaign: async () => {
        const id = `run_${calls.opened.length + 1}`;
        calls.opened.push(id);
        runs.set(id, true);
        return { auditRunId: id };
      },
      campaignRunning: async (_orgId, id) => runs.get(id) ?? false,
    };
    const service = createAnomalyService(deps);
    const run = () => service.processClusters(TARGET, detectAnomalies(window([...healthy, ...enumeration])), [...healthy, ...enumeration]);
    return { run, service, repo: deps.repo, calls, statuses, runs, advance: (ms: number) => (now += ms) };
  }

  it('starts one focused campaign for a likely attack (no incident yet), then tracks the key while it runs', async () => {
    const h = await harness();
    expect(await h.run()).toEqual([{ key: 'minibank:auth_failures:/accounts/:id', outcome: 'campaign_started', auditRunId: 'run_1' }]);
    h.advance(2 * 60 * 60_000);
    expect((await h.run())[0]?.outcome).toBe('tracked_open_incident');
    expect((await h.run())[0]?.outcome).toBe('tracked_open_incident');
    expect(h.calls.opened).toEqual(['run_1']);
    expect(h.calls.triage).toBe(1);

    // Once that campaign has finished, the analyst may look again, but at most once per hour.
    h.runs.set('run_1', false);
    await h.run();
    expect(h.calls.opened).toEqual(['run_1', 'run_2']);
    h.runs.set('run_2', false);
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
      startRuntimeCampaign: async () => {
        calls.opened += 1;
        return { auditRunId: 'run_new' };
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

  it('uses 120s transient backoff without stamping lastTriagedAt on verdict=null, and allows manual reTriageCluster', async () => {
    const dbClient = createDatabaseClient(':memory:');
    await dbClient.db.insert(organizations).values({ id: 'org1', name: 'Org', createdAt: 'now', updatedAt: 'now' });
    dbClient.raw.exec('PRAGMA foreign_keys = OFF;');
    const repo = createAnomalyClustersRepository(dbClient);
    let now = T0 + 60_000;
    let verdictToReturn: TriageVerdict | null = null;
    const calls = { triage: 0, opened: [] as string[] };
    const statuses = new Map<string, IncidentStatus>();

    const service = createAnomalyService({
      repo,
      clock: { now: () => new Date(now) },
      knownSignatures: async () => [],
      incidentStatus: async (_ctx, id) => statuses.get(id) ?? null,
      attach: async () => {},
      triage: async () => {
        calls.triage += 1;
        return verdictToReturn;
      },
      routeFiles: async () => ['src/routes/accounts.ts'],
      startRuntimeCampaign: async () => {
        const id = `run_${calls.opened.length + 1}`;
        calls.opened.push(id);
        return { auditRunId: id };
      },
      campaignRunning: async () => true,
    });

    const events = [...healthy, ...enumeration];
    const clusters = detectAnomalies(window(events));

    // Transient failure: returns triage_unavailable and does NOT stamp lastTriagedAt in SQLite.
    expect((await service.processClusters(TARGET, clusters, events))[0]?.outcome).toBe('triage_unavailable');
    const storedAfterFail = await repo.getByKey('org1', 'minibank:auth_failures:/accounts/:id');
    expect(storedAfterFail?.lastTriagedAt).toBeNull();
    expect(storedAfterFail?.status).toBe('triage_unavailable');

    // Within 120s backoff, triage is not retried.
    now += 30_000;
    expect((await service.processClusters(TARGET, clusters, events))[0]?.outcome).toBe('tracked_rate_limited');
    expect(calls.triage).toBe(1);

    // After 120s (still well under 60 min!), triage retries automatically and stamps lastTriagedAt on success.
    now += TRANSIENT_TRIAGE_BACKOFF_MS - 30_000;
    verdictToReturn = { label: 'noise', rationale: 'synthetic load test' };
    expect((await service.processClusters(TARGET, clusters, events))[0]?.outcome).toBe('triaged');
    expect(calls.triage).toBe(2);
    const storedAfterNoise = await repo.getByKey('org1', 'minibank:auth_failures:/accounts/:id');
    expect(storedAfterNoise?.lastTriagedAt).toBe(new Date(now).toISOString());

    // Operator can force immediate manual re-triage bypassing the 60-minute cooldown.
    verdictToReturn = LIKELY;
    const ctx = { orgId: 'org1', actorId: 'hp1', correlationId: 'corr-retriage' };
    const retried = await service.reTriageCluster(ctx, storedAfterNoise!.id);
    expect(retried.outcome).toBe('campaign_started');
    expect(retried.auditRunId).toBe('run_1');
    expect(retried.incidentId).toBeNull();
    expect(retried.cluster.status).toBe('campaign_started');

    // Re-triaging while that campaign runs tracks it without starting a duplicate.
    const repeat = await service.reTriageCluster(ctx, storedAfterNoise!.id);
    expect(repeat.outcome).toBe('tracked_open_incident');
    expect(repeat.auditRunId).toBe('run_1');
    expect(calls.opened).toEqual(['run_1']);

    // Cross-org retriage fails closed with NotFoundError.
    await expect(
      service.reTriageCluster({ orgId: 'org2', actorId: 'hp2', correlationId: 'corr-cross' }, storedAfterNoise!.id),
    ).rejects.toThrow(/not found/i);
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

describe('Flow C v7.0 — 2xx behavioral clusters open source=runtime incidents and deduplicate against invariant_violation', () => {
  const tempDirs: string[] = [];
  const containers: AppContainer[] = [];

  afterEach(async () => {
    while (containers.length > 0) await containers.pop()!.close();
    while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
  });

  function timedEvent(input: {
    method: string;
    path: string;
    status?: number;
    principal?: string;
    body?: string;
    atMs: number;
  }): WindowEvent {
    seq += 1;
    const raw = sliceRequest({
      query: '',
      contentType: 'application/json',
      body: Buffer.from(input.body ?? ''),
      authorization: input.principal ? `Bearer ${input.principal}` : undefined,
      clientIp: '10.0.0.21',
      salt: 'salt',
    });
    return {
      id: `tev-${seq}`,
      method: input.method,
      path: input.path,
      status: input.status ?? 200,
      blockedByRuleId: null,
      occurredAt: new Date(T0 + input.atMs).toISOString(),
      requestExcerpt: buildRequestExcerpt(raw, redactor),
    };
  }

  async function createRuntimeHarness() {
    const tempBase = mkdtempSync(path.join(tmpdir(), 'antflow-behavioral-flowc-'));
    tempDirs.push(tempBase);
    const targetsRoot = path.join(tempBase, 'targets');
    const targetDir = path.join(targetsRoot, 'minibank');
    mkdirSync(path.join(targetDir, 'src', 'routes'), { recursive: true });
    writeFileSync(
      path.join(targetDir, 'src', 'routes', 'runtimeHandlers.ts'),
      [
        'export function registerRoutes(app: { get: (p: string, h: unknown) => void; post: (p: string, h: unknown) => void }) {',
        '  app.post("/orders/:id/redeem", () => ({ ok: true }));',
        '  app.post("/cart/items", () => ({ ok: true }));',
        '  app.get("/workspaces/:id", () => ({ ok: true }));',
        '  app.post("/checkout/confirm", () => ({ ok: true }));',
        '  app.get("/ledger/balance", () => ({ total: 1000 }));',
        '}',
        '',
      ].join('\n'),
      'utf-8',
    );

    let callSeq = 0;
    const triageModel = new MockLanguageModelV3({
      doGenerate: async () => {
        callSeq += 1;
        return {
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: `tv_${callSeq}`,
              toolName: 'emit_verdict',
              input: JSON.stringify({
                label: 'likely_attack',
                rationale: 'Stealthy 2xx behavioral exploit telemetry confirmed',
                severity: 'HIGH',
              }),
            },
          ],
          finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
          usage: {
            inputTokens: { total: 60, noCache: 60, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 25, text: 25, reasoning: 0 },
          },
          warnings: [],
        };
      },
    });

    const container = createContainer({
      dbPath: ':memory:',
      targetsRoot,
      resolveWorkerModel: async () => ({
        model: triageModel,
        providerConfigId: 'cfg_behavioral',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
    });
    containers.push(container);
    await container.jobs.outboxDispatcher.stop();

    const signed = await container.services.auth.signUp(
      {
        orgName: 'Behavioral Org',
        email: 'sec@behavioral.dev',
        displayName: 'Sec Lead',
        password: 'StrongPassword!123',
      },
      { correlationId: 'corr-behavioral' },
    );
    const ctx = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'corr-behavioral',
    };

    const target = await container.repositories.securityTargets.create(ctx, {
      ownerPrincipalId: ctx.actorId,
      nowIso: '2026-11-25T10:00:00.000Z',
      manifest: {
        targetId: 'minibank',
        displayName: 'MiniBank',
        repoRef: 'https://example.com/minibank.git',
        baseBranch: 'main',
        runtime: {
          language: 'node_ts',
          startCommand: 'npm start',
          testCommand: 'npm test',
          envFile: '.env.sandbox',
        },
        defaultSkillPacks: ['owasp-deep'],
        dependencyManifests: [],
        statePaths: [],
        invariantProbes: [],
        notificationRoutes: [],
        auditSchedule: 'off',
        testPrincipals: [],
        businessInvariants: [],
      },
    });

    const enqueuedIncidentIds: string[] = [];
    const focused: { targetId: string; focus: AuditFocus }[] = [];
    const repo = createAnomalyClustersRepository(container.dbClient);
    const ports = createAnomalyPorts({
      dbClient: container.dbClient,
      clock: container.security.clock,
      gateway: container.gateway,
      targets: container.repositories.securityTargets,
      repo,
      incidents: container.services.incidents,
      pipeline: {
        runNow: async () => {},
        enqueue: (_orgId, incidentId) => {
          enqueuedIncidentIds.push(incidentId);
          return true;
        },
        isQueued: () => false,
      },
      workers: container.services.workers,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      resolveWorkerModel: async () => ({
        model: triageModel,
        providerConfigId: 'cfg_behavioral',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
      targetsRoot,
      worktreesRoot: container.worktreesRoot,
      startFocusedRun: async (_ctx, input) => {
        focused.push(input);
        return { auditRunId: `run_${focused.length}` };
      },
    });

    return {
      container,
      ctx,
      target,
      repo,
      service: createAnomalyService(ports),
      enqueuedIncidentIds,
      focused,
    };
  }

  it('catches all 4 200 OK behavioral kinds with invariants: [] and opens 1 source=runtime incident per cluster key', async () => {
    const { container, ctx, target, repo, service, enqueuedIncidentIds, focused } = await createRuntimeHarness();

    const events: WindowEvent[] = [
      timedEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'racer', atMs: 10_000 }),
      timedEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'racer', atMs: 10_040 }),
      timedEvent({ method: 'POST', path: '/cart/items', principal: 'injector', body: '{"filter":{"$ne":null}}', atMs: 12_000 }),
      ...Array.from({ length: 8 }, (_, idx) =>
        timedEvent({ method: 'GET', path: `/workspaces/ws_${101 + idx}`, principal: 'scraper', atMs: 15_000 + idx * 300 }),
      ),
      timedEvent({ method: 'POST', path: '/checkout/confirm', principal: 'spoofer', body: '{"x-internal-service":"billing"}', atMs: 25_000 }),
    ];

    const clusters = detectAnomalies(window(events, { invariants: [] }));
    expect(clusters.map((c) => c.kind)).toEqual([
      'concurrency_race_burst',
      'schema_payload_drift',
      'bola_enumeration',
      'trust_sequence_drift',
    ]);

    // Plan 6.10: each key starts one focused campaign with the playbook for its kind; no incident yet.
    const firstOutcomes = await service.processClusters(target, clusters, events);
    expect(firstOutcomes.map((o) => o.outcome)).toEqual(['campaign_started', 'campaign_started', 'campaign_started', 'campaign_started']);
    expect(enqueuedIncidentIds).toHaveLength(0);
    expect(focused.map((f) => f.focus.incidentSource)).toEqual(['runtime', 'runtime', 'runtime', 'runtime']);
    expect(focused.map((f) => /playbook ([a-z0-9-]+)/.exec(f.focus.brief)?.[1])).toEqual([
      'api6-flow-race',
      'api3-bopla',
      'api1-bola',
      'cross-service-trust',
    ]);

    // Re-processing while those campaigns run starts no duplicate.
    const secondOutcomes = await service.processClusters(target, clusters, events);
    expect(secondOutcomes.map((o) => o.outcome)).toEqual(['tracked_open_incident', 'tracked_open_incident', 'tracked_open_incident', 'tracked_open_incident']);
    expect(focused).toHaveLength(4);

    // A judge-confirmed exploit opens the runtime incident and links it back to the cluster.
    const incident = await container.services.incidents.open(ctx, { source: 'runtime', targetId: target.targetId, accountableHumanId: ctx.actorId, severity: 'HIGH' });
    await focused[2]!.focus.onIncidentsOpened!([incident.id]);
    const linked = await repo.getByKey(ctx.orgId, clusters[2]!.key);
    expect(linked?.status).toBe('incident_opened');
    expect(linked?.incidentId).toBe(incident.id);
    expect(linked?.auditRunId).toBe('run_3');
  });

  it('deduplicates write-route behavioral clusters when invariant_violation already covers the write route', async () => {
    const { target, service } = await createRuntimeHarness();

    const events: WindowEvent[] = [
      timedEvent({ method: 'GET', path: '/ledger/balance', principal: 'probe', atMs: 30_000 }),
      timedEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'racer', atMs: 31_000 }),
      timedEvent({ method: 'POST', path: '/orders/42/redeem', principal: 'racer', atMs: 31_040 }),
      timedEvent({ method: 'POST', path: '/cart/items', principal: 'injector', body: '{"filter":{"$ne":null}}', atMs: 32_000 }),
      ...Array.from({ length: 8 }, (_, idx) =>
        timedEvent({ method: 'GET', path: `/workspaces/ws_${201 + idx}`, principal: 'scraper', atMs: 35_000 + idx * 300 }),
      ),
    ];

    const clusters = detectAnomalies(
      window(events, {
        invariants: [
          {
            probePath: '/ledger/balance',
            holds: false,
            violation: { probePath: '/ledger/balance', jsonPath: '$.total', op: 'eq', expected: 1000, actual: 900 },
          },
        ],
      }),
    );

    // /orders/:id/redeem and /cart/items are write routes covered by invariant_violation suspectWrites;
    // read-only bola_enumeration on /workspaces/:id is preserved.
    expect(clusters.map((c) => c.key)).toEqual([
      'minibank:invariant_violation:/ledger/balance',
      'minibank:bola_enumeration:/workspaces/:id',
    ]);
    expect(clusters[0]?.evidence.suspectWrites).toEqual([
      { method: 'POST', path: '/orders/:id/redeem', count: 2 },
      { method: 'POST', path: '/cart/items', count: 1 },
    ]);

    const outcomes = await service.processClusters(target, clusters, events);
    expect(outcomes.map((o) => [o.key, o.outcome])).toEqual([
      ['minibank:invariant_violation:/ledger/balance', 'campaign_started'],
      ['minibank:bola_enumeration:/workspaces/:id', 'campaign_started'],
    ]);
  });
});
