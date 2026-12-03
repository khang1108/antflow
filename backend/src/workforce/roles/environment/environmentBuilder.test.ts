import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { LanguageModelV3CallOptions, LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvironmentPlan } from '../../../contracts/environmentPlan';
import { targetManifestSchema, type TargetManifest } from '../../../contracts/types';
import { createAuditRepository } from '../../../core/auditRepository';
import type { RequestContext } from '../../../core/context';
import { NotFoundError, ValidationError } from '../../../core/errors';
import { createJobQueue } from '../../../core/queue/jobQueue';
import { createVaultCrypto, SystemClock } from '../../../core/security';
import { createDatabaseClient, type DatabaseClient } from '../../../db/client';
import type { SandboxExecutor, SandboxServiceOptions } from '../../../engine/sandbox/dockerSandbox';
import { resolveSidecarEnvAssignments, type StartSidecarsFn } from '../../../engine/sandbox/sidecars';
import type { TargetSandboxImageBuilder } from '../../../engine/sandbox/targetImageBuilder';
import { AgentDisabledError } from '../../../platform/agents/agentSettings.service';
import { createOrganizationRepository } from '../../../platform/auth/organization.repository';
import { encryptTargetDotEnv } from '../../../platform/targets/targetEnvVault';
import { createSecurityTargetsRepository } from '../../../platform/targets/targets.repository';
import {
  createEnvironmentBuilderService,
  ENVIRONMENT_BUILDER_AGENT,
} from './environmentBuilder';

const ORG_ID = 'org_1';
const ACTOR_ID = 'usr_admin_1';
const TARGET_ID = 'lunary-demo';
const FIXED_NOW = new Date('2026-12-03T01:00:00.000Z');

function toolCallResult(
  toolName: string,
  input: unknown,
  toolCallId: string,
): LanguageModelV3GenerateResult {
  return {
    content: [{ type: 'tool-call', toolCallId, toolName, input: JSON.stringify(input) }],
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 10, text: 10, reasoning: 0 },
    },
    warnings: [],
  };
}

function textStopResult(text: string): LanguageModelV3GenerateResult {
  return {
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 15, noCache: 15, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 8, text: 8, reasoning: 0 },
    },
    warnings: [],
  };
}

function scriptedModel(steps: LanguageModelV3GenerateResult[]): {
  model: MockLanguageModelV3;
  calls: LanguageModelV3CallOptions[];
} {
  let idx = 0;
  const calls: LanguageModelV3CallOptions[] = [];
  const model = new MockLanguageModelV3({
    doGenerate: async (opts) => {
      calls.push(opts);
      const step = steps[idx];
      idx += 1;
      return step ?? textStopResult('Done.');
    },
  });
  return { model, calls };
}

function makeStarterManifest(overrides: Partial<TargetManifest> = {}): TargetManifest {
  return targetManifestSchema.parse({
    targetId: TARGET_ID,
    displayName: 'Lunary Demo',
    repoRef: 'https://github.com/acme/lunary-demo.git',
    baseBranch: 'main',
    runtime: {
      language: 'node_ts',
      startCommand: 'npm run start',
      healthUrl: 'http://127.0.0.1:3000/healthz',
      testCommand: 'npm test',
      envFile: '.env.sandbox',
    },
    defaultSkillPacks: ['owasp-deep'],
    ...overrides,
  });
}

describe('environmentBuilder', () => {
  let rootDir: string;
  let targetsRoot: string;
  let worktreesRoot: string;
  let targetDir: string;
  let dbClient: DatabaseClient;

  const ctx: RequestContext = {
    orgId: ORG_ID,
    actorId: ACTOR_ID,
    correlationId: 'corr-env-builder-1',
  };

  beforeEach(async () => {
    rootDir = mkdtempSync(path.join(tmpdir(), 'antflow-env-builder-'));
    targetsRoot = path.join(rootDir, 'targets');
    worktreesRoot = path.join(rootDir, 'worktrees');
    targetDir = path.join(targetsRoot, TARGET_ID);
    mkdirSync(path.join(targetDir, 'packages', 'db'), { recursive: true });
    mkdirSync(worktreesRoot, { recursive: true });

    writeFileSync(
      path.join(targetDir, 'package.json'),
      JSON.stringify({ name: 'lunary-demo', scripts: { start: 'node index.js', test: 'vitest run' } }),
      'utf-8',
    );
    writeFileSync(path.join(targetDir, 'packages', 'db', 'init.sql'), 'CREATE TABLE users (id INT);\n', 'utf-8');
    writeFileSync(
      path.join(targetDir, '.env.example'),
      'STRIPE_KEY=pk_test_example_value_never_copy_123456\nDATABASE_URL=postgres://localhost/app\nPORT=3333\n',
      'utf-8',
    );

    dbClient = createDatabaseClient(':memory:');
    const orgRepo = createOrganizationRepository(dbClient);
    await orgRepo.ensureOrganization({ id: ORG_ID, name: 'Test Org' });
    await orgRepo.ensurePrincipal({
      id: ACTOR_ID,
      orgId: ORG_ID,
      email: 'admin@test.local',
      displayName: 'Admin',
      roles: ['org_admin'],
      authSource: 'local',
    });
  });

  afterEach(() => {
    dbClient.close();
    rmSync(rootDir, { recursive: true, force: true });
  });

  function makeFakeSandbox(options?: {
    bootFailsOnAttempt?: number;
    logsTailText?: string;
  }) {
    let startCount = 0;
    const started: SandboxServiceOptions[] = [];
    const sandbox: SandboxExecutor = {
      run: vi.fn(),
      checkHealth: vi.fn(async () => ({ status: 'ok' as const })),
      startService: vi.fn(async (opts: SandboxServiceOptions) => {
        startCount += 1;
        started.push(opts);
        return {
          containerId: `c${String(startCount).padStart(11, '0')}`,
          stop: vi.fn(async () => {}),
          logsTail: vi.fn(async () => options?.logsTailText ?? ''),
        };
      }),
      createSystemNetwork: vi.fn(async () => ({
        name: 'antflow-sys-0123456789abcdef',
        remove: vi.fn(async () => {}),
      })),
    };
    const probeRunning = vi.fn(
      async (_sandbox: SandboxExecutor, input: { systemMember?: { members?: Readonly<Record<string, number>> } }) => {
        const isReadinessProbe = input.systemMember?.members === undefined;
        if (isReadinessProbe && options?.bootFailsOnAttempt && startCount === options.bootFailsOnAttempt) {
          throw new Error('ECONNREFUSED postgres:5432');
        }
        return {
          ok: true as const,
          responses: [{ index: 0, status: 200, bodyPreview: '{"ok":true}' }],
          healthAliveAfter: true,
        };
      },
    );
    return { sandbox, started, probeRunning };
  }

  it('happy path: inspects repo, recovers from boot failure on retry with postgres + initSql, and stores ready proposal without mutating saved config', async () => {
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const audits = createAuditRepository(dbClient);
    const starterYaml = 'version: 1\nservice:\n  name: Lunary Demo\n  language: node_ts\nrun:\n  command: npm run start\ntest:\n  command: npm test\n';
    const starterManifest = makeStarterManifest();

    await targetsRepo.create(ctx, {
      manifest: starterManifest,
      ownerPrincipalId: ACTOR_ID,
      nowIso: FIXED_NOW.toISOString(),
      pipelineYaml: starterYaml,
    });

    const badPlan: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm ci'],
      run: { command: 'node index.js', port: 3333, healthcheck: '/healthz' },
      env: [{ name: 'PORT', value: '3333' }],
      services: [],
      allowScripts: [],
    };
    const workingPlan: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm ci'],
      run: { command: 'node index.js', port: 3333, healthcheck: '/healthz' },
      env: [
        { name: 'PORT', value: '3333' },
        { name: 'DATABASE_URL', from: 'sidecar' },
        { name: 'STRIPE_KEY' },
      ],
      services: [{ kind: 'postgres', initSql: 'packages/db/init.sql' }],
      allowScripts: ['bcrypt'],
    };

    const { model, calls } = scriptedModel([
      toolCallResult('list_repo_tree', {}, 'c1'),
      toolCallResult('read_file_slice', { relativePath: 'package.json' }, 'c2'),
      toolCallResult('try_environment', badPlan, 'c3'),
      toolCallResult('try_environment', workingPlan, 'c4'),
      toolCallResult('finish_task', { plan: workingPlan, summary: 'Verified with postgres sidecar' }, 'c5'),
    ]);

    const { sandbox, probeRunning } = makeFakeSandbox({ bootFailsOnAttempt: 1 });
    const ensureTargetImage = vi.fn(async () => ({
      imageTag: 'antflow-target-lunary-demo:1234567890ab',
      cacheHit: false,
      built: true,
      durationMs: 50,
    }));
    const startSidecarsMock = vi.fn<StartSidecarsFn>(async () => ({
      urls: { postgres: 'postgresql://antflow:pw123456@postgres:5432/app' },
      secrets: ['pw123456', 'postgresql://antflow:pw123456@postgres:5432/app'],
      envFor: (keys) => resolveSidecarEnvAssignments({ postgres: 'postgresql://antflow:pw123456@postgres:5432/app' }, keys),
      logsTail: async () => '',
      stop: vi.fn(async () => {}),
    }));

    const service = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: { now: () => FIXED_NOW },
      jobQueue: createJobQueue(),
      resolveAgentModel: async (_orgId, agent) => {
        expect(agent.name).toBe(ENVIRONMENT_BUILDER_AGENT);
        return {
          model,
          providerConfigId: 'cfg_1',
          provider: 'bedrock',
          modelId: 'sonnet',
          callSettings: {},
        };
      },
      sandbox,
      targetImageBuilder: { ensureTargetImage } as unknown as TargetSandboxImageBuilder,
      targetsRoot,
      worktreesRoot,
      startSidecars: startSidecarsMock,
      probeRunning: probeRunning as never,
    });

    const proposal = await service.runForTarget(ctx, TARGET_ID);
    expect(proposal.status).toBe('ready');
    expect(proposal.triesUsed).toBe(2);
    expect(proposal.lastStage).toBe('health');
    expect(proposal.missingEnvKeys).toEqual(['STRIPE_KEY']);
    expect(proposal.proposedPipelineYaml).toContain('services:');
    expect(proposal.proposedPipelineYaml).toContain('initSql: packages/db/init.sql');
    expect(proposal.proposedPipelineYaml).toContain('allowScripts:');
    expect(proposal.proposedPipelineYaml).toContain('bcrypt');

    // Only key names from .env.example were passed in prompt, never example values.
    const initialPromptText = JSON.stringify(calls[0]!.prompt);
    expect(initialPromptText).toContain('STRIPE_KEY');
    expect(initialPromptText).not.toContain('pk_test_example_value_never_copy_123456');

    // Saved target config MUST remain untouched until human clicks Save.
    const stored = await targetsRepo.getByTargetId(ORG_ID, TARGET_ID);
    expect(stored?.pipelineYaml).toBe(starterYaml);
    expect(stored?.manifest).toEqual(starterManifest);
    expect(stored?.environmentProposal).toEqual(proposal);
  });

  it('failure path: 3 failed try_environment calls store status=failed, triesUsed=3, redacted lastLog, and leave starter pipelineYaml untouched', async () => {
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const audits = createAuditRepository(dbClient);
    const starterYaml = 'version: 1\nservice:\n  name: Lunary Demo\n  language: node_ts\nrun:\n  command: npm run start\ntest:\n  command: npm test\n';
    await targetsRepo.create(ctx, {
      manifest: makeStarterManifest(),
      ownerPrincipalId: ACTOR_ID,
      nowIso: FIXED_NOW.toISOString(),
      pipelineYaml: starterYaml,
    });

    const plan: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm ci'],
      run: { command: 'node index.js', port: 3000, healthcheck: '/healthz' },
      env: [],
      services: [],
      allowScripts: [],
    };

    const { model } = scriptedModel([
      toolCallResult('try_environment', plan, 'f1'),
      toolCallResult('try_environment', plan, 'f2'),
      toolCallResult('try_environment', plan, 'f3'),
      textStopResult('All 3 attempts failed; human input required.'),
    ]);

    const { sandbox, probeRunning } = makeFakeSandbox();
    const failProbe = vi.fn(async (_s: SandboxExecutor, input: { systemMember?: { members?: Readonly<Record<string, number>> } }) => {
      if (input.systemMember?.members === undefined) {
        return { ok: true as const, responses: [{ index: 0, status: 200, bodyPreview: 'ok' }], healthAliveAfter: true };
      }
      return {
        ok: true as const,
        responses: [{ index: 0, status: 503, bodyPreview: 'DB unavailable org_secret_abc_999' }],
        healthAliveAfter: false,
      };
    });
    void probeRunning;

    const service = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: { now: () => FIXED_NOW },
      jobQueue: createJobQueue(),
      resolveAgentModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'sonnet',
        callSettings: {},
      }),
      collectOrgSecrets: async () => ['org_secret_abc_999'],
      sandbox,
      targetsRoot,
      worktreesRoot,
      probeRunning: failProbe as never,
    });

    const proposal = await service.runForTarget(ctx, TARGET_ID);
    expect(proposal.status).toBe('failed');
    expect(proposal.triesUsed).toBe(3);
    expect(proposal.lastStage).toBe('health');
    expect(proposal.lastLog).toContain('[REDACTED]');
    expect(proposal.lastLog).not.toContain('org_secret_abc_999');
    expect(proposal.plan).toBeNull();
    expect(proposal.proposedPipelineYaml).toBeNull();

    const stored = await targetsRepo.getByTargetId(ORG_ID, TARGET_ID);
    expect(stored?.pipelineYaml).toBe(starterYaml);
    expect(stored?.environmentProposal?.status).toBe('failed');
  });

  it('security invariant: vaulted secret + sidecar credential echoed in logs NEVER appear in try_environment output or stored lastLog', async () => {
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const audits = createAuditRepository(dbClient);
    const vaultCrypto = createVaultCrypto({ inMemory: true });
    const vaultedSecret = 'vault_live_secret_token_987654';
    const sidecarSecret = 'sidecar_gen_pass_654321';
    const sidecarUrl = `postgresql://antflow:${sidecarSecret}@postgres:5432/app`;

    const encrypted = encryptTargetDotEnv(vaultCrypto, `STRIPE_KEY=${vaultedSecret}\n`);
    await targetsRepo.create(ctx, {
      manifest: makeStarterManifest(),
      ownerPrincipalId: ACTOR_ID,
      nowIso: FIXED_NOW.toISOString(),
      pipelineYaml: 'version: 1\nservice:\n  name: Lunary Demo\n  language: node_ts\nrun:\n  command: npm run start\ntest:\n  command: npm test\n',
      encryptedEnvText: encrypted.encryptedEnvText,
      envKeys: encrypted.envKeys,
    });

    const plan: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm ci'],
      run: { command: 'node index.js', port: 3000, healthcheck: '/healthz' },
      env: [{ name: 'DATABASE_URL', from: 'sidecar' }],
      services: [{ kind: 'postgres' }],
      allowScripts: [],
    };

    const { model, calls } = scriptedModel([
      toolCallResult('try_environment', plan, 'sec-1'),
      textStopResult('Could not pass healthcheck.'),
    ]);

    const { sandbox } = makeFakeSandbox();
    const leakingProbe = vi.fn(
      async (_s: SandboxExecutor, input: { systemMember?: { members?: Readonly<Record<string, number>> } }) => {
        if (input.systemMember?.members === undefined) {
          return { ok: true as const, responses: [{ index: 0, status: 200, bodyPreview: 'ok' }], healthAliveAfter: true };
        }
        return {
          ok: true as const,
          responses: [
            {
              index: 0,
              status: 500,
              bodyPreview: `leaked vault=${vaultedSecret} sidecar=${sidecarSecret} url=${sidecarUrl}`,
            },
          ],
          healthAliveAfter: false,
        };
      },
    );

    const startSidecarsMock = vi.fn<StartSidecarsFn>(async () => ({
      urls: { postgres: sidecarUrl },
      secrets: [sidecarSecret, sidecarUrl],
      envFor: (keys) => resolveSidecarEnvAssignments({ postgres: sidecarUrl }, keys),
      logsTail: async () => '',
      stop: vi.fn(async () => {}),
    }));

    const service = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: { now: () => FIXED_NOW },
      jobQueue: createJobQueue(),
      resolveAgentModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'sonnet',
        callSettings: {},
      }),
      sandbox,
      vaultCrypto,
      targetsRoot,
      worktreesRoot,
      startSidecars: startSidecarsMock,
      probeRunning: leakingProbe as never,
    });

    const proposal = await service.runForTarget(ctx, TARGET_ID);
    expect(proposal.status).toBe('failed');
    expect(proposal.lastLog).not.toContain(vaultedSecret);
    expect(proposal.lastLog).not.toContain(sidecarSecret);
    expect(proposal.lastLog).not.toContain(sidecarUrl);
    expect(proposal.lastLog).toContain('[REDACTED]');

    // Check what try_environment returned to the LLM on step 2 prompt
    const secondCallSerialized = JSON.stringify(calls[1]!.prompt);
    expect(secondCallSerialized).not.toContain(vaultedSecret);
    expect(secondCallSerialized).not.toContain(sidecarSecret);
    expect(secondCallSerialized).not.toContain(sidecarUrl);

    const view = await service.getProposal(ctx, TARGET_ID);
    expect(JSON.stringify(view)).not.toContain(vaultedSecret);
    expect(JSON.stringify(view)).not.toContain(sidecarSecret);
  });

  it('security invariant: refuses symlink/escaped initSql at validate stage before calling targetImageBuilder or openSystemInstance', async () => {
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const audits = createAuditRepository(dbClient);
    await targetsRepo.create(ctx, {
      manifest: makeStarterManifest(),
      ownerPrincipalId: ACTOR_ID,
      nowIso: FIXED_NOW.toISOString(),
    });

    const outsideSql = path.join(rootDir, 'outside.sql');
    writeFileSync(outsideSql, 'SELECT 1;\n', 'utf-8');
    symlinkSync(outsideSql, path.join(targetDir, 'escape.sql'));

    const escapePlan: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm ci'],
      run: { command: 'node index.js', port: 3000, healthcheck: '/healthz' },
      env: [],
      services: [{ kind: 'postgres', initSql: 'escape.sql' }],
      allowScripts: [],
    };

    const { model } = scriptedModel([
      toolCallResult('try_environment', escapePlan, 'esc-1'),
      textStopResult('initSql was rejected'),
    ]);

    const { sandbox } = makeFakeSandbox();
    const ensureTargetImage = vi.fn(async () => ({
      imageTag: 'antflow-target-lunary-demo:tag',
      cacheHit: false,
      built: true,
      durationMs: 10,
    }));

    const service = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: { now: () => FIXED_NOW },
      jobQueue: createJobQueue(),
      resolveAgentModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'sonnet',
        callSettings: {},
      }),
      sandbox,
      targetImageBuilder: { ensureTargetImage } as unknown as TargetSandboxImageBuilder,
      targetsRoot,
      worktreesRoot,
    });

    const proposal = await service.runForTarget(ctx, TARGET_ID);
    expect(proposal.status).toBe('failed');
    expect(proposal.lastStage).toBe('validate');
    expect(ensureTargetImage).not.toHaveBeenCalled();
    expect(sandbox.createSystemNetwork).not.toHaveBeenCalled();
    expect(sandbox.startService).not.toHaveBeenCalled();
  });

  it('security invariant: strips unapproved allowScripts during try_environment while preserving pre-approved allowScripts', async () => {
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const audits = createAuditRepository(dbClient);
    await targetsRepo.create(ctx, {
      manifest: makeStarterManifest({
        sandboxBuild: {
          allowScripts: ['sqlite3'],
        },
      }),
      ownerPrincipalId: ACTOR_ID,
      nowIso: FIXED_NOW.toISOString(),
    });

    const planWithScripts: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm ci'],
      run: { command: 'node index.js', port: 3000, healthcheck: '/healthz' },
      env: [],
      services: [],
      allowScripts: ['sqlite3', 'bcrypt'],
    };

    const { model, calls } = scriptedModel([
      toolCallResult('try_environment', planWithScripts, 'as-1'),
      toolCallResult('finish_task', { plan: planWithScripts }, 'as-2'),
    ]);

    const { sandbox, probeRunning } = makeFakeSandbox();
    const passedAllowScripts: string[][] = [];
    const ensureTargetImage = vi.fn(async (_dir: string, manifest: TargetManifest) => {
      passedAllowScripts.push([...(manifest.sandboxBuild?.allowScripts ?? [])]);
      return {
        imageTag: 'antflow-target-lunary-demo:img',
        cacheHit: false,
        built: true,
        durationMs: 10,
      };
    });

    const service = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: { now: () => FIXED_NOW },
      jobQueue: createJobQueue(),
      resolveAgentModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'sonnet',
        callSettings: {},
      }),
      sandbox,
      targetImageBuilder: { ensureTargetImage } as unknown as TargetSandboxImageBuilder,
      targetsRoot,
      worktreesRoot,
      probeRunning: probeRunning as never,
    });

    const proposal = await service.runForTarget(ctx, TARGET_ID);
    expect(proposal.status).toBe('ready');
    expect(passedAllowScripts).toEqual([['sqlite3']]);
    expect(JSON.stringify(calls[1]!.prompt)).toContain('Unapproved allowScripts [bcrypt]');
  });

  it('sends a plan that fails only for want of unapproved install scripts to the human unverified, never an untried plan', async () => {
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const audits = createAuditRepository(dbClient);
    await targetsRepo.create(ctx, { manifest: makeStarterManifest(), ownerPrincipalId: ACTOR_ID, nowIso: FIXED_NOW.toISOString() });

    const gated: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm install'],
      run: { command: 'node index.js', port: 3000, healthcheck: '/healthz' },
      env: [],
      services: [],
      allowScripts: ['bcrypt'],
    };
    const untried: EnvironmentPlan = { ...gated, allowScripts: [] };
    const { model, calls } = scriptedModel([
      toolCallResult('try_environment', gated, 'sg-1'),
      toolCallResult('finish_task', { plan: untried }, 'sg-2'),
      toolCallResult('finish_task', { plan: gated }, 'sg-3'),
    ]);
    // The boot fails as it would without bcrypt's native binary.
    const { sandbox, probeRunning } = makeFakeSandbox({ bootFailsOnAttempt: 1 });
    const ensureTargetImage = vi.fn(async () => ({ imageTag: 'antflow-target-lunary-demo:img', cacheHit: false, built: true, durationMs: 1 }));

    const service = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: { now: () => FIXED_NOW },
      jobQueue: createJobQueue(),
      resolveAgentModel: async () => ({ model, providerConfigId: 'cfg_1', provider: 'bedrock', modelId: 'sonnet', callSettings: {} }),
      sandbox,
      targetImageBuilder: { ensureTargetImage } as unknown as TargetSandboxImageBuilder,
      targetsRoot,
      worktreesRoot,
      probeRunning: probeRunning as never,
    });

    const proposal = await service.runForTarget(ctx, TARGET_ID);
    expect(JSON.stringify(calls[2]!.prompt)).toContain('You must call try_environment');
    expect(proposal.status).toBe('ready');
    expect(proposal.verified).toBe(false);
    expect(proposal.plan?.allowScripts).toEqual(['bcrypt']);
    // The trial never ran the unapproved scripts.
    expect(ensureTargetImage.mock.calls.every((call) => ((call as unknown[])[1] as TargetManifest).sandboxBuild?.allowScripts?.length === 0)).toBe(true);
  });

  it('rejects finish_task before try_environment health passes, handles AgentDisabledError cleanly, and supports enqueueAuto/triggerManual', async () => {
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const audits = createAuditRepository(dbClient);
    await targetsRepo.create(ctx, {
      manifest: makeStarterManifest(),
      ownerPrincipalId: ACTOR_ID,
      nowIso: FIXED_NOW.toISOString(),
    });

    // 1. No sandbox -> enqueueAuto returns null, triggerManual throws ValidationError
    const noSandboxService = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: { now: () => FIXED_NOW },
      jobQueue: createJobQueue(),
      resolveAgentModel: async () => {
        throw new AgentDisabledError(ENVIRONMENT_BUILDER_AGENT, 'red', 'agent');
      },
      targetsRoot,
      worktreesRoot,
    });
    expect(await noSandboxService.enqueueAuto(ctx, TARGET_ID)).toBeNull();
    await expect(noSandboxService.triggerManual(ctx, TARGET_ID)).rejects.toThrow(ValidationError);
    await expect(noSandboxService.triggerManual(ctx, 'missing-target')).rejects.toThrow(NotFoundError);

    // 2. AgentDisabledError inside runForTarget transitions status to 'failed' (never hangs in 'running')
    const { sandbox } = makeFakeSandbox();
    const disabledService = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: { now: () => FIXED_NOW },
      jobQueue: createJobQueue(),
      resolveAgentModel: async () => {
        throw new AgentDisabledError(ENVIRONMENT_BUILDER_AGENT, 'red', 'agent');
      },
      sandbox,
      targetsRoot,
      worktreesRoot,
    });
    const autoRunning = await disabledService.enqueueAuto(ctx, TARGET_ID);
    expect(autoRunning?.status).toBe('running');
    await disabledService.idle();
    const afterDisabled = await targetsRepo.getByTargetId(ORG_ID, TARGET_ID);
    expect(afterDisabled?.environmentProposal?.status).toBe('failed');
    expect(afterDisabled?.environmentProposal?.lastLog).toContain('disabled');

    // 3. finish_task rejected if called before health passes
    const plan: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm ci'],
      run: { command: 'node index.js', port: 3000, healthcheck: '/healthz' },
      env: [],
      services: [],
      allowScripts: [],
    };
    const { model, calls } = scriptedModel([
      toolCallResult('finish_task', { plan }, 'premature-1'),
      textStopResult('Stopped without passing healthcheck.'),
    ]);
    const prematureService = createEnvironmentBuilderService({
      targets: targetsRepo,
      auditRepository: audits,
      clock: new SystemClock(),
      jobQueue: createJobQueue(),
      resolveAgentModel: async () => ({
        model,
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'sonnet',
        callSettings: {},
      }),
      sandbox,
      targetsRoot,
      worktreesRoot,
    });
    const manual = await prematureService.triggerManual(ctx, TARGET_ID);
    expect(manual.queued).toBe(true);
    expect(manual.proposal.status).toBe('running');
    await prematureService.idle();
    expect(JSON.stringify(calls[1]!.prompt)).toContain('You must call try_environment and pass stage \\"health\\"');
    const finalTarget = await targetsRepo.getByTargetId(ORG_ID, TARGET_ID);
    expect(finalTarget?.environmentProposal?.status).toBe('failed');
  });
});
