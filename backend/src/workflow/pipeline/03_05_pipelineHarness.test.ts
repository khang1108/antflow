import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3CallOptions, LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { afterEach, describe, expect, it } from 'vitest';
import { createContainer, type AppContainer } from '../../container';
import type { RequestContext } from '../../core/context';
import { freezeImpactOracle } from '../../workforce/roles/arbiter/arbiter';
import {
  auditHypothesisSchema,
  type FrozenImpactOracle,
  type VariantScenario,
} from '../../contracts/incident';
import { targetManifestSchema, type TargetManifest } from '../../contracts/types';
import { AUTHORIZED_SECURITY_FRAMING } from '../../workforce/harness/agentHarness';
import type { SandboxExecutor, SandboxRunOptions, SandboxRunResult } from '../../engine/sandbox/dockerSandbox';
import { createFindingWorktree } from '../../platform/targets/targetRegistry';
import { createExploitStep } from './03-exploit.step';
import { createEngagementStep } from './05-engagement.step';

function toolCallsResult(
  calls: Array<{ toolCallId: string; toolName: string; input: unknown }>,
  inputTokens = 120,
  outputTokens = 40,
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

function toolNames(options: LanguageModelV3CallOptions): string[] {
  return (options.tools ?? []).map((t) => t.name).sort();
}

const BUGGY_ACCOUNTS_TS = [
  'function requireAuth(_req: any, _res: any, next: any) {',
  '  next();',
  '}',
  '',
  'export function getAccountHandler(req: any, res: any) {',
  '  const accountId = req.params.id;',
  '  return res.json({ accountId, balance: 100 });',
  '}',
  '',
  'export function registerAccounts(app: any) {',
  "  app.get('/accounts/:id', getAccountHandler);",
  '}',
  '',
].join('\n');

const PARTIAL_PATCH_BLOCK_TARGET = [
  'export function getAccountHandler(req: any, res: any) {',
  '  const accountId = req.params.id;',
  '  return res.json({ accountId, balance: 100 });',
  '}',
].join('\n');

const PARTIAL_PATCH_BLOCK_REPLACEMENT = [
  'export function getAccountHandler(req: any, res: any) {',
  '  // PATCH_PARTIAL',
  "  if (req.query?.bypass !== '1' && req.userId !== req.params.id) {",
  '    return res.status(403).json({ error: "forbidden" });',
  '  }',
  '  const accountId = req.params.id;',
  '  return res.json({ accountId, balance: 100 });',
  '}',
].join('\n');

const COMPLETE_PATCH_BLOCK_REPLACEMENT = [
  'export function getAccountHandler(req: any, res: any) {',
  '  // PATCH_COMPLETE',
  '  if (!req.userId || req.userId !== req.params.id) {',
  '    return res.status(403).json({ error: "forbidden" });',
  '  }',
  '  const accountId = req.params.id;',
  '  return res.json({ accountId, balance: 100 });',
  '}',
].join('\n');

function createHarnessSandbox(options: {
  onProbeRun?: (config: Record<string, unknown>) => void;
  testExitCode?: number;
}): SandboxExecutor {
  return {
    async checkHealth() {
      return { status: 'ok' };
    },
    async run(runOpts: SandboxRunOptions): Promise<SandboxRunResult> {
      if (runOpts.command[0] === 'node' && runOpts.command[2]) {
        const configPath = path.join(runOpts.hostWorkdir, runOpts.command[2]);
        const config = JSON.parse(readFileSync(configPath, 'utf-8')) as {
          mode?: string;
          requests?: Array<{ path?: string }>;
        };
        if (config.mode === 'probe') {
          options.onProbeRun?.(config);
          return {
            exitCode: 0,
            stdout:
              'ANTFLOW_SCENARIO_RESULT:' +
              JSON.stringify({
                ok: true,
                mode: 'probe',
                responses: [{ index: 0, status: 200, bodyPreview: '{"accountId":"2","balance":100}' }],
                healthAliveAfter: true,
              }),
            stderr: '',
            timedOut: false,
            durationMs: 5,
            isolated: true,
          };
        }

        const accountsFile = path.join(runOpts.hostWorkdir, 'src', 'routes', 'accounts.ts');
        const source = existsSync(accountsFile) ? readFileSync(accountsFile, 'utf-8') : '';
        const reqPath = config.requests?.[0]?.path ?? '';
        let exploited = false;
        if (reqPath !== '/health') {
          if (source.includes('PATCH_COMPLETE')) {
            exploited = false;
          } else if (source.includes('PATCH_PARTIAL')) {
            exploited = reqPath.includes('bypass=1');
          } else {
            exploited = true;
          }
        }
        const isHealth = reqPath === '/health';
        return {
          exitCode: 0,
          stdout:
            'ANTFLOW_SCENARIO_RESULT:' +
            JSON.stringify({
              ok: true,
              impactBefore: false,
              impactAfter: exploited,
              responses: [{ index: 0, status: isHealth ? 200 : exploited ? 200 : 403, bodyPreview: '{"ok":true}' }],
              healthAliveAfter: true,
            }),
          stderr: '',
          timedOut: false,
          durationMs: 8,
          isolated: true,
        };
      }

      const exitCode = options.testExitCode ?? 0;
      return {
        exitCode,
        stdout: exitCode === 0 ? 'all tests passed' : '',
        stderr: exitCode === 0 ? '' : 'sandbox test failed',
        timedOut: false,
        durationMs: 5,
        isolated: true,
      };
    },
  };
}

describe('REQ-015 — 03-exploit & 05-engagement pipeline steps on runWorkerLoop', () => {
  const tempDirs: string[] = [];
  const containers: AppContainer[] = [];

  afterEach(async () => {
    while (containers.length > 0) await containers.pop()!.close();
    while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
  });

  async function setupPipelineEnv() {
    const baseDir = mkdtempSync(path.join(tmpdir(), 'antflow-pipe-s3-'));
    tempDirs.push(baseDir);
    const fixturesRoot = path.join(baseDir, 'targets');
    const targetId = 'finledger-mini';
    const targetRoot = path.join(fixturesRoot, targetId);
    const worktreesRoot = path.join(baseDir, '.antflow-worktrees');

    mkdirSync(path.join(targetRoot, 'src', 'routes'), { recursive: true });
    const manifest: TargetManifest = targetManifestSchema.parse({
      targetId,
      displayName: 'FinLedger Mini',
      repoRef: 'https://example.com/finledger-mini.git',
      baseBranch: 'main',
      runtime: {
        language: 'node_ts',
        startCommand: 'node src/server.js',
        healthUrl: 'http://127.0.0.1:3000/health',
        testCommand: 'npm test',
        envFile: '.env.sandbox',
      },
      defaultSkillPacks: ['owasp-deep'],
      dependencyManifests: [],
      statePaths: [],
      invariantProbes: [],
      notificationRoutes: [],
      auditSchedule: 'off',
    });

    writeFileSync(path.join(targetRoot, 'antflow.target.json'), JSON.stringify(manifest, null, 2), 'utf-8');
    writeFileSync(path.join(targetRoot, '.env.sandbox'), 'TEST_SECRET=sandbox-dummy-123\n', 'utf-8');
    writeFileSync(path.join(targetRoot, 'package.json'), '{"name":"finledger-mini","version":"1.0.0"}\n', 'utf-8');
    writeFileSync(path.join(targetRoot, 'src', 'routes', 'accounts.ts'), BUGGY_ACCOUNTS_TS, 'utf-8');

    execSync('git init -q -b main', { cwd: targetRoot });
    execSync('git config user.email test@example.com', { cwd: targetRoot });
    execSync('git config user.name Test', { cwd: targetRoot });
    execSync('git add -A && git commit -q -m init', { cwd: targetRoot });

    const container = createContainer({ dbPath: ':memory:', fixturesRoot });
    containers.push(container);
    await container.jobs.outboxDispatcher.stop();

    const signed = await container.services.auth.signUp(
      {
        orgName: 'Pipeline S3 Org',
        email: 'owner@pipe-s3.dev',
        displayName: 'Pipeline Owner',
        password: 'StrongPassword!123',
      },
      { correlationId: 'corr-pipe-s3' },
    );
    const ctx: RequestContext = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'corr-pipe-s3',
    };

    await container.repositories.securityTargets.create(ctx, {
      manifest,
      ownerPrincipalId: ctx.actorId,
      nowIso: '2026-11-26T00:00:00.000Z',
    });

    const hypothesis = auditHypothesisSchema.parse({
      id: 'hyp-bola-1',
      origin: 'recon',
      title: 'Missing authorization on GET /accounts/:id',
      cweId: 'CWE-639',
      severity: 'HIGH',
      attackVector: 'Read another tenant account by replacing :id',
      affectedFiles: ['src/routes/accounts.ts'],
      entrypoints: [
        { kind: 'http_route', methodOrAction: 'GET /accounts/:id', location: 'src/routes/accounts.ts:11' },
      ],
    });

    return { container, ctx, targetRoot, worktreesRoot, fixturesRoot, targetId, hypothesis };
  }

  function makeConfirmedOracle(findingKey: string): FrozenImpactOracle {
    return freezeImpactOracle({
      findingId: findingKey,
      spec: {
        probes: [],
        responseProbes: [{ requestIndex: 0, status: 200 }],
        combinator: 'all',
      },
      clean: false,
      exploited: true,
      nowIso: '2026-11-26T00:00:00.000Z',
    });
  }

  function makeRound0Exploit(id = 'exp-orig'): VariantScenario {
    return {
      id,
      description: 'Read cross-tenant account 2',
      requests: [{ method: 'GET', path: '/accounts/2' }],
    };
  }

  it('REQ_015_03_exploit_step_binds_probeSandboxHttp_as_httpProber_and_threads_codeGraph_to_PTT', async () => {
    const { container, ctx, fixturesRoot, worktreesRoot, targetId, hypothesis } = await setupPipelineEnv();

    const incident = await container.services.incidents.open(ctx, {
      source: 'audit',
      targetId,
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
      title: 'Exploit step wiring check',
    });
    await container.services.incidents.patchDetail(ctx, incident.id, { hypothesis });
    await container.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'triaging' });

    const probeConfigs: Array<Record<string, unknown>> = [];
    const sandbox = createHarnessSandbox({
      onProbeRun: (cfg) => {
        probeConfigs.push(cfg);
      },
    });

    let stepIdx = 0;
    const redModel = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        const current = stepIdx;
        stepIdx += 1;
        if (current === 0) {
          expect(JSON.stringify(callOptions.prompt)).toContain(AUTHORIZED_SECURITY_FRAMING);
          expect(JSON.stringify(callOptions.prompt)).toContain('PTT subject=');
          expect(JSON.stringify(callOptions.prompt)).toContain('GET /accounts/:id');
          expect(toolNames(callOptions)).not.toContain('submit_variants');
          return toolCallsResult([
            {
              toolCallId: 'ex-1',
              toolName: 'read_file_slice',
              input: { relativePath: 'src/routes/accounts.ts', startLine: 1, endLine: 20 },
            },
          ]);
        }
        if (current === 1) {
          expect(toolNames(callOptions)).toContain('sandbox_http_probe');
          return toolCallsResult([
            {
              toolCallId: 'ex-2',
              toolName: 'sandbox_http_probe',
              input: { findingId: 'auth_bypass-1', requests: [{ method: 'GET', path: '/accounts/2' }] },
            },
          ]);
        }
        const promptJson = JSON.stringify(callOptions.prompt);
        expect(promptJson).not.toContain('not_available_in_phase');
        expect(promptJson).toContain('healthAliveAfter');
        return toolCallsResult([
          {
            toolCallId: 'ex-3',
            toolName: 'submit_variants',
            input: {
              findingId: 'auth_bypass-1',
              round: 0,
              variants: [makeRound0Exploit('exp-r0')],
              impactCheck: { probes: [], responseProbes: [{ requestIndex: 0, status: 200 }] },
            },
          },
        ]);
      },
    });

    const step = createExploitStep({
      workers: container.services.workers,
      targets: container.repositories.securityTargets,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      resolveWorkerModel: async () => ({
        model: redModel,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-sonnet-4-5-v1',
        callSettings: {},
      }),
      sandbox,
      fixturesRoot,
      worktreesRoot,
      costRecorder: container.services.costRecorder,
    });

    const detail = await container.services.incidents.get(ctx, incident.id);
    const out = await step.run({ ctx, incident: detail.incident, incidents: container.services.incidents });

    expect(out.kind).toBe('continue');
    expect(probeConfigs.length).toBeGreaterThanOrEqual(1);
    const after = await container.services.incidents.get(ctx, incident.id);
    expect(after.incident.status).toBe('contained_remediating');
    expect(after.findings).toHaveLength(1);
  });

  it('REQ_015_05_engagement_blue_FSM_unlockRequires_httpProber_counterexamples_and_red_PTT_SemanticAstDiff_without_leak', async () => {
    const { container, ctx, targetRoot, worktreesRoot, fixturesRoot, targetId, hypothesis } = await setupPipelineEnv();

    const incident = await container.services.incidents.open(ctx, {
      source: 'audit',
      targetId,
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
      title: 'Engagement step S3 contract check',
    });
    await container.services.incidents.patchDetail(ctx, incident.id, { hypothesis });
    await container.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'triaging' });
    await container.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'exploiting' });

    const findingKey = 'auth_bypass-1';
    const sessionShort = incident.id.replace(/[^A-Za-z0-9_-]/g, '').slice(-12);
    const wt = createFindingWorktree({
      repoRoot: targetRoot,
      worktreesRoot,
      sessionShort,
      findingId: findingKey,
      baseBranch: 'main',
    });

    await container.services.incidents.attachFinding(ctx, incident.id, {
      findingKey,
      title: 'Missing authorization on GET /accounts/:id',
      vulnClass: 'auth_bypass',
      severity: 'HIGH',
      branchName: wt.branchName,
      oracle: makeConfirmedOracle(findingKey),
    });
    await container.services.incidents.patchDetail(ctx, incident.id, {
      winningExploit: { findingId: findingKey, round: 0, exploit: makeRound0Exploit() },
    });
    await container.services.incidents.transition(ctx, incident.id, 'contained_remediating', {
      reason: 'confirmed',
      containmentMode: 'none',
    });

    const blueStepsByRound: Array<{ round: number; tools: string[]; prompt: string }> = [];
    const redCalls: Array<{ tools: string[]; prompt: string }> = [];
    const probeConfigs: Array<Record<string, unknown>> = [];

    let blueCallNum = 0;
    const blueModel = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        const promptJson = JSON.stringify(callOptions.prompt);
        const tools = toolNames(callOptions);
        const round = promptJson.includes('Engagement round 2') ? 2 : 1;
        blueStepsByRound.push({ round, tools, prompt: promptJson });
        const step = blueCallNum++;

        if (round === 1) {
          // Step 0: COMPREHEND_AND_LOCALIZE -> submit_remediation_plan & edits must be locked
          if (step === 0) {
            expect(promptJson).toContain(AUTHORIZED_SECURITY_FRAMING);
            expect(tools).not.toContain('submit_remediation_plan');
            expect(tools).not.toContain('edit_file_block');
            expect(tools).not.toContain('apply_worktree_patch');
            return toolCallsResult([
              {
                toolCallId: 'b1-0',
                toolName: 'read_file_slice',
                input: { relativePath: 'src/routes/accounts.ts', startLine: 1, endLine: 20 },
              },
            ]);
          }
          // Step 1: PATCH_AND_LINT -> edit_file_block available, submit_remediation_plan STILL locked
          if (step === 1) {
            expect(tools).toContain('edit_file_block');
            expect(tools).not.toContain('submit_remediation_plan');
            return toolCallsResult([
              {
                toolCallId: 'b1-1',
                toolName: 'edit_file_block',
                input: {
                  findingId: findingKey,
                  relativePath: 'src/routes/accounts.ts',
                  target: PARTIAL_PATCH_BLOCK_TARGET,
                  replacement: PARTIAL_PATCH_BLOCK_REPLACEMENT,
                },
              },
            ]);
          }
          // Step 2: LOCAL_VERIFY -> edit succeeded, verify has NOT run yet so submit_remediation_plan MUST remain locked!
          if (step === 2) {
            expect(tools).not.toContain('submit_remediation_plan');
            expect(promptJson).toMatch(/submit_remediation_plan|precondition|locked/i);
            expect(tools).toContain('sandbox_http_probe');
            return toolCallsResult([
              {
                toolCallId: 'b1-2',
                toolName: 'sandbox_http_probe',
                input: { findingId: findingKey, requests: [{ method: 'GET', path: '/accounts/2' }] },
              },
            ]);
          }
          // Step 3: SUBMIT_PLAN -> verify succeeded via httpProber, submit_remediation_plan is NOW unlocked!
          expect(promptJson).not.toContain('not_available_in_phase');
          expect(tools).toContain('submit_remediation_plan');
          return toolCallsResult([
            {
              toolCallId: 'b1-3',
              toolName: 'submit_remediation_plan',
              input: {
                strategy: 'code_mitigation',
                filesToChange: ['src/routes/accounts.ts'],
                risks: ['BLUE_SECRET_RISK_MARKER: bypass param left open'],
                changeKind: 'stateless',
              },
            },
          ]);
        }

        // Round 2: Blue MUST receive CounterexampleRegistry feedback from Round 1
        if (!tools.includes('edit_file_block') && !tools.includes('submit_remediation_plan')) {
          expect(promptJson).toContain('counterexamples');
          expect(promptJson).not.toContain('RED_INTERNAL_BYPASS_PROSE');
          return toolCallsResult([
            { toolCallId: `b2-${step}`, toolName: 'get_context_pack', input: {} },
          ]);
        }
        if (tools.includes('edit_file_block') && !tools.includes('submit_remediation_plan') && !promptJson.includes('PATCH_COMPLETE')) {
          return toolCallsResult([
            {
              toolCallId: `b2-${step}`,
              toolName: 'edit_file_block',
              input: {
                findingId: findingKey,
                relativePath: 'src/routes/accounts.ts',
                target: PARTIAL_PATCH_BLOCK_REPLACEMENT,
                replacement: COMPLETE_PATCH_BLOCK_REPLACEMENT,
              },
            },
          ]);
        }
        if (!tools.includes('submit_remediation_plan')) {
          return toolCallsResult([
            { toolCallId: `b2-${step}`, toolName: 'run_in_sandbox', input: { command: ['npm', 'test'] } },
          ]);
        }
        return toolCallsResult([
          {
            toolCallId: `b2-${step}`,
            toolName: 'submit_remediation_plan',
            input: {
              strategy: 'code_mitigation',
              filesToChange: ['src/routes/accounts.ts'],
              risks: ['Requires session userId middleware'],
              changeKind: 'stateless',
            },
          },
        ]);
      },
    });

    let redStep = 0;
    const redModel = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        const promptJson = JSON.stringify(callOptions.prompt);
        const tools = toolNames(callOptions);
        redCalls.push({ tools, prompt: promptJson });
        const step = redStep++;

        if (step === 0) {
          expect(promptJson).toContain(AUTHORIZED_SECURITY_FRAMING);
          expect(promptJson).toContain('PTT subject=');
          expect(promptJson).not.toContain('BLUE_SECRET_RISK_MARKER');
          return toolCallsResult([
            { toolCallId: 'r-0', toolName: 'get_context_pack', input: {} },
          ]);
        }
        if (step === 1) {
          // Context / prompt must include SemanticAstDiff without leaking RemediationPlan
          expect(promptJson).not.toContain('BLUE_SECRET_RISK_MARKER');
          expect(promptJson).toContain('getAccountHandler');
          expect(tools).toContain('sandbox_http_probe');
          return toolCallsResult([
            {
              toolCallId: 'r-1',
              toolName: 'sandbox_http_probe',
              input: { findingId: findingKey, requests: [{ method: 'GET', path: '/accounts/2?bypass=1' }] },
            },
          ]);
        }
        expect(promptJson).not.toContain('not_available_in_phase');
        return toolCallsResult([
          {
            toolCallId: 'r-2',
            toolName: 'submit_variants',
            input: {
              findingId: findingKey,
              round: 1,
              variants: [
                {
                  id: 'red-bypass-1',
                  description: 'RED_INTERNAL_BYPASS_PROSE: query bypass=1 skips check',
                  requests: [{ method: 'GET', path: '/accounts/2?bypass=1' }],
                },
              ],
            },
          },
        ]);
      },
    });

    const step = createEngagementStep({
      workers: container.services.workers,
      targets: container.repositories.securityTargets,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      resolveWorkerModel: async (_orgId, ref) => {
        const isBlue = ref?.includes('fintech-superapp-tt77');
        return {
          model: isBlue ? blueModel : redModel,
          providerConfigId: 'cfg_1',
          provider: 'bedrock',
          modelId: 'us.anthropic.claude-sonnet-4-5-v1',
          callSettings: {},
        };
      },
      sandbox: createHarnessSandbox({
        onProbeRun: (cfg) => {
          probeConfigs.push(cfg);
        },
      }),
      fixturesRoot,
      worktreesRoot,
      autonomyPolicies: { findActiveForTarget: async () => null },
      costRecorder: container.services.costRecorder,
    });

    const detail = await container.services.incidents.get(ctx, incident.id);
    const outcome = await step.run({ ctx, incident: detail.incident, incidents: container.services.incidents });

    expect(outcome.kind).toBe('continue');
    expect(probeConfigs.length).toBeGreaterThanOrEqual(2); // Once for Blue, once for Red
    const updated = await container.services.incidents.get(ctx, incident.id);
    expect(updated.findings[0]?.status).toBe('verified');
    expect(redCalls.every((c) => !c.prompt.includes('BLUE_SECRET_RISK_MARKER'))).toBe(true);
    expect(blueStepsByRound.some((s) => s.round === 2)).toBe(true);
  });

  it('REQ_015_05_engagement_blue_deadlock_cap_unlocks_submit_when_local_verify_cannot_succeed', async () => {
    const { container, ctx, targetRoot, worktreesRoot, fixturesRoot, targetId, hypothesis } = await setupPipelineEnv();

    const incident = await container.services.incidents.open(ctx, {
      source: 'audit',
      targetId,
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
      title: 'Blue deadlock cap check',
    });
    await container.services.incidents.patchDetail(ctx, incident.id, { hypothesis });
    await container.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'triaging' });
    await container.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'exploiting' });

    const findingKey = 'auth_bypass-1';
    const sessionShort = incident.id.replace(/[^A-Za-z0-9_-]/g, '').slice(-12);
    const wt = createFindingWorktree({
      repoRoot: targetRoot,
      worktreesRoot,
      sessionShort,
      findingId: findingKey,
      baseBranch: 'main',
    });

    await container.services.incidents.attachFinding(ctx, incident.id, {
      findingKey,
      title: 'Missing authorization on GET /accounts/:id',
      vulnClass: 'auth_bypass',
      severity: 'HIGH',
      branchName: wt.branchName,
      oracle: makeConfirmedOracle(findingKey),
    });
    await container.services.incidents.patchDetail(ctx, incident.id, {
      winningExploit: { findingId: findingKey, round: 0, exploit: makeRound0Exploit() },
    });
    await container.services.incidents.transition(ctx, incident.id, 'contained_remediating', {
      reason: 'confirmed',
      containmentMode: 'none',
    });

    let unlockedAfterVerifyFailures = false;
    let blueCalls = 0;
    const blueModel = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        const tools = toolNames(callOptions);
        const call = blueCalls++;
        if (call === 0) {
          expect(tools).not.toContain('submit_remediation_plan');
          return toolCallsResult([
            {
              toolCallId: 'dc-0',
              toolName: 'read_file_slice',
              input: { relativePath: 'src/routes/accounts.ts', startLine: 1, endLine: 20 },
            },
          ]);
        }
        if (call === 1) {
          return toolCallsResult([
            {
              toolCallId: 'dc-1',
              toolName: 'edit_file_block',
              input: {
                findingId: findingKey,
                relativePath: 'src/routes/accounts.ts',
                target: PARTIAL_PATCH_BLOCK_TARGET,
                replacement: COMPLETE_PATCH_BLOCK_REPLACEMENT,
              },
            },
          ]);
        }
        // Keep failing local verify via run_in_sandbox until deadlock cap unlocks submit_remediation_plan!
        if (call === 2) {
          expect(tools).not.toContain('submit_remediation_plan');
        }
        if (!tools.includes('submit_remediation_plan')) {
          return toolCallsResult([
            { toolCallId: `dc-${call}`, toolName: 'run_in_sandbox', input: { command: ['npm', 'test'] } },
          ]);
        }
        unlockedAfterVerifyFailures = true;
        return toolCallsResult([
          {
            toolCallId: `dc-${call}`,
            toolName: 'submit_remediation_plan',
            input: {
              strategy: 'code_mitigation',
              filesToChange: ['src/routes/accounts.ts'],
              risks: ['Local verify could not run in sandbox'],
              changeKind: 'stateless',
            },
          },
        ]);
      },
    });

    const redModel = new MockLanguageModelV3({
      doGenerate: async () =>
        toolCallsResult([
          { toolCallId: 'red-empty', toolName: 'submit_variants', input: { findingId: findingKey, round: 1, variants: [] } },
        ]),
    });

    const step = createEngagementStep({
      workers: container.services.workers,
      targets: container.repositories.securityTargets,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      resolveWorkerModel: async (_orgId, ref) => ({
        model: ref?.includes('fintech-superapp-tt77') ? blueModel : redModel,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-sonnet-4-5-v1',
        callSettings: {},
      }),
      sandbox: createHarnessSandbox({ testExitCode: 1 }),
      fixturesRoot,
      worktreesRoot,
      autonomyPolicies: { findActiveForTarget: async () => null },
    });

    const detail = await container.services.incidents.get(ctx, incident.id);
    await step.run({ ctx, incident: detail.incident, incidents: container.services.incidents });

    expect(unlockedAfterVerifyFailures).toBe(true);
    expect(blueCalls).toBeGreaterThanOrEqual(4);
  });

  it('REQ_015_05_engagement_runs_up_to_MAX_PARALLEL_FINDINGS_2_concurrently_with_deterministic_ordering', async () => {
    const { container, ctx, targetRoot, worktreesRoot, fixturesRoot, targetId, hypothesis } = await setupPipelineEnv();

    const incident = await container.services.incidents.open(ctx, {
      source: 'audit',
      targetId,
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
      title: 'Parallel findings pool test',
    });
    await container.services.incidents.patchDetail(ctx, incident.id, { hypothesis });
    await container.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'triaging' });
    await container.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'exploiting' });

    const sessionShort = incident.id.replace(/[^A-Za-z0-9_-]/g, '').slice(-12);
    const findingKeys = ['auth_bypass-1', 'auth_bypass-2', 'auth_bypass-3'] as const;
    for (const key of findingKeys) {
      const wt = createFindingWorktree({
        repoRoot: targetRoot,
        worktreesRoot,
        sessionShort,
        findingId: key,
        baseBranch: 'main',
      });
      await container.services.incidents.attachFinding(ctx, incident.id, {
        findingKey: key,
        title: `Finding ${key}`,
        vulnClass: 'auth_bypass',
        severity: 'HIGH',
        branchName: wt.branchName,
        oracle: makeConfirmedOracle(key),
      });
      await container.services.incidents.patchDetail(ctx, incident.id, {
        winningExploit: { findingId: key, round: 0, exploit: makeRound0Exploit(`exp-${key}`) },
      });
    }
    await container.services.incidents.transition(ctx, incident.id, 'contained_remediating', {
      reason: 'confirmed 3 findings',
      containmentMode: 'none',
    });

    const activeFindings = new Set<string>();
    let maxObservedConcurrent = 0;
    let resolveTwoActive: (() => void) | null = null;
    const twoActivePromise = new Promise<void>((resolve) => {
      resolveTwoActive = resolve;
    });

    const blueModel = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        const promptJson = JSON.stringify(callOptions.prompt);
        const tools = toolNames(callOptions);
        const key = findingKeys.find((k) => promptJson.includes(k)) ?? 'unknown';
        activeFindings.add(key);
        maxObservedConcurrent = Math.max(maxObservedConcurrent, activeFindings.size);
        if (activeFindings.size >= 2) {
          resolveTwoActive?.();
        }
        // Hold finding 1 briefly until a second finding overlaps (proves concurrent pool) and finishes slower than finding 2 (proves deterministic ordering).
        if (key === 'auth_bypass-1') {
          await Promise.race([twoActivePromise, new Promise<void>((r) => setTimeout(r, 40))]);
          await new Promise<void>((r) => setTimeout(r, 15));
        }

        if (!tools.includes('report_unpatchable')) {
          return toolCallsResult([
            {
              toolCallId: `read-${key}`,
              toolName: 'read_file_slice',
              input: { relativePath: 'src/routes/accounts.ts', startLine: 1, endLine: 20 },
            },
          ]);
        }

        activeFindings.delete(key);
        return toolCallsResult([
          {
            toolCallId: `unp-${key}`,
            toolName: 'report_unpatchable',
            input: { reason: `Escalate ${key}` },
          },
        ]);
      },
    });

    const redModel = new MockLanguageModelV3({ doGenerate: [] });

    const step = createEngagementStep({
      workers: container.services.workers,
      targets: container.repositories.securityTargets,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      resolveWorkerModel: async (_orgId, ref) => ({
        model: ref?.includes('fintech-superapp-tt77') ? blueModel : redModel,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-sonnet-4-5-v1',
        callSettings: {},
      }),
      sandbox: createHarnessSandbox({}),
      fixturesRoot,
      worktreesRoot,
      autonomyPolicies: { findActiveForTarget: async () => null },
    });

    const detail = await container.services.incidents.get(ctx, incident.id);
    const result = await step.run({ ctx, incident: detail.incident, incidents: container.services.incidents });

    // Bounded worker pool of MAX_PARALLEL_FINDINGS = 2 (never 1 sequential, never 3 unbounded)
    expect(maxObservedConcurrent).toBe(2);
    expect(result.kind).toBe('terminal');
    if (result.kind === 'terminal') {
      expect(result.status).toBe('escalated');
      // Deterministic ordering regardless of finding-2 finishing before finding-1
      const idx1 = result.reason.indexOf('auth_bypass-1');
      const idx2 = result.reason.indexOf('auth_bypass-2');
      const idx3 = result.reason.indexOf('auth_bypass-3');
      expect(idx1).toBeGreaterThanOrEqual(0);
      expect(idx1).toBeLessThan(idx2);
      expect(idx2).toBeLessThan(idx3);
    }
  });
});
