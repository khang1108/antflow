import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { tool } from 'ai';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createContainer, type AppContainer } from '../container';
import { trafficEvents } from '../db/schema';
import { buildSecurityCodeGraph, querySecurityCodeGraph } from '../engine/code-graph';
import { createSecretRedactor } from '../engine/guardrails/secretRedactor';
import { AUTHORIZED_SECURITY_FRAMING, SilentModelRefusalError } from '../engine/runtime/agentHarness';
import type { SecurityToolSet } from '../engine/runtime/tools';
import type { AnomalyCluster, WindowEvent } from './anomalyHeuristics';
import { createAnomalyPorts } from './anomaly.job';
import { createAnomalyClustersRepository } from './anomalyClusters.repository';
import { buildRequestExcerpt, sliceRequest } from './requestExcerpt';
import { runTriage } from './triage';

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
    const fixturesRoot = path.join(tempBase, 'targets');
    const targetDir = path.join(fixturesRoot, 'finledger-pay');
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
      fixturesRoot,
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
      fixturesRoot,
      worktreesRoot: container.worktreesRoot,
    });

    const verdict = await ports.triage(ctx, record, SAMPLE_CLUSTER, SAMPLE_EVENTS);
    expect(verdict?.label).toBe('noise');
    expect(toolNamesSent(triageModel, 0)).toEqual(['emit_verdict', 'query_code_graph', 'query_traffic']);
    const afterTrafficPrompt = JSON.stringify(triageModel.doGenerateCalls[1]?.prompt ?? []);
    expect(afterTrafficPrompt).not.toContain(secretToken);
  });
});
