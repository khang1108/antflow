import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createContainer, type AppContainer } from '../../../container';
import type { CostTelemetry } from '../../../integrations/llm/costRecorder';
import { createFindingWorktree } from '../../../targets/targetRegistry';
import { auditHypothesisSchema, type AutonomyLevel, type TrustReport } from '../../../engine/contracts/incident';
import { targetManifestSchema, type AdvisoryReviewArtifact } from '../../../engine/contracts/types';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import { freezeImpactOracle } from '../arbiter/arbiter';
import {
  applyGatekeeperReview,
  applyGatekeeperVerdict,
  createGatekeeperReviewer,
  type GatekeeperVerdict,
} from './gatekeeperReview';

const VERDICTS: Array<GatekeeperVerdict | null> = ['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED', null];

function report(verdict: TrustReport['verdict'], autonomyLevel: AutonomyLevel | null): TrustReport {
  return {
    incidentId: 'inc_1',
    findingId: 'fnd_1',
    diffSha256: 'a'.repeat(64),
    verdict,
    gates: (['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'] as const).map((id) => ({ id, passed: verdict === 'verified', detail: 'd' })),
    changeClass: 'stateless',
    changeClassReasons: [],
    autonomyLevel,
    autonomyReason: autonomyLevel === 2 ? 'Policy opts stateless fixes into level 2' : null,
    warnings: [],
    advisoryReview: null,
    createdAt: '2026-11-25T00:00:00.000Z',
  };
}

function review(verdict: GatekeeperVerdict): AdvisoryReviewArtifact {
  return {
    workerId: 'wrk_gk',
    workerDisplayName: 'Security Gatekeeper',
    focusPolicyRef: 'docs/momo_shieldops_spec.md#D4',
    verdict,
    findings: [],
    summaryMarkdown: 'Reviewed.',
  };
}

describe('I-5 — the Security Gatekeeper can only lower autonomy', () => {
  it('BLOCK_RECOMMENDED moves level 2 to 3; nothing else changes level 2; level 3 always stays 3', () => {
    expect(applyGatekeeperVerdict(2, 'BLOCK_RECOMMENDED')).toBe(3);
    expect(applyGatekeeperVerdict(2, 'WARN_NEEDS_ATTENTION')).toBe(2);
    expect(applyGatekeeperVerdict(2, 'PASS_ADVISORY')).toBe(2);
    expect(applyGatekeeperVerdict(2, null)).toBe(2);
    for (const verdict of VERDICTS) expect(applyGatekeeperVerdict(3, verdict)).toBe(3);
  });

  it('never raises autonomy, for every (level, verdict) pair', () => {
    for (const level of [2, 3] as const) {
      for (const verdict of VERDICTS) expect(applyGatekeeperVerdict(level, verdict)).toBeGreaterThanOrEqual(level);
    }
  });

  it('a rejected Trust Gate stays rejected with its gates and diff untouched, whatever the verdict', () => {
    for (const level of [3, null] as const) {
      const failed = report('failed', level);
      for (const verdict of ['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED'] as const) {
        const next = applyGatekeeperReview(failed, review(verdict));
        expect(next.verdict).toBe('failed');
        expect(next.gates).toEqual(failed.gates);
        expect(next.diffSha256).toBe(failed.diffSha256);
        expect(next.autonomyLevel).toBe(level);
      }
    }
  });

  it('a missing review (model down) keeps the classifier level; a block records why', () => {
    const verified = report('verified', 2);
    expect(applyGatekeeperReview(verified, null)).toMatchObject({ autonomyLevel: 2, advisoryReview: null, verdict: 'verified' });
    const blocked = applyGatekeeperReview(verified, review('BLOCK_RECOMMENDED'));
    expect(blocked).toMatchObject({ autonomyLevel: 3, verdict: 'verified', changeClass: 'stateless' });
    expect(blocked.autonomyReason).toMatch(/Gatekeeper/);
    expect(blocked.warnings).toContain('Security Gatekeeper: BLOCK_RECOMMENDED');
    expect(blocked.advisoryReview?.verdict).toBe('BLOCK_RECOMMENDED');
  });
});

function gkToolCallsResult(
  calls: Array<{ toolCallId: string; toolName: string; input: unknown }>,
  inputTokens = 110,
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

function gkToolNamesSent(model: MockLanguageModelV3, callIndex: number): string[] {
  const call = model.doGenerateCalls[callIndex];
  return (call?.tools ?? []).map((t) => t.name).sort();
}

describe('REQ-016 — Security Gatekeeper runs multi-step runWorkerLoop with read-only tools & costRecorder', () => {
  const tempDirs: string[] = [];
  const containers: AppContainer[] = [];

  afterEach(async () => {
    while (containers.length > 0) await containers.pop()!.close();
    while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
  });

  async function setupGatekeeperEnv() {
    const baseDir = mkdtempSync(path.join(tmpdir(), 'antflow-gk-'));
    tempDirs.push(baseDir);
    const fixturesRoot = path.join(baseDir, 'targets');
    const worktreesRoot = path.join(baseDir, '.antflow-worktrees');
    const worktreePath = path.join(worktreesRoot, 'fix-sess1-fnd1');
    mkdirSync(path.join(worktreePath, 'src', 'routes'), { recursive: true });
    writeFileSync(
      path.join(worktreePath, 'src', 'routes', 'accounts.ts'),
      [
        'function requireAuth(_req: any, _res: any, next: any) { next(); }',
        'function getAccountHandler(req: any, res: any) {',
        '  return res.json({ accountId: req.params.id });',
        '}',
        'function exportAccountsHandler(_req: any, res: any) {',
        '  return res.json({ all: true });',
        '}',
        'export function registerAccounts(app: any) {',
        '  app.get("/accounts/:id", requireAuth, getAccountHandler);',
        '  app.get("/accounts/export", exportAccountsHandler);',
        '}',
      ].join('\n'),
      'utf-8',
    );

    const container = createContainer({ dbPath: ':memory:', fixturesRoot });
    containers.push(container);
    await container.jobs.outboxDispatcher.stop();

    const signed = await container.services.auth.signUp(
      {
        orgName: 'GK Org',
        email: 'owner@gk.dev',
        displayName: 'GK Owner',
        password: 'StrongPassword!123',
      },
      { correlationId: 'corr-gk' },
    );
    const ctx = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'corr-gk',
    };
    const incident = await container.services.incidents.open(ctx, {
      source: 'audit',
      targetId: 'finledger-pay',
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
      title: 'GK review test',
    });

    return { container, ctx, incident, worktreesRoot, worktreePath };
  }

  it('REQ_016_gatekeeper_runs_multi_step_worker_loop_with_readonly_code_graph_and_file_slice', async () => {
    const { container, ctx, incident, worktreesRoot, worktreePath } = await setupGatekeeperEnv();

    const model = new MockLanguageModelV3({
      doGenerate: [
        gkToolCallsResult([
          {
            toolCallId: 'gk1',
            toolName: 'query_code_graph',
            input: { query: 'sibling_handlers', filter: 'accounts' },
          },
        ]),
        gkToolCallsResult([
          {
            toolCallId: 'gk2',
            toolName: 'read_file_slice',
            input: { relativePath: 'src/routes/accounts.ts', mode: 'ast_block', targetLine: 9 },
          },
        ]),
        gkToolCallsResult([
          {
            toolCallId: 'gk3',
            toolName: 'emit_review',
            input: {
              focusPolicyRef: 'docs/momo_shieldops_spec.md#D4',
              verdict: 'WARN_NEEDS_ATTENTION',
              findings: [
                {
                  severity: 'WARN',
                  category: 'auth_symmetry',
                  summary: 'Sibling /accounts/export handler lacks requireAuth middleware.',
                },
              ],
              summaryMarkdown: 'Sibling handler /accounts/export is missing requireAuth.',
            },
          },
        ]),
      ],
    });

    const reviewer = createGatekeeperReviewer({
      workers: container.services.workers,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      worktreesRoot,
      resolveWorkerModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
    });

    const result = await reviewer.review(ctx, {
      incidentId: incident.id,
      findingId: 'fnd_1',
      findingTitle: 'Missing guard on /accounts/:id',
      vulnClass: 'auth_bypass',
      worktreePath,
      accountableHumanId: ctx.actorId,
      diff: '--- a/src/routes/accounts.ts\n+++ b/src/routes/accounts.ts\n@@ -9 +9 @@\n+  app.get("/accounts/:id", requireAuth, getAccountHandler);\n',
      report: report('verified', 2),
    });

    expect(result?.verdict).toBe('WARN_NEEDS_ATTENTION');
    expect(model.doGenerateCalls).toHaveLength(3);

    const step0Tools = gkToolNamesSent(model, 0);
    expect(step0Tools).toEqual(['emit_review', 'query_code_graph', 'read_file_slice']);

    // Step 1 sees real sibling_handlers output from buildSecurityCodeGraph(worktreePath)
    const step1Prompt = JSON.stringify(model.doGenerateCalls[1]?.prompt ?? []);
    expect(step1Prompt).toContain('/accounts/export');

    // Step 2 sees full AST block / return statements from read_file_slice
    const step2Prompt = JSON.stringify(model.doGenerateCalls[2]?.prompt ?? []);
    expect(step2Prompt).toContain('returnStatements');
    expect(step2Prompt).toContain('registerAccounts');
  });

  it('REQ_016_gatekeeper_enforces_workspace_files_read_iam_and_audits_denial', async () => {
    const { container, ctx, incident, worktreesRoot, worktreePath } = await setupGatekeeperEnv();

    // Ensure gatekeeper worker exists, then add explicit deny on workspace:files:read
    const workersList = await container.services.workers.listWorkers(ctx);
    const gkWorker = workersList.find((w) => w.roleTitle === 'Security Gatekeeper')!;
    await container.repositories.capabilityGrants.createMany(ctx, gkWorker.id, [
      {
        effect: 'deny',
        actionScope: 'workspace:files:read',
        resourceScope: `workspace:${worktreesRoot}/*`,
        conditions: {},
        policyVersion: 'iam-policy.v1',
        expiresAt: null,
      },
    ]);

    const model = new MockLanguageModelV3({
      doGenerate: [
        gkToolCallsResult([
          {
            toolCallId: 'gk-deny',
            toolName: 'emit_review',
            input: {
              focusPolicyRef: 'docs/momo_shieldops_spec.md#D4',
              verdict: 'PASS_ADVISORY',
              findings: [],
              summaryMarkdown: 'Should never execute',
            },
          },
        ]),
      ],
    });

    const reviewer = createGatekeeperReviewer({
      workers: container.services.workers,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      worktreesRoot,
      resolveWorkerModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
    });

    const result = await reviewer.review(ctx, {
      incidentId: incident.id,
      findingId: 'fnd_1',
      findingTitle: 'Denied gatekeeper check',
      vulnClass: 'auth_bypass',
      worktreePath,
      accountableHumanId: ctx.actorId,
      diff: 'diff',
      report: report('verified', 2),
    });

    expect(result).toBeNull();
    expect(model.doGenerateCalls).toHaveLength(0);
    const audits = await container.repositories.audits.listByOrg(ctx.orgId);
    expect(audits.some((a) => a.action === 'workspace:files:read' && a.outcome === 'denied')).toBe(true);

    // Also verify in-loop read_file_slice enforces path containment + IAM auditing for sensitive paths (.env)
    const allowedEnv = await setupGatekeeperEnv();
    writeFileSync(path.join(allowedEnv.worktreePath, '.env'), 'SECRET=top-secret\n', 'utf-8');
    const sensitiveAttemptModel = new MockLanguageModelV3({
      doGenerate: [
        gkToolCallsResult([
          {
            toolCallId: 'gk-env',
            toolName: 'read_file_slice',
            input: { relativePath: '.env', startLine: 1, endLine: 5 },
          },
        ]),
        gkToolCallsResult([
          {
            toolCallId: 'gk-after-env',
            toolName: 'emit_review',
            input: {
              focusPolicyRef: 'docs/momo_shieldops_spec.md#D4',
              verdict: 'PASS_ADVISORY',
              findings: [],
              summaryMarkdown: 'Reviewed after denied .env read.',
            },
          },
        ]),
      ],
    });
    const allowedReviewer = createGatekeeperReviewer({
      workers: allowedEnv.container.services.workers,
      capabilityGrantRepository: allowedEnv.container.repositories.capabilityGrants,
      auditRepository: allowedEnv.container.repositories.audits,
      clock: allowedEnv.container.security.clock,
      worktreesRoot: allowedEnv.worktreesRoot,
      resolveWorkerModel: async () => ({
        model: sensitiveAttemptModel,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
    });

    const allowedResult = await allowedReviewer.review(allowedEnv.ctx, {
      incidentId: allowedEnv.incident.id,
      findingId: 'fnd_env',
      findingTitle: 'Env containment check',
      vulnClass: 'auth_bypass',
      worktreePath: allowedEnv.worktreePath,
      accountableHumanId: allowedEnv.ctx.actorId,
      diff: 'diff',
      report: report('verified', 2),
    });

    expect(allowedResult?.verdict).toBe('PASS_ADVISORY');
    expect(sensitiveAttemptModel.doGenerateCalls).toHaveLength(2);
    const allowedAudits = await allowedEnv.container.repositories.audits.listByOrg(allowedEnv.ctx.orgId);
    expect(
      allowedAudits.some(
        (a) =>
          a.action === 'workspace:files:read' &&
          a.outcome === 'denied' &&
          a.evidence.reason === 'blocked_after_grant',
      ),
    ).toBe(true);
  });

  it('REQ_016_gatekeeper_records_cost_telemetry_thinking_and_llm_usage_under_security_gatekeeper_role', async () => {
    const { container, ctx, incident, worktreesRoot, worktreePath } = await setupGatekeeperEnv();

    const model = new MockLanguageModelV3({
      doGenerate: [
        gkToolCallsResult(
          [{ toolCallId: 'gk-t1', toolName: 'query_code_graph', input: { query: 'overview' } }],
          120,
          25,
        ),
        gkToolCallsResult(
          [
            {
              toolCallId: 'gk-t2',
              toolName: 'emit_review',
              input: {
                focusPolicyRef: 'docs/momo_shieldops_spec.md#D4',
                verdict: 'PASS_ADVISORY',
                findings: [],
                summaryMarkdown: 'Looks clean.',
              },
            },
          ],
          150,
          40,
        ),
      ],
    });

    const emitThinkingSpy = vi.fn(container.services.costRecorder.emitThinking);
    const recordLlmUsageSpy = vi.fn(container.services.costRecorder.recordLlmUsage);
    const costRecorder: CostTelemetry = {
      emitThinking: emitThinkingSpy,
      recordLlmUsage: recordLlmUsageSpy,
      recordSandboxRun: container.services.costRecorder.recordSandboxRun,
    };

    const reviewer = createGatekeeperReviewer({
      workers: container.services.workers,
      capabilityGrantRepository: container.repositories.capabilityGrants,
      auditRepository: container.repositories.audits,
      clock: container.security.clock,
      worktreesRoot,
      resolveWorkerModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
        callSettings: {},
      }),
      costRecorder,
    });

    const result = await reviewer.review(ctx, {
      incidentId: incident.id,
      findingId: 'fnd_1',
      findingTitle: 'Telemetry check',
      vulnClass: 'auth_bypass',
      worktreePath,
      accountableHumanId: ctx.actorId,
      diff: 'diff',
      report: report('verified', 2),
    });

    expect(result?.verdict).toBe('PASS_ADVISORY');
    expect(emitThinkingSpy).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        incidentId: incident.id,
        phase: 'started',
        role: 'security-gatekeeper',
        findingId: 'fnd_1',
      }),
    );
    expect(emitThinkingSpy).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        incidentId: incident.id,
        phase: 'finished',
        role: 'security-gatekeeper',
        findingId: 'fnd_1',
      }),
    );
    expect(recordLlmUsageSpy).toHaveBeenCalled();

    const cost = await container.services.costRecorder.getIncidentCost(ctx, incident.id);
    const gkBucket = cost.byRole.find((b) => b.role === 'security-gatekeeper');
    expect(gkBucket).toBeDefined();
    expect(gkBucket?.inputTokens).toBe(270);
    expect(gkBucket?.outputTokens).toBe(65);
  });

  it('REQ_016_container_wires_costRecorder_into_gatekeeper_reviewer', async () => {
    const baseDir = mkdtempSync(path.join(tmpdir(), 'antflow-gk-container-'));
    tempDirs.push(baseDir);
    const fixturesRoot = path.join(baseDir, 'targets');
    const targetId = 'gk-wire-target';
    const targetRoot = path.join(fixturesRoot, targetId);
    const worktreesRoot = path.join(baseDir, '.antflow-worktrees');
    mkdirSync(path.join(targetRoot, 'src', 'routes'), { recursive: true });

    const manifest = targetManifestSchema.parse({
      targetId,
      displayName: 'GK Wire Target',
      repoRef: 'https://example.com/gk-wire.git',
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
    writeFileSync(path.join(targetRoot, 'antflow.target.json'), JSON.stringify(manifest), 'utf-8');
    writeFileSync(path.join(targetRoot, '.env.sandbox'), 'DUMMY=1\n', 'utf-8');
    writeFileSync(path.join(targetRoot, 'package.json'), '{"name":"gk-wire","version":"1.0.0"}\n', 'utf-8');
    const origCode = [
      'export function getItem(req: any, res: any) {',
      '  return res.json({ id: req.params.id });',
      '}',
      'export function register(app: any) {',
      "  app.get('/items/:id', getItem);",
      '}',
    ].join('\n');
    const patchedCode = [
      'export function getItem(req: any, res: any) {',
      '  if (!req.userId) return res.status(403).json({});',
      '  return res.json({ id: req.params.id });',
      '}',
      'export function register(app: any) {',
      "  app.get('/items/:id', getItem);",
      '}',
    ].join('\n');
    writeFileSync(path.join(targetRoot, 'src', 'routes', 'items.ts'), origCode, 'utf-8');
    execSync('git init -q -b main', { cwd: targetRoot });
    execSync('git config user.email test@example.com', { cwd: targetRoot });
    execSync('git config user.name Test', { cwd: targetRoot });
    execSync('git add -A && git commit -q -m init', { cwd: targetRoot });

    const blueModel = new MockLanguageModelV3({
      doGenerate: async (opts) => {
        const tools = (opts.tools ?? []).map((t) => t.name);
        const prompt = JSON.stringify(opts.prompt);
        if (!tools.includes('edit_file_block')) {
          return gkToolCallsResult([
            { toolCallId: 'bw0', toolName: 'read_file_slice', input: { relativePath: 'src/routes/items.ts', startLine: 1, endLine: 10 } },
          ]);
        }
        if (!prompt.includes('!req.userId')) {
          return gkToolCallsResult([
            {
              toolCallId: 'bw1',
              toolName: 'edit_file_block',
              input: {
                findingId: 'auth_bypass-1',
                relativePath: 'src/routes/items.ts',
                target: 'export function getItem(req: any, res: any) {\n  return res.json({ id: req.params.id });\n}',
                replacement: patchedCode.split('\n').slice(0, 4).join('\n'),
              },
            },
          ]);
        }
        if (!tools.includes('submit_remediation_plan')) {
          return gkToolCallsResult([
            { toolCallId: 'bw2', toolName: 'run_in_sandbox', input: { command: ['npm', 'test'] } },
          ]);
        }
        return gkToolCallsResult([
          {
            toolCallId: 'bw3',
            toolName: 'submit_remediation_plan',
            input: {
              strategy: 'code_mitigation',
              filesToChange: ['src/routes/items.ts'],
              risks: ['None'],
              changeKind: 'stateless',
            },
          },
        ]);
      },
    });
    const redModel = new MockLanguageModelV3({
      doGenerate: async () =>
        gkToolCallsResult([
          { toolCallId: 'rw0', toolName: 'submit_variants', input: { findingId: 'auth_bypass-1', round: 1, variants: [] } },
        ]),
    });
    const gkModel = new MockLanguageModelV3({
      doGenerate: async () =>
        gkToolCallsResult(
          [
            {
              toolCallId: 'gkw0',
              toolName: 'emit_review',
              input: {
                focusPolicyRef: 'docs/momo_shieldops_spec.md#D4',
                verdict: 'PASS_ADVISORY',
                findings: [],
                summaryMarkdown: 'Clean fix.',
              },
            },
          ],
          130,
          35,
        ),
    });

    const sandbox: SandboxExecutor = {
      async checkHealth() {
        return { status: 'ok' };
      },
      async run(runOpts) {
        if (runOpts.command[0] === 'node' && runOpts.command[2]) {
          const itemsPath = path.join(runOpts.hostWorkdir, 'src', 'routes', 'items.ts');
          const patched = existsSync(itemsPath) && readFileSync(itemsPath, 'utf-8').includes('!req.userId');
          const cfg = JSON.parse(readFileSync(path.join(runOpts.hostWorkdir, runOpts.command[2]), 'utf-8')) as {
            mode?: string;
            requests?: Array<{ path?: string }>;
          };
          if (cfg.mode === 'probe') {
            return {
              exitCode: 0,
              stdout: 'ANTFLOW_SCENARIO_RESULT:' + JSON.stringify({ ok: true, mode: 'probe', responses: [], healthAliveAfter: true }),
              stderr: '',
              timedOut: false,
              durationMs: 2,
              isolated: true,
            };
          }
          const isHealth = cfg.requests?.[0]?.path === '/health';
          return {
            exitCode: 0,
            stdout:
              'ANTFLOW_SCENARIO_RESULT:' +
              JSON.stringify({
                ok: true,
                impactBefore: false,
                impactAfter: isHealth ? false : !patched,
                responses: [{ index: 0, status: isHealth ? 200 : patched ? 403 : 200, bodyPreview: '{}' }],
                healthAliveAfter: true,
              }),
            stderr: '',
            timedOut: false,
            durationMs: 2,
            isolated: true,
          };
        }
        return { exitCode: 0, stdout: 'ok', stderr: '', timedOut: false, durationMs: 2, isolated: true };
      },
    };

    const container = createContainer({
      dbPath: ':memory:',
      fixturesRoot,
      sandbox,
      resolveWorkerModel: async (_orgId, ref) => {
        const model = ref?.includes('prototype-pollution')
          ? redModel
          : ref?.includes('owasp-deep')
            ? blueModel
            : gkModel;
        return {
          model,
          providerConfigId: 'cfg_1',
          provider: 'bedrock',
          modelId: 'us.anthropic.claude-haiku-4-5-20251001-v1:0',
          callSettings: {},
        };
      },
    });
    containers.push(container);
    await container.jobs.outboxDispatcher.stop();

    const signed = await container.services.auth.signUp(
      { orgName: 'GK Wire', email: 'owner@gkwire.dev', displayName: 'Owner', password: 'StrongPassword!123' },
      { correlationId: 'corr-gkw' },
    );
    const ctx = { orgId: signed.session.organization.id, actorId: signed.session.principal.id, correlationId: 'corr-gkw' };
    await container.repositories.securityTargets.create(ctx, {
      manifest,
      ownerPrincipalId: ctx.actorId,
      nowIso: '2026-11-26T00:00:00.000Z',
    });

    const hypothesis = auditHypothesisSchema.parse({
      id: 'hyp-gk-wire',
      origin: 'recon',
      title: 'Missing auth on GET /items/:id',
      cweId: 'CWE-639',
      severity: 'HIGH',
      attackVector: 'Unauthenticated GET /items/2',
      affectedFiles: ['src/routes/items.ts'],
      entrypoints: [{ kind: 'http_route', methodOrAction: 'GET /items/:id', location: 'src/routes/items.ts:5' }],
    });
    const incident = await container.services.incidents.open(ctx, {
      source: 'audit',
      targetId,
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
      title: 'GK container wiring test',
    });
    await container.services.incidents.patchDetail(ctx, incident.id, { hypothesis });
    await container.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'triaging' });
    await container.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'exploiting' });

    const sessionShort = incident.id.replace(/[^A-Za-z0-9_-]/g, '').slice(-12);
    const wt = createFindingWorktree({
      repoRoot: targetRoot,
      worktreesRoot,
      sessionShort,
      findingId: 'auth_bypass-1',
      baseBranch: 'main',
    });
    const oracle = freezeImpactOracle({
      findingId: 'auth_bypass-1',
      spec: { probes: [], responseProbes: [{ requestIndex: 0, status: 200 }], combinator: 'all' },
      clean: false,
      exploited: true,
      nowIso: '2026-11-26T00:00:00.000Z',
    });
    await container.services.incidents.attachFinding(ctx, incident.id, {
      findingKey: 'auth_bypass-1',
      title: 'Missing auth on GET /items/:id',
      vulnClass: 'auth_bypass',
      severity: 'HIGH',
      branchName: wt.branchName,
      oracle,
    });
    await container.services.incidents.patchDetail(ctx, incident.id, {
      winningExploit: {
        findingId: 'auth_bypass-1',
        round: 0,
        exploit: { id: 'exp-1', description: 'GET item', requests: [{ method: 'GET', path: '/items/2' }] },
      },
    });
    await container.services.incidents.transition(ctx, incident.id, 'contained_remediating', {
      reason: 'confirmed',
      containmentMode: 'none',
    });

    await container.jobs.incidentPipeline.runNow(ctx.orgId, incident.id);

    const cost = await container.services.costRecorder.getIncidentCost(ctx, incident.id);
    const gkBucket = cost.byRole.find((b) => b.role === 'security-gatekeeper');
    expect(gkBucket).toBeDefined();
    expect(gkBucket?.inputTokens).toBe(130);
    expect(gkBucket?.outputTokens).toBe(35);
  });
});

