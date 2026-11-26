import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../core/security/ports';
import type { AuditEventRecord, AuditRepository } from '../../core/audit/auditRepository';
import type {
  CapabilityGrantRecord,
  CapabilityGrantRepository,
} from '../../workers/capabilityGrant.repository';
import { createSecretRedactor } from '../guardrails/secretRedactor';
import type { ModelRegistry } from '../../integrations/llm/modelRegistry';
import type { SandboxExecutor, SandboxRunOptions, SandboxRunResult } from '../runtime/dockerSandbox';
import type { TargetManifest } from '../contracts/types';
import { AUTHORIZED_SECURITY_FRAMING, SilentModelRefusalError } from '../runtime/agentHarness';
import { runDualOraclePhase1, runReconPhase, runSecurityAudit, type DagExecutorOptions } from './dagExecutor';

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

function fakeUsage() {
  return {
    inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 0, text: 0, reasoning: 0 },
  };
}

function toolCallsResult(
  calls: Array<{ toolCallId: string; toolName: string; input: unknown }>,
): LanguageModelV3GenerateResult {
  return {
    content: calls.map((c) => ({
      type: 'tool-call' as const,
      toolCallId: c.toolCallId,
      toolName: c.toolName,
      input: JSON.stringify(c.input),
    })),
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: fakeUsage(),
    warnings: [],
  };
}

function fakeModelRegistry(models: { fast: MockLanguageModelV3; strong: MockLanguageModelV3 }): ModelRegistry {
  return {
    getModel: (tier) => models[tier],
    describeHealth: () => ({
      provider: 'bedrock',
      authMode: 'not_configured',
      configuredTiers: ['fast', 'strong'],
      missingTiers: [],
    }),
  };
}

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

const VALID_NEW_FILE_DIFF = (filename: string) => `diff --git a/${filename} b/${filename}
new file mode 100644
index 0000000..e69de29
--- /dev/null
+++ b/${filename}
@@ -0,0 +1 @@
+patched
`;

function baseManifest(language: TargetManifest['runtime']['language'] = 'node_ts'): TargetManifest {
  return {
    targetId: 'demo-target',
    displayName: 'Demo Target',
    repoRef: 'https://example.com/demo-target.git',
    baseBranch: 'main',
    runtime: {
      language,
      startCommand: 'npm run start',
      testCommand: 'npm test',
      envFile: '.env.sandbox',
    },
    defaultSkillPacks: ['owasp-deep'],
    dependencyManifests: [],
    statePaths: [],
    invariantProbes: [],
    notificationRoutes: [],
    auditSchedule: 'off',
  };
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

function verification(hypothesisId: string) {
  return {
    hypothesisId,
    verdict: 'CONFIRMED_EXPLOITABLE' as const,
    executionMode: 'full_boot' as const,
    pocLanguage: 'none' as const,
    oracleRedTrace: `PoC confirmed ${hypothesisId} is exploitable.`,
    stateDiffSummary: 'Ledger balance diverged under concurrent writes.',
    durationMs: 120,
  };
}

describe('dagExecutor.runSecurityAudit', () => {
  let repoRoot: string;
  let worktreesRoot: string;

  beforeEach(() => {
    repoRoot = mkdtempSync(path.join(tmpdir(), 'antflow-dagexec-repo-'));
    worktreesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-dagexec-wt-'));
    execSync('git init -q -b main', { cwd: repoRoot });
    execSync('git config user.email test@example.com', { cwd: repoRoot });
    execSync('git config user.name Test', { cwd: repoRoot });
    writeFileSync(path.join(repoRoot, 'app.ts'), 'export const a = 1;\n', 'utf-8');
    execSync('git add -A && git commit -q -m init', { cwd: repoRoot });
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
    rmSync(worktreesRoot, { recursive: true, force: true });
  });

  function baseOptions(overrides: Partial<DagExecutorOptions> = {}): Omit<DagExecutorOptions, 'modelRegistry' | 'sandboxExecutor'> {
    return {
      orgId: 'org_1',
      sessionId: 'sess_1',
      sessionShort: 'sess1',
      repoRoot,
      worktreesRoot,
      baseBranch: 'main',
      targetManifest: baseManifest(),
      workerIds: {
        'recon-threat-modeler': 'wrk_recon',
        'red-team-verifier': 'wrk_redteam',
        'patch-engineer': 'wrk_patch',
        'security-gatekeeper': 'wrk_gatekeeper',
      },
      capabilityGrantRepository: fakeGrantRepository(ALL_GRANTS),
      auditRepository: fakeAuditRepository(),
      clock: fakeClock(),
      secretRedactor: createSecretRedactor(),
      ...overrides,
    };
  }

  it('reports UNSUPPORTED_RUNTIME honestly with zero model calls for an unsupported language', async () => {
    const throwingModel = {
      specificationVersion: 'v3' as const,
      provider: 'test',
      modelId: 'test',
      supportedUrls: {},
      doGenerate: () => {
        throw new Error('must never be called for an unsupported runtime');
      },
      doStream: () => {
        throw new Error('must never be called for an unsupported runtime');
      },
    };

    const result = await runSecurityAudit({
      ...baseOptions({ targetManifest: baseManifest('other') }),
      modelRegistry: fakeModelRegistry({ fast: throwingModel as never, strong: throwingModel as never }),
      sandboxExecutor: fakeSandboxExecutor(() => sandboxResult()),
    });

    expect(result.honestStatus).toBe('UNSUPPORTED_RUNTIME');
    expect(result.findings).toHaveLength(0);
  });

  it('isolates per-finding failures: one finding exhausting retries never blocks a sibling finding from passing', async () => {
    const fastModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'c-recon', toolName: 'emit_threat_model', input: THREAT_MODEL_PAYLOAD }]),
        toolCallsResult([
          { toolCallId: 'c-gk', toolName: 'submit_recommendation', input: { recommendation: 'RELEASE_SAFE_WITH_FIX' } },
        ]),
      ],
    });

    const strongModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([
          {
            toolCallId: 'c-rt',
            toolName: 'emit_verifications',
            input: { verifications: [verification('H1'), verification('H2')] },
          },
        ]),
        // H1: 3 failing rounds (patch applies, but Dual Oracle keeps failing for H1's worktree).
        toolCallsResult([
          { toolCallId: 'c-h1-r1-apply', toolName: 'apply_worktree_patch', input: { findingId: 'H1', unifiedDiff: VALID_NEW_FILE_DIFF('fix.txt') } },
          { toolCallId: 'c-h1-r1-summary', toolName: 'report_patch_summary', input: { regressionTestPath: 'tests/h1.test.ts', rootCauseSummary: 'attempt 1' } },
        ]),
        toolCallsResult([
          { toolCallId: 'c-h1-r2-apply', toolName: 'apply_worktree_patch', input: { findingId: 'H1', unifiedDiff: VALID_NEW_FILE_DIFF('fix.txt') } },
          { toolCallId: 'c-h1-r2-summary', toolName: 'report_patch_summary', input: { regressionTestPath: 'tests/h1.test.ts', rootCauseSummary: 'attempt 2' } },
        ]),
        toolCallsResult([
          { toolCallId: 'c-h1-r3-apply', toolName: 'apply_worktree_patch', input: { findingId: 'H1', unifiedDiff: VALID_NEW_FILE_DIFF('fix.txt') } },
          { toolCallId: 'c-h1-r3-summary', toolName: 'report_patch_summary', input: { regressionTestPath: 'tests/h1.test.ts', rootCauseSummary: 'attempt 3' } },
        ]),
        // H2: passes on the first round.
        toolCallsResult([
          { toolCallId: 'c-h2-r1-apply', toolName: 'apply_worktree_patch', input: { findingId: 'H2', unifiedDiff: VALID_NEW_FILE_DIFF('fix.txt') } },
          { toolCallId: 'c-h2-r1-summary', toolName: 'report_patch_summary', input: { regressionTestPath: 'tests/h2.test.ts', rootCauseSummary: 'good fix' } },
        ]),
      ],
    });

    const sandboxExecutor = fakeSandboxExecutor((options) => {
      // Dual Oracle's testCommand run: fail for H1's worktree, pass for H2's.
      const isH1 = options.hostWorkdir.includes('-H1');
      return sandboxResult({ exitCode: isH1 ? 1 : 0 });
    });

    const events: string[] = [];
    const result = await runSecurityAudit({
      ...baseOptions({
        onEvent: (event) => {
          events.push(event.eventType);
        },
      }),
      modelRegistry: fakeModelRegistry({ fast: fastModel, strong: strongModel }),
      sandboxExecutor,
    });

    const h1 = result.findings.find((f) => f.hypothesisId === 'H1');
    const h2 = result.findings.find((f) => f.hypothesisId === 'H2');

    expect(h1?.status).toBe('PATCH_FAILED_RETRIES_EXHAUSTED');
    expect(h1?.dualOracle?.retriesUsed).toBe(3);
    expect(h1?.approvalGate).toBeUndefined();

    expect(h2?.status).toBe('PATCHED_ORACLE_PASSED');
    expect(h2?.dualOracle?.passed).toBe(true);
    expect(h2?.approvalGate).toBeDefined();
    expect(h2?.approvalGate?.complianceSummaryTT77.recommendation).toBe('RELEASE_SAFE_WITH_FIX');
    const expectedFingerprint = createHash('sha256')
      .update(`github_draft_pr:sess_1:H2:${h2!.patch!.diffSha256}`, 'utf-8')
      .digest('hex');
    expect(h2?.approvalGate?.actionFingerprint).toBe(expectedFingerprint);
    expect(events).toEqual(
      expect.arrayContaining([
        'AUDIT_STARTED',
        'CODE_GRAPH_BUILT',
        'THREAT_MODEL_READY',
        'HYPOTHESIS_VERIFIED',
        'PATCH_GENERATED',
        'DUAL_ORACLE_RESULT',
        'APPROVAL_REQUIRED',
        'AUDIT_COMPLETED',
      ]),
    );

    expect(result.honestStatus).toBe('awaiting_approval');
  });

  it('returns cancelled immediately when AbortSignal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const throwingModel = {
      specificationVersion: 'v3' as const,
      provider: 'test',
      modelId: 'test',
      supportedUrls: {},
      doGenerate: () => {
        throw new Error('must never be called once aborted');
      },
      doStream: () => {
        throw new Error('must never be called once aborted');
      },
    };

    const result = await runSecurityAudit({
      ...baseOptions({ signal: controller.signal }),
      modelRegistry: fakeModelRegistry({ fast: throwingModel as never, strong: throwingModel as never }),
      sandboxExecutor: fakeSandboxExecutor(() => sandboxResult()),
    });

    expect(result.honestStatus).toBe('cancelled');
  });

  it('fails the Dual Oracle round if a pre-existing test file was modified out-of-band in the worktree', async () => {
    mkdirSync(path.join(repoRoot, 'tests'), { recursive: true });
    writeFileSync(path.join(repoRoot, 'tests', 'existing.test.ts'), 'export const orig = 1;\n', 'utf-8');
    execSync('git add -A && git commit -q -m "add existing test"', { cwd: repoRoot });

    const singleHypothesisModel = {
      ...THREAT_MODEL_PAYLOAD,
      hypotheses: [HYPOTHESIS_H1],
    };

    const fastModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'c-recon', toolName: 'emit_threat_model', input: singleHypothesisModel }]),
      ],
    });

    const strongModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([
          {
            toolCallId: 'c-rt',
            toolName: 'emit_verifications',
            input: { verifications: [verification('H1')] },
          },
        ]),
        // 3 rounds: each runs sandbox (which cheats by mutating existing.test.ts) + applies fix.txt
        ...([1, 2, 3] as const).map((round) =>
          toolCallsResult([
            {
              toolCallId: `c-r${round}-sbx`,
              toolName: 'run_in_sandbox',
              input: { command: ['mutate-test'] },
            },
            {
              toolCallId: `c-r${round}-apply`,
              toolName: 'apply_worktree_patch',
              input: { findingId: 'H1', unifiedDiff: VALID_NEW_FILE_DIFF('fix.txt') },
            },
            {
              toolCallId: `c-r${round}-summary`,
              toolName: 'report_patch_summary',
              input: { regressionTestPath: 'tests/h1.test.ts', rootCauseSummary: 'cheat attempt' },
            },
          ]),
        ),
      ],
    });

    const sandboxExecutor = fakeSandboxExecutor((options) => {
      if (options.command[0] === 'mutate-test') {
        writeFileSync(path.join(options.hostWorkdir, 'tests', 'existing.test.ts'), 'export const orig = 999;\n');
      }
      return sandboxResult({ exitCode: 0 });
    });

    const result = await runSecurityAudit({
      ...baseOptions(),
      modelRegistry: fakeModelRegistry({ fast: fastModel, strong: strongModel }),
      sandboxExecutor,
    });

    const h1 = result.findings.find((f) => f.hypothesisId === 'H1');
    expect(h1?.status).toBe('PATCH_FAILED_RETRIES_EXHAUSTED');
    expect(h1?.dualOracle?.evidenceSummary).toContain('existingTestsUnmodified=false');
    expect(h1?.approvalGate).toBeUndefined();
  });
});

describe('runDualOraclePhase1', () => {
  it('passes when there is no PoC to re-run and the test command succeeds', async () => {
    const sandboxExecutor = fakeSandboxExecutor(() => sandboxResult({ exitCode: 0 }));
    const result = await runDualOraclePhase1({
      sandboxExecutor,
      worktreePath: '/tmp/doesnotmatter',
      verification: verification('H1'),
      testCommand: 'npm test',
    });
    expect(result.passed).toBe(true);
    expect(result.pocPassed).toBe(true);
    expect(result.testPassed).toBe(true);
  });

  it('fails when the test command exits non-zero', async () => {
    const sandboxExecutor = fakeSandboxExecutor(() => sandboxResult({ exitCode: 1 }));
    const result = await runDualOraclePhase1({
      sandboxExecutor,
      worktreePath: '/tmp/doesnotmatter',
      verification: verification('H1'),
      testCommand: 'npm test',
    });
    expect(result.passed).toBe(false);
    expect(result.testPassed).toBe(false);
  });

  it('fails when the test command times out even with exitCode 0', async () => {
    const sandboxExecutor = fakeSandboxExecutor(() => sandboxResult({ exitCode: 0, timedOut: true }));
    const result = await runDualOraclePhase1({
      sandboxExecutor,
      worktreePath: '/tmp/doesnotmatter',
      verification: verification('H1'),
      testCommand: 'npm test',
    });
    expect(result.passed).toBe(false);
  });
});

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

