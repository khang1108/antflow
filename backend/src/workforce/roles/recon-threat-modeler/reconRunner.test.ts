import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../core/security/ports';
import type { AuditEventRecord, AuditRepository } from '../../../core/audit/auditRepository';
import type {
  CapabilityGrantRecord,
  CapabilityGrantRepository,
} from '../../../platform/workers/capabilityGrant.repository';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor, SandboxRunOptions, SandboxRunResult } from '../../../engine/sandbox/dockerSandbox';
import { AUTHORIZED_SECURITY_FRAMING, SilentModelRefusalError } from '../../harness/agentHarness';
import { runReconPhase } from './reconRunner';

const FIXED_NOW = '2026-11-21T00:00:00.000Z';

function fakeClock(): Clock {
  return { now: () => new Date(FIXED_NOW) };
}

function makeGrant(overrides: Partial<CapabilityGrantRecord>): CapabilityGrantRecord {
  return {
    id: 'grn_test',
    orgId: 'org_1',
    workerId: 'wrk_1',
    effect: 'allow',
    resourceScope: 'workspace:*',
    actionScope: 'workspace:files:read',
    conditions: {},
    issuerPrincipalId: 'human_1',
    policyVersion: 'iam-policy.v1',
    expiresAt: null,
    revokedAt: null,
    createdAt: FIXED_NOW,
    ...overrides,
  };
}

function fakeGrantRepository(grants: CapabilityGrantRecord[]): CapabilityGrantRepository {
  return {
    async listByWorker() {
      return grants;
    },
    async listActiveByWorker() {
      return grants.filter((g) => g.effect !== 'deny');
    },
    async listEffectiveByWorker() {
      return grants;
    },
    async getById() {
      return null;
    },
    async createMany() {
      return [];
    },
    async revoke() {
      throw new Error('not implemented in fake');
    },
  };
}

function fakeAuditRepository(): AuditRepository {
  const records: AuditEventRecord[] = [];
  return {
    async append(ctx, input) {
      const record: AuditEventRecord = {
        id: `aud_${records.length}`,
        orgId: ctx.orgId,
        actorPrincipalId: ctx.actorId,
        workerId: input.workerId ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        outcome: input.outcome,
        correlationId: ctx.correlationId,
        evidence: input.evidence ?? {},
        occurredAt: FIXED_NOW,
      };
      records.push(record);
      return record;
    },
    async listByOrg() {
      return records;
    },
  };
}

const ALL_GRANTS: CapabilityGrantRecord[] = [
  makeGrant({ actionScope: 'workspace:files:read', resourceScope: 'workspace:*' }),
  makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: 'workspace:*' }),
  makeGrant({ actionScope: 'sandbox:exec:run', resourceScope: 'sandbox:*' }),
  makeGrant({ actionScope: 'governance:approval:request', resourceScope: 'governance:*' }),
];

function fakeSandboxExecutor(decide: (options: SandboxRunOptions) => SandboxRunResult): SandboxExecutor {
  return {
    async run(options) {
      return decide(options);
    },
    async checkHealth() {
      return { status: 'ok' };
    },
  };
}

function sandboxResult(overrides: Partial<SandboxRunResult> = {}): SandboxRunResult {
  return { exitCode: 0, stdout: '', stderr: '', timedOut: false, durationMs: 1, isolated: false, ...overrides };
}

const HYPOTHESIS_H1 = {
  id: 'H1',
  title: 'Race condition in ledger write',
  cweId: 'CWE-362',
  severity: 'HIGH' as const,
  affectedFiles: ['a.ts'],
  attackVector: 'Concurrent POST /pay requests.',
  whyStaticScannerMisses: 'Requires runtime concurrency to observe.',
};
const HYPOTHESIS_H2 = {
  id: 'H2',
  title: 'Missing auth guard on admin route',
  cweId: 'CWE-862',
  severity: 'CRITICAL' as const,
  affectedFiles: ['b.ts'],
  attackVector: 'Unauthenticated POST /admin/refund.',
  whyStaticScannerMisses: 'Guard exists on a sibling route but not this one.',
};

const THREAT_MODEL_PAYLOAD = {
  artifactVersion: '1.0',
  targetId: 'demo-target',
  detectedStack: { language: 'node_ts', framework: 'express', runtimeSupport: 'supported', hasPackageTests: true },
  entrypoints: [{ kind: 'http_route', methodOrAction: 'POST /pay', location: 'a.ts:1' }],
  trustBoundaries: ['public-internet'],
  hypotheses: [HYPOTHESIS_H1, HYPOTHESIS_H2],
};

function reconToolNamesSent(model: MockLanguageModelV3, callIndex: number): string[] {
  const call = model.doGenerateCalls[callIndex];
  return (call?.tools ?? []).map((t) => t.name).sort();
}

function stepToolCallsResult(
  calls: Array<{ toolCallId: string; toolName: string; input: unknown }>,
  inputTokens = 110,
  outputTokens = 35,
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

describe('REQ-015 — runReconPhase uses runWorkerLoop FSM, compaction, OutputOffloader, onStepUsage & framing', () => {
  let repoRoot: string;

  beforeEach(() => {
    repoRoot = mkdtempSync(path.join(tmpdir(), 'antflow-recon-loop-'));
    execSync('git init -q -b main', { cwd: repoRoot });
    execSync('git config user.email test@example.com', { cwd: repoRoot });
    execSync('git config user.name Test', { cwd: repoRoot });
    mkdirSync(path.join(repoRoot, 'src'), { recursive: true });
    writeFileSync(
      path.join(repoRoot, 'src', 'app.ts'),
      'export function pay(req: any, res: any) { return res.json({ ok: true }); }\n',
      'utf-8',
    );
    execSync('git add -A && git commit -q -m init', { cwd: repoRoot });
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
  });

  it('REQ_015_runReconPhase_attaches_authorized_framing_restricts_explore_tools_and_enforces_submit_runway', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: [
        stepToolCallsResult([{ toolCallId: 'r1', toolName: 'query_code_graph', input: { query: 'overview' } }], 100, 20),
        stepToolCallsResult([{ toolCallId: 'r2', toolName: 'list_repo_tree', input: {} }], 120, 25),
        stepToolCallsResult([{ toolCallId: 'r3', toolName: 'emit_threat_model', input: THREAT_MODEL_PAYLOAD }], 140, 45),
      ],
    });

    const usages: Array<{ role: string; inputTokens: number; outputTokens: number }> = [];

    const { threatModel } = await runReconPhase({
      model,
      targetId: 'demo-target',
      auditScope: 'full_service',
      maxSteps: 4,
      toolsContext: {
        orgId: 'org_1',
        sessionId: 'sess_1',
        workerId: 'wrk_recon',
        workspaceRoot: repoRoot,
        capabilityGrantRepository: fakeGrantRepository(ALL_GRANTS),
        auditRepository: fakeAuditRepository(),
        clock: fakeClock(),
        sandboxExecutor: fakeSandboxExecutor(() => sandboxResult()),
        secretRedactor: createSecretRedactor(),
        findingWorktrees: new Map(),
      },
      onUsage: (entry) => {
        usages.push(entry);
      },
    });

    expect(threatModel?.targetId).toBe('demo-target');
    expect(JSON.stringify(model.doGenerateCalls[0]?.prompt ?? [])).toContain(AUTHORIZED_SECURITY_FRAMING);

    const step0Tools = reconToolNamesSent(model, 0);
    expect(step0Tools).toContain('query_code_graph');
    expect(step0Tools).toContain('read_file_slice');
    expect(step0Tools).toContain('list_repo_tree');
    expect(step0Tools).toContain('search_code');
    expect(step0Tools).toContain('emit_threat_model');
    expect(step0Tools).not.toContain('apply_worktree_patch');
    expect(step0Tools).not.toContain('edit_file_block');
    expect(step0Tools).not.toContain('write_new_file');
    expect(step0Tools).not.toContain('run_in_sandbox');
    expect(step0Tools).not.toContain('submit_variants');
    expect(step0Tools).not.toContain('submit_approval_gate');

    // Step 2 (maxSteps=4, runway=2): forces terminal tool emit_threat_model with SUBMIT RUNWAY reminder
    expect(reconToolNamesSent(model, 2)).toEqual(['emit_threat_model']);
    expect(JSON.stringify(model.doGenerateCalls[2]?.prompt ?? [])).toMatch(/SUBMIT RUNWAY/i);

    expect(usages).toEqual([
      { role: 'recon-threat-modeler', inputTokens: 100, outputTokens: 20 },
      { role: 'recon-threat-modeler', inputTokens: 120, outputTokens: 25 },
      { role: 'recon-threat-modeler', inputTokens: 140, outputTokens: 45 },
    ]);
  });

  it('REQ_015_runReconPhase_compacts_history_after_5_observations_and_offloads_oversized_tool_output', async () => {
    const oversizedContent = `// OVERSIZED_HEAD\nexport const blob = "${'B'.repeat(6500)}";\n// OVERSIZED_TAIL\n`;
    const mediumContent = `// MEDIUM_MARKER\nexport const pad = "${'M'.repeat(950)}";\n`;
    writeFileSync(path.join(repoRoot, 'src', 'oversized.ts'), oversizedContent, 'utf-8');
    writeFileSync(path.join(repoRoot, 'src', 'medium.ts'), mediumContent, 'utf-8');

    const model = new MockLanguageModelV3({
      doGenerate: [
        stepToolCallsResult([
          { toolCallId: 'o1', toolName: 'read_file_slice', input: { relativePath: 'src/oversized.ts', startLine: 1, endLine: 20 } },
        ]),
        stepToolCallsResult([
          { toolCallId: 'o2', toolName: 'read_file_slice', input: { relativePath: 'src/medium.ts', startLine: 1, endLine: 19 } },
        ]),
        stepToolCallsResult([
          { toolCallId: 'o3', toolName: 'read_file_slice', input: { relativePath: 'src/medium.ts', startLine: 1, endLine: 20 } },
        ]),
        stepToolCallsResult([
          { toolCallId: 'o4', toolName: 'read_file_slice', input: { relativePath: 'src/medium.ts', startLine: 1, endLine: 21 } },
        ]),
        stepToolCallsResult([
          { toolCallId: 'o5', toolName: 'read_file_slice', input: { relativePath: 'src/medium.ts', startLine: 1, endLine: 22 } },
        ]),
        stepToolCallsResult([
          { toolCallId: 'o6', toolName: 'read_file_slice', input: { relativePath: 'src/medium.ts', startLine: 1, endLine: 23 } },
        ]),
        stepToolCallsResult([{ toolCallId: 'o7', toolName: 'emit_threat_model', input: THREAT_MODEL_PAYLOAD }]),
      ],
    });

    const { threatModel } = await runReconPhase({
      model,
      targetId: 'demo-target',
      auditScope: 'full_service',
      maxSteps: 10,
      toolsContext: {
        orgId: 'org_1',
        sessionId: 'sess_1',
        workerId: 'wrk_recon',
        workspaceRoot: repoRoot,
        capabilityGrantRepository: fakeGrantRepository(ALL_GRANTS),
        auditRepository: fakeAuditRepository(),
        clock: fakeClock(),
        sandboxExecutor: fakeSandboxExecutor(() => sandboxResult()),
        secretRedactor: createSecretRedactor(),
        findingWorktrees: new Map(),
      },
    });

    expect(threatModel?.targetId).toBe('demo-target');

    const step1Prompt = JSON.stringify(model.doGenerateCalls[1]?.prompt ?? []);
    expect(step1Prompt).toContain('OVERSIZED_HEAD');
    expect(step1Prompt).toContain('OVERSIZED_TAIL');
    expect(step1Prompt).toContain('artifactId=');
    expect(step1Prompt).not.toContain('B'.repeat(4000));

    // By step 6 (6 observations recorded), the oldest observation (o1) must be compacted while the last 5 remain.
    const step6Prompt = JSON.stringify(model.doGenerateCalls[6]?.prompt ?? []);
    expect(step6Prompt).toMatch(/\[Old output omitted \(\d+ chars, tool=read_file_slice, artifactId=/);
    expect(step6Prompt).toContain('MEDIUM_MARKER');
  });

  it('REQ_015_runReconPhase_throws_SilentModelRefusalError_on_empty_zero_token_response', async () => {
    const model = new MockLanguageModelV3({
      doGenerate: [
        {
          content: [],
          finishReason: { unified: 'stop', raw: 'end_turn' },
          usage: {
            inputTokens: { total: 50, noCache: 50, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 0, text: 0, reasoning: 0 },
          },
          warnings: [],
        },
      ],
    });

    await expect(
      runReconPhase({
        model,
        targetId: 'demo-target',
        auditScope: 'full_service',
        maxSteps: 4,
        toolsContext: {
          orgId: 'org_1',
          sessionId: 'sess_1',
          workerId: 'wrk_recon',
          workspaceRoot: repoRoot,
          capabilityGrantRepository: fakeGrantRepository(ALL_GRANTS),
          auditRepository: fakeAuditRepository(),
          clock: fakeClock(),
          sandboxExecutor: fakeSandboxExecutor(() => sandboxResult()),
          secretRedactor: createSecretRedactor(),
          findingWorktrees: new Map(),
        },
      }),
    ).rejects.toBeInstanceOf(SilentModelRefusalError);
  });
});

