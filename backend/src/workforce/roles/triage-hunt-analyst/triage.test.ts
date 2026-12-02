import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { tool } from 'ai';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createContainer, type AppContainer } from '../../../container';
import { trafficEvents } from '../../../db/schema';
import { buildSecurityCodeGraph, querySecurityCodeGraph, type SecurityCodeGraph } from '../../../engine/code-graph';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { AUTHORIZED_SECURITY_FRAMING, SilentModelRefusalError } from '../../harness/agentHarness';
import type { SecurityToolSet } from '../../harness/tools';
import type { AnomalyCluster, WindowEvent } from '../../../workflow/signals/runtime/anomalyHeuristics';
import { createAnomalyPorts } from '../../../workflow/signals/runtime/anomaly.job';
import { createAnomalyClustersRepository } from '../../../workflow/signals/runtime/anomalyClusters.repository';
import { buildRequestExcerpt, sliceRequest } from '../../../shield/gateway/requestExcerpt';
import { resolveRouteFiles, runTriage, verdictToHypothesis, type TriageVerdict } from './triage';

function toolCallsResult(
  calls: Array<{ toolCallId: string; toolName: string; input: unknown }>,
  inputTokens = 100,
  outputTokens = 30,
): LanguageModelV3GenerateResult {
  return {
    content: calls.map((c) => ({
      type: 'tool-call' as const,
      toolCallId: c.toolCallId,
      toolName: c.toolName,
      input: JSON.stringify(c.input),
    })),
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
    },
    warnings: [],
  };
}

function emptySilentResult(): LanguageModelV3GenerateResult {
  return {
    content: [],
    finishReason: { unified: 'stop', raw: 'end_turn' },
    usage: {
      inputTokens: { total: 40, noCache: 40, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 0, text: 0, reasoning: 0 },
    },
    warnings: [],
  };
}

function toolNamesSent(model: MockLanguageModelV3, callIndex: number): string[] {
  const call = model.doGenerateCalls[callIndex];
  return (call?.tools ?? []).map((t) => t.name).sort();
}

const SAMPLE_CLUSTER: AnomalyCluster = {
  key: 'finledger-pay:auth_failures:/accounts/:id',
  targetId: 'finledger-pay',
  kind: 'auth_failures',
  method: 'GET',
  path: '/accounts/:id',
  eventCount: 15,
  firstSeenAt: '2026-11-25T10:00:00.000Z',
  lastSeenAt: '2026-11-25T10:01:30.000Z',
  sampleEventIds: ['ev_1'],
  evidence: { statusCounts: { '403': 15 }, principals: 1, maxFailuresPerPrincipal: 15 },
};

const redactor = createSecretRedactor();
const SAMPLE_EVENTS: WindowEvent[] = [
  {
    id: 'ev_1',
    method: 'GET',
    path: '/accounts/99',
    status: 403,
    blockedByRuleId: null,
    occurredAt: '2026-11-25T10:00:10.000Z',
    requestExcerpt: buildRequestExcerpt(
      sliceRequest({
        query: 'tenant=victim',
        contentType: 'application/json',
        body: Buffer.from('{"accountId":"99"}'),
        authorization: undefined,
        clientIp: '10.0.0.2',
        salt: 'salt',
      }),
      redactor,
    ),
  },
];

describe('REQ-017 — Triage & Hunt Analyst runWorkerLoop, redacted tools, framing & anomaly.job wiring', () => {
  const tempDirs: string[] = [];
  const containers: AppContainer[] = [];

  afterEach(async () => {
    while (containers.length > 0) await containers.pop()!.close();
    while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
  });

  it('REQ_017_runTriage_uses_runWorkerLoop_with_AUTHORIZED_SECURITY_FRAMING_and_optional_redacted_tools', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-triage-'));
    tempDirs.push(dir);
    mkdirSync(path.join(dir, 'src', 'routes'), { recursive: true });
    writeFileSync(
      path.join(dir, 'src', 'routes', 'accounts.ts'),
      'export function reg(app: any) { app.get("/accounts/:id", (_req: any, res: any) => res.json({ ok: true })); }\n',
      'utf-8',
    );
    const codeGraph = buildSecurityCodeGraph({
      workspaceRoot: dir,
      targetId: 'finledger-pay',
      auditScope: 'full_service',
    });

    const rawSecret = 'sk-ant-api03-triageleaksecret123456';
    const tools: Partial<SecurityToolSet> = {
      query_traffic: tool({
        description: 'Read traffic',
        inputSchema: z.object({
          timeRange: z.object({ from: z.string(), to: z.string() }),
        }),
        execute: async () => ({
          events: [{ path: '/accounts/99', leakedToken: rawSecret }],
        }),
      }) as SecurityToolSet['query_traffic'],
      query_code_graph: tool({
        description: 'Query graph',
        inputSchema: z.object({ query: z.string(), filter: z.string().optional() }),
        execute: async () => querySecurityCodeGraph(codeGraph, { query: 'overview' }),
      }) as SecurityToolSet['query_code_graph'],
      apply_worktree_patch: tool({
        description: 'Forbidden mutating tool',
        inputSchema: z.object({ findingId: z.string(), unifiedDiff: z.string() }),
        execute: async () => ({ applied: true }),
      }) as SecurityToolSet['apply_worktree_patch'],
    };

    const model = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult(
          [
            {
              toolCallId: 't1',
              toolName: 'query_traffic',
              input: { timeRange: { from: '2026-11-25T09:50:00.000Z', to: '2026-11-25T10:05:00.000Z' } },
            },
          ],
          80,
          20,
        ),
        toolCallsResult(
          [{ toolCallId: 't2', toolName: 'query_code_graph', input: { query: 'overview' } }],
          90,
          20,
        ),
        toolCallsResult(
          [
            {
              toolCallId: 't3',
              toolName: 'emit_verdict',
              input: {
                label: 'likely_attack',
                rationale: 'Sequential 403 account enumeration across IDs',
                title: 'IDOR probing on /accounts/:id',
                cweId: 'CWE-639',
                severity: 'HIGH',
                attackVector: 'Iterate account identifiers across tenant boundaries',
              },
            },
          ],
          100,
          35,
        ),
      ],
    });

    const usages: Array<{ inputTokens: number; outputTokens: number }> = [];
    const verdict = await runTriage(model, SAMPLE_CLUSTER, SAMPLE_EVENTS, {
      tools,
      onUsage: (u) => {
        usages.push(u);
      },
    });

    expect(verdict.label).toBe('likely_attack');
    expect(verdict.cweId).toBe('CWE-639');
    expect(JSON.stringify(model.doGenerateCalls[0]?.prompt ?? [])).toContain(AUTHORIZED_SECURITY_FRAMING);

    // Exposes only query_traffic, query_code_graph and emit_verdict — never mutating tools like apply_worktree_patch.
    expect(toolNamesSent(model, 0)).toEqual(['emit_verdict', 'query_code_graph', 'query_traffic']);

    // Tool result returned from query_traffic must be redacted before reaching model context.
    const step1Prompt = JSON.stringify(model.doGenerateCalls[1]?.prompt ?? []);
    expect(step1Prompt).not.toContain(rawSecret);
    expect(step1Prompt).toContain('[REDACTED_API_KEY]');

    const totalIn = usages.reduce((acc, u) => acc + u.inputTokens, 0);
    const totalOut = usages.reduce((acc, u) => acc + u.outputTokens, 0);
    expect(totalIn).toBe(270);
    expect(totalOut).toBe(75);
  });

  it('REQ_017_runTriage_enforces_maxSteps_4_submit_runway_and_throws_SilentModelRefusalError', async () => {
    const tools: Partial<SecurityToolSet> = {
      query_traffic: tool({
        description: 'Read traffic',
        inputSchema: z.object({ timeRange: z.object({ from: z.string(), to: z.string() }) }),
        execute: async () => ({ events: [] }),
      }) as SecurityToolSet['query_traffic'],
      query_code_graph: tool({
        description: 'Query graph',
        inputSchema: z.object({ query: z.string() }),
        execute: async () => ({ nodes: 1 }),
      }) as SecurityToolSet['query_code_graph'],
    };

    const runwayModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'r1', toolName: 'query_code_graph', input: { query: 'overview' } }]),
        toolCallsResult([
          {
            toolCallId: 'r2',
            toolName: 'query_traffic',
            input: { timeRange: { from: '2026-11-25T09:50:00.000Z', to: '2026-11-25T10:05:00.000Z' } },
          },
        ]),
        toolCallsResult([
          {
            toolCallId: 'r3',
            toolName: 'emit_verdict',
            input: { label: 'suspicious', rationale: 'Requires closer review' },
          },
        ]),
      ],
    });

    const verdict = await runTriage(runwayModel, SAMPLE_CLUSTER, SAMPLE_EVENTS, { tools });
    expect(verdict.label).toBe('suspicious');
    // maxSteps=4, default runway=2 -> step 2 forces emit_verdict only
    expect(toolNamesSent(runwayModel, 2)).toEqual(['emit_verdict']);
    expect(JSON.stringify(runwayModel.doGenerateCalls[2]?.prompt ?? [])).toMatch(/SUBMIT RUNWAY/i);

    const silentModel = new MockLanguageModelV3({ doGenerate: [emptySilentResult()] });
    await expect(runTriage(silentModel, SAMPLE_CLUSTER, SAMPLE_EVENTS)).rejects.toBeInstanceOf(
      SilentModelRefusalError,
    );
  });

  it('REQ_017_anomaly_job_wires_redacted_query_traffic_and_query_code_graph_tools_to_triage', async () => {
    const tempBase = mkdtempSync(path.join(tmpdir(), 'antflow-anomaly-triage-'));
    tempDirs.push(tempBase);
    const targetsRoot = path.join(tempBase, 'targets');
    const targetDir = path.join(targetsRoot, 'finledger-pay');
    mkdirSync(path.join(targetDir, 'src', 'routes'), { recursive: true });
    writeFileSync(
      path.join(targetDir, 'src', 'routes', 'accounts.ts'),
      'export function register(app: any) { app.get("/accounts/:id", (_req: any, res: any) => res.json({ ok: true })); }\n',
      'utf-8',
    );

    const secretToken = 'sk-ant-api03-trafficdbsecret999999';
    const triageModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([
          {
            toolCallId: 'a1',
            toolName: 'query_traffic',
            input: { timeRange: { from: '2026-11-25T09:50:00.000Z', to: '2026-11-25T10:05:00.000Z' } },
          },
        ]),
        toolCallsResult([
          { toolCallId: 'a2', toolName: 'query_code_graph', input: { query: 'attack_paths' } },
        ]),
        toolCallsResult([
          {
            toolCallId: 'a3',
            toolName: 'emit_verdict',
            input: { label: 'noise', rationale: 'Benign test client retry' },
          },
        ]),
      ],
    });

    const container = createContainer({
      dbPath: ':memory:',
      targetsRoot,
      resolveWorkerModel: async () => ({
        model: triageModel,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
    });
    containers.push(container);
    await container.jobs.outboxDispatcher.stop();

    const signed = await container.services.auth.signUp(
      {
        orgName: 'Triage Org',
        email: 'owner@triage.dev',
        displayName: 'Triage Owner',
        password: 'StrongPassword!123',
      },
      { correlationId: 'corr-triage' },
    );
    const ctx = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'corr-triage',
    };

    const target = await container.repositories.securityTargets.create(ctx, {
      ownerPrincipalId: ctx.actorId,
      nowIso: '2026-11-25T10:00:00.000Z',
      manifest: {
        targetId: 'finledger-pay',
        displayName: 'FinLedger Pay',
        repoRef: 'https://example.com/finledger.git',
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

    await container.dbClient.db.insert(trafficEvents).values({
      id: 'te_secret_1',
      orgId: ctx.orgId,
      targetId: target.targetId,
      variant: 'stable',
      method: 'GET',
      path: '/accounts/99',
      status: 403,
      latencyMs: 5,
      blockedByRuleId: null,
      demoActor: 'attacker',
      attackSucceeded: null,
      requestExcerpt: `{"token":"${secretToken}"}`,
      occurredAt: '2026-11-25T10:00:30.000Z',
      expiresAt: '2026-12-25T00:00:00.000Z',
    });

    const repo = createAnomalyClustersRepository(container.dbClient);
    const record = await repo.observe(ctx.orgId, SAMPLE_CLUSTER, '2026-11-25T10:01:30.000Z');
    const ports = createAnomalyPorts({
      dbClient: container.dbClient,
      clock: container.security.clock,
      gateway: container.gateway,
      targets: container.repositories.securityTargets,
      repo,
      incidents: container.services.incidents,
      pipeline: container.jobs.incidentPipeline,
      workers: container.services.workers,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      resolveWorkerModel: async () => ({
        model: triageModel,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
      targetsRoot,
      worktreesRoot: container.worktreesRoot,
    });

    const verdict = await ports.triage(ctx, record, SAMPLE_CLUSTER, SAMPLE_EVENTS);
    expect(verdict?.label).toBe('noise');
    expect(toolNamesSent(triageModel, 0)).toEqual(['emit_verdict', 'query_code_graph', 'query_traffic']);
    const afterTrafficPrompt = JSON.stringify(triageModel.doGenerateCalls[1]?.prompt ?? []);
    expect(afterTrafficPrompt).not.toContain(secretToken);
  });
});

describe('Flow C v7.0 — 2xx behavioral triage context, fallback CWEs & route file anchoring', () => {
  it('includes occurredAt timestamps and 2xx behavioral evidence inside <anomaly_data> for concurrency_race_burst and schema_payload_drift', async () => {
    const raceCluster: AnomalyCluster = {
      key: 'finledger-pay:concurrency_race_burst:/orders/:id/redeem',
      targetId: 'finledger-pay',
      kind: 'concurrency_race_burst',
      method: 'POST',
      path: '/orders/:id/redeem',
      eventCount: 2,
      firstSeenAt: '2026-11-28T02:10:00.000Z',
      lastSeenAt: '2026-11-28T02:10:00.040Z',
      sampleEventIds: ['race_1', 'race_2'],
      evidence: {
        statusCounts: { '200': 2 },
        raceBurstCount: 2,
        minInterArrivalMs: 40,
        unprotectedWriteInGraph: true,
        behavioralSignals: ['sub_100ms_mutating_2xx_burst', 'unprotected_graph_write'],
      },
    };
    const raceSamples: WindowEvent[] = ['2026-11-28T02:10:00.000Z', '2026-11-28T02:10:00.040Z'].map(
      (occurredAt, idx) => ({
        id: `race_${idx + 1}`,
        method: 'POST',
        path: '/orders/42/redeem',
        status: 200,
        blockedByRuleId: null,
        occurredAt,
        requestExcerpt: buildRequestExcerpt(
          sliceRequest({
            query: '',
            contentType: 'application/json',
            body: Buffer.from('{"voucher":"SAVE50"}'),
            authorization: 'Bearer user-1',
            clientIp: '10.0.0.5',
            salt: 'salt',
          }),
          redactor,
        ),
      }),
    );

    const raceModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([
          {
            toolCallId: 'rv_1',
            toolName: 'emit_verdict',
            input: { label: 'likely_attack', rationale: 'Sub-100ms race on non-transactional redeem', cweId: 'CWE-362' },
          },
        ]),
      ],
    });
    const raceVerdict = await runTriage(raceModel, raceCluster, raceSamples);
    expect(raceVerdict.cweId).toBe('CWE-362');

    const racePrompt = JSON.stringify(raceModel.doGenerateCalls[0]?.prompt ?? []);
    expect(racePrompt).toContain('<anomaly_data>');
    expect(racePrompt).toContain('concurrency_race_burst');
    expect(racePrompt).toContain('2026-11-28T02:10:00.000Z');
    expect(racePrompt).toContain('2026-11-28T02:10:00.040Z');
    expect(racePrompt).toContain('minInterArrivalMs');
    expect(racePrompt).toContain('unprotected_graph_write');

    const driftCluster: AnomalyCluster = {
      key: 'finledger-pay:schema_payload_drift:/profile',
      targetId: 'finledger-pay',
      kind: 'schema_payload_drift',
      method: 'PATCH',
      path: '/profile',
      eventCount: 1,
      firstSeenAt: '2026-11-28T02:15:12.500Z',
      lastSeenAt: '2026-11-28T02:15:12.500Z',
      sampleEventIds: ['drift_1'],
      evidence: {
        statusCounts: { '200': 1 },
        behavioralSignals: ['undeclared_privilege_key', 'numeric_boundary_abuse'],
        driftFields: ['isAdmin', 'quantity'],
      },
    };
    const driftSamples: WindowEvent[] = [
      {
        id: 'drift_1',
        method: 'PATCH',
        path: '/profile',
        status: 200,
        blockedByRuleId: null,
        occurredAt: '2026-11-28T02:15:12.500Z',
        requestExcerpt: buildRequestExcerpt(
          sliceRequest({
            query: '',
            contentType: 'application/json',
            body: Buffer.from('{"displayName":"Bob","isAdmin":true,"quantity":-5}'),
            authorization: 'Bearer bob',
            clientIp: '10.0.0.6',
            salt: 'salt',
          }),
          redactor,
        ),
      },
    ];

    const driftModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([
          {
            toolCallId: 'dv_1',
            toolName: 'emit_verdict',
            input: { label: 'likely_attack', rationale: 'Mass assignment + negative quantity on 200 OK', cweId: 'CWE-915' },
          },
        ]),
      ],
    });
    const driftVerdict = await runTriage(driftModel, driftCluster, driftSamples);
    expect(driftVerdict.cweId).toBe('CWE-915');

    const driftPrompt = JSON.stringify(driftModel.doGenerateCalls[0]?.prompt ?? []);
    expect(driftPrompt).toContain('<anomaly_data>');
    expect(driftPrompt).toContain('schema_payload_drift');
    expect(driftPrompt).toContain('2026-11-28T02:15:12.500Z');
    expect(driftPrompt).toContain('undeclared_privilege_key');
    expect(driftPrompt).toContain('numeric_boundary_abuse');
    expect(driftPrompt).toContain('isAdmin');
  });

  it('maps fallback CWEs (CWE-362, CWE-639, CWE-841, CWE-20) in verdictToHypothesis and anchors handler files cleanly in resolveRouteFiles', () => {
    const graph: Pick<SecurityCodeGraph, 'nodes'> = {
      nodes: [
        {
          id: 'n1',
          label: 'POST /orders/:orderId/redeem',
          kind: 'entry_http',
          sourceFile: 'src/routes/orders.ts',
          line: 14,
          metadata: { httpMethod: 'POST', routePath: '/orders/:orderId/redeem' },
        },
        {
          id: 'n2',
          label: 'GET /orders/:orderId/redeem',
          kind: 'entry_http',
          sourceFile: 'src/routes/ordersRead.ts',
          line: 8,
          metadata: { httpMethod: 'GET', routePath: '/orders/:orderId/redeem' },
        },
        {
          id: 'n3',
          label: 'GET /workspaces/{workspaceId}',
          kind: 'entry_http',
          sourceFile: 'src/routes/workspaces.py',
          line: 22,
          metadata: { httpMethod: 'GET', routePath: '/workspaces/{workspaceId}' },
        },
        {
          id: 'n4',
          label: 'POST /confirm',
          kind: 'entry_http',
          sourceFile: 'src/routes/checkoutSubrouter.ts',
          line: 30,
          metadata: { httpMethod: 'POST', routePath: '/confirm' },
        },
        {
          id: 'n5',
          label: 'ALL /profile',
          kind: 'entry_http',
          sourceFile: 'src/routes/profile.ts',
          line: 5,
          metadata: { httpMethod: 'ALL', routePath: '/profile' },
        },
      ],
    };

    expect(resolveRouteFiles(graph, 'POST', '/orders/:id/redeem')).toEqual(['src/routes/orders.ts']);
    expect(resolveRouteFiles(graph, 'GET', '/api/v2/workspaces/:id')).toEqual(['src/routes/workspaces.py']);
    expect(resolveRouteFiles(graph, 'POST', '/checkout/confirm')).toEqual(['src/routes/checkoutSubrouter.ts']);
    expect(resolveRouteFiles(graph, 'PATCH', '/profile')).toEqual(['src/routes/profile.ts']);
    expect(resolveRouteFiles(graph, 'DELETE', '/nonexistent')).toEqual([]);

    const verdictWithoutCwe: TriageVerdict = {
      label: 'likely_attack',
      rationale: 'Crafted 2xx behavioral anomaly',
      severity: 'HIGH',
    };

    const cases: Array<{
      kind: AnomalyCluster['kind'];
      method: string;
      path: string;
      expectedCwe: string;
      expectedFile: string;
    }> = [
      {
        kind: 'concurrency_race_burst',
        method: 'POST',
        path: '/orders/:id/redeem',
        expectedCwe: 'CWE-362',
        expectedFile: 'src/routes/orders.ts',
      },
      {
        kind: 'bola_enumeration',
        method: 'GET',
        path: '/api/v2/workspaces/:id',
        expectedCwe: 'CWE-639',
        expectedFile: 'src/routes/workspaces.py',
      },
      {
        kind: 'trust_sequence_drift',
        method: 'POST',
        path: '/checkout/confirm',
        expectedCwe: 'CWE-841',
        expectedFile: 'src/routes/checkoutSubrouter.ts',
      },
      {
        kind: 'schema_payload_drift',
        method: 'PATCH',
        path: '/profile',
        expectedCwe: 'CWE-20',
        expectedFile: 'src/routes/profile.ts',
      },
    ];

    for (const c of cases) {
      const files = resolveRouteFiles(graph, c.method, c.path);
      expect(files).toEqual([c.expectedFile]);
      const cluster: AnomalyCluster = {
        key: `svc:${c.kind}:${c.path}`,
        targetId: 'svc',
        kind: c.kind,
        method: c.method,
        path: c.path,
        eventCount: 2,
        firstSeenAt: '2026-11-28T02:00:00.000Z',
        lastSeenAt: '2026-11-28T02:00:10.000Z',
        sampleEventIds: ['s1'],
        evidence: { statusCounts: { '200': 2 } },
      };
      const hypothesis = verdictToHypothesis(cluster, verdictWithoutCwe, files);
      expect(hypothesis.cweId).toBe(c.expectedCwe);
      expect(hypothesis.affectedFiles).toEqual([c.expectedFile]);
      expect(hypothesis.entrypoints[0]).toEqual({
        kind: 'http_route',
        methodOrAction: `${c.method} ${c.path}`,
        location: c.expectedFile,
      });
    }
  });
});
