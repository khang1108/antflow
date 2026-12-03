import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../../../app';
import type { EnvironmentPlan } from '../../../contracts/environmentPlan';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import { resolveSidecarEnvAssignments, type StartSidecarsFn } from '../../../engine/sandbox/sidecars';
import type { TargetSandboxImageBuilder } from '../../../engine/sandbox/targetImageBuilder';
import type { AgentModelResolver } from '../../../platform/agents/agentSettings.service';
import type { GitExecFn } from '../../../platform/targets/targetOnboarding.service';
import { ENVIRONMENT_BUILDER_AGENT } from '../../../workforce/roles/environment/environmentBuilder';

const EXAMPLE_STRIPE_SECRET = 'sk_live_mock_dont_leak';
const VAULTED_STRIPE_SECRET = 'sk_live_vaulted_never_leak_987654';
const SIDECAR_SECRET = 'sidecar_gen_pass_never_leak_654321';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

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

function scriptedModel(steps: LanguageModelV3GenerateResult[]): MockLanguageModelV3 {
  let idx = 0;
  return new MockLanguageModelV3({
    doGenerate: async () => {
      const step = steps[idx];
      idx += 1;
      return step ?? textStopResult('Done.');
    },
  });
}

async function signUpAdmin(app: ReturnType<typeof buildApp>['app'], email: string, orgName: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/sign-up',
    payload: { email, password: 'Password123!', displayName: 'Admin', orgName },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { token: string; session: { principal: { id: string; orgId: string } } };
}

async function createUserSession(
  container: ReturnType<typeof buildApp>['container'],
  orgId: string,
  role: 'security_engineer' | 'member',
): Promise<string> {
  const principal = await container.repositories.organizations.ensurePrincipal({
    id: `${role}_${orgId}`,
    orgId,
    email: `${role}@${orgId}.local`,
    displayName: role,
    roles: [role],
    authSource: 'local',
  });
  const token = container.security.tokenGenerator.generateToken();
  const nowIso = new Date().toISOString();
  await container.repositories.auth.createSession({
    id: container.security.tokenGenerator.generateId('sess'),
    principalId: principal.id,
    orgId,
    tokenHash: container.security.tokenGenerator.hashToken(token),
    authSource: 'local_session',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    revokedAt: null,
    lastSeenAt: nowIso,
    createdAt: nowIso,
    userAgent: null,
    ipAddress: null,
  });
  return token;
}

describe('Environment-builder routes (/api/v1/security/targets/:id/environment-*)', () => {
  it('runs environment-builder on onboard, exposes proposal, preserves starter YAML until PUT /config, skips on resync, and enforces RBAC, isolation & secret-blindness', async () => {
    const targetsRoot = mkdtempSync(path.join(tmpdir(), 'antflow-env-routes-'));
    tempDirs.push(targetsRoot);

    const verifiedPlan: EnvironmentPlan = {
      baseImage: 'antflow-sandbox:latest',
      install: ['npm ci'],
      run: { command: 'node src/server.js', port: 3000, healthcheck: '/healthz' },
      env: [
        { name: 'PORT', value: '3000' },
        { name: 'DATABASE_URL', from: 'sidecar' },
        { name: 'STRIPE_KEY' },
      ],
      services: [{ kind: 'postgres', initSql: 'packages/db/init.sql' }],
      allowScripts: ['bcrypt'],
    };

    let resolveModelCalls = 0;
    const resolveAgentModel: AgentModelResolver = async (_orgId, agent) => {
      expect(agent.name).toBe(ENVIRONMENT_BUILDER_AGENT);
      resolveModelCalls += 1;
      return {
        model: scriptedModel([
          toolCallResult('list_repo_tree', {}, `tree_${resolveModelCalls}`),
          toolCallResult('try_environment', verifiedPlan, `try_${resolveModelCalls}`),
          toolCallResult(
            'finish_task',
            { plan: verifiedPlan, summary: 'Verified node server with postgres sidecar' },
            `fin_${resolveModelCalls}`,
          ),
        ]),
        providerConfigId: 'cfg_1',
        provider: 'bedrock',
        modelId: 'sonnet',
        callSettings: {},
      };
    };

    const gitExecImpl: GitExecFn = (args) => {
      if (args.includes('clone')) {
        const dest = args[args.length - 1]!;
        execFileSync('git', ['init', '-b', 'main', dest]);
        execFileSync('git', ['-C', dest, 'config', 'user.email', 'dev@antflow.local']);
        execFileSync('git', ['-C', dest, 'config', 'user.name', 'Dev']);
        mkdirSync(path.join(dest, 'packages', 'db'), { recursive: true });
        mkdirSync(path.join(dest, 'src'), { recursive: true });
        writeFileSync(
          path.join(dest, 'package.json'),
          JSON.stringify({
            name: 'lunary-demo',
            scripts: { start: 'node src/server.js', test: 'vitest run' },
          }),
          'utf-8',
        );
        writeFileSync(path.join(dest, 'package-lock.json'), '{"lockfileVersion":3}\n', 'utf-8');
        writeFileSync(
          path.join(dest, 'packages', 'db', 'init.sql'),
          'CREATE TABLE users (id INTEGER PRIMARY KEY);\n',
          'utf-8',
        );
        writeFileSync(
          path.join(dest, '.env.example'),
          `DATABASE_URL=postgres://dev:dev@localhost:5432/lunary\nSTRIPE_KEY=${EXAMPLE_STRIPE_SECRET}\nPORT=3000\n`,
          'utf-8',
        );
        writeFileSync(
          path.join(dest, 'src', 'server.js'),
          'const http = require("node:http");\nhttp.createServer((_req, res) => res.end("ok")).listen(3000);\n',
          'utf-8',
        );
        execFileSync('git', ['-C', dest, 'add', '.']);
        execFileSync('git', ['-C', dest, 'commit', '-m', 'init']);
      }
      return 'main\n';
    };

    const probeResultJson = JSON.stringify({
      ok: true,
      mode: 'probe',
      responses: [{ index: 0, status: 200, bodyPreview: '{"ok":true}' }],
      healthAliveAfter: true,
    });
    const sandbox: SandboxExecutor = {
      run: vi.fn(async () => ({
        exitCode: 0,
        stdout: `ANTFLOW_SCENARIO_RESULT:${probeResultJson}\n`,
        stderr: '',
        timedOut: false,
        durationMs: 5,
        isolated: true,
      })),
      checkHealth: vi.fn(async () => ({ status: 'ok' as const })),
      startService: vi.fn(async () => ({
        containerId: 'a1b2c3d4e5f6',
        stop: vi.fn(async () => {}),
        logsTail: vi.fn(async () => ''),
      })),
      createSystemNetwork: vi.fn(async () => ({
        name: 'antflow-sys-0123456789abcdef',
        remove: vi.fn(async () => {}),
      })),
    };

    const targetImageBuilder = {
      ensureTargetImage: vi.fn(async () => ({
        imageTag: 'antflow-target-lunary-demo:1234567890ab',
        cacheHit: false,
        built: true,
        durationMs: 25,
      })),
    } as unknown as TargetSandboxImageBuilder;

    const sidecarUrl = `postgresql://antflow:${SIDECAR_SECRET}@postgres:5432/app`;
    const startSidecars = vi.fn<StartSidecarsFn>(async () => ({
      urls: { postgres: sidecarUrl },
      secrets: [SIDECAR_SECRET, sidecarUrl],
      envFor: (keys) => resolveSidecarEnvAssignments({ postgres: sidecarUrl }, keys),
      logsTail: async () => '',
      stop: vi.fn(async () => {}),
    }));

    const { app, container } = buildApp({
      dbPath: ':memory:',
      targetsRoot,
      sandbox,
      targetImageBuilder,
      resolveAgentModel,
      gitExecImpl,
      startSidecars,
    });

    const seenResponses: string[] = [];
    const trackBody = (body: string) => {
      seenResponses.push(body);
      expect(body).not.toContain(EXAMPLE_STRIPE_SECRET);
      expect(body).not.toContain(VAULTED_STRIPE_SECRET);
      expect(body).not.toContain(SIDECAR_SECRET);
    };

    try {
      const org1Admin = await signUpAdmin(app, 'admin1@org1.test', 'Org One');
      const org2Admin = await signUpAdmin(app, 'admin2@org2.test', 'Org Two');
      const org1Id = org1Admin.session.principal.orgId;
      const engineerToken = await createUserSession(container, org1Id, 'security_engineer');
      const memberToken = await createUserSession(container, org1Id, 'member');

      // 1. POST /onboard returns 201 immediately with environmentProposal.status === 'running'
      const onboardRes = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/onboard',
        headers: { authorization: `Bearer ${org1Admin.token}` },
        payload: { repoUrl: 'https://github.com/acme/lunary-demo.git' },
      });
      expect(onboardRes.statusCode).toBe(201);
      trackBody(onboardRes.body);
      const onboardJson = onboardRes.json() as {
        target: { targetId: string; environmentProposal: { status: string } | null };
      };
      expect(onboardJson.target.targetId).toBe('lunary-demo');
      expect(onboardJson.target.environmentProposal?.status).toBe('running');

      // 2. Drain background agent, then verify GET /environment-proposal vs untouched GET /config
      await container.services.environmentBuilder.idle();
      expect(resolveModelCalls).toBe(1);

      const proposalRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/lunary-demo/environment-proposal',
        headers: { authorization: `Bearer ${memberToken}` },
      });
      expect(proposalRes.statusCode).toBe(200);
      trackBody(proposalRes.body);
      const proposalJson = proposalRes.json() as {
        targetId: string;
        proposal: {
          status: string;
          missingEnvKeys: string[];
          plan: EnvironmentPlan | null;
          proposedPipelineYaml: string | null;
        } | null;
        savedPipelineYaml: string;
        savedEnvKeys: string[];
      };
      expect(proposalJson.targetId).toBe('lunary-demo');
      expect(proposalJson.proposal?.status).toBe('ready');
      expect(proposalJson.proposal?.missingEnvKeys).toEqual(['STRIPE_KEY']);
      expect(proposalJson.proposal?.plan?.allowScripts).toEqual(['bcrypt']);
      expect(proposalJson.proposal?.proposedPipelineYaml).toContain('services:');
      expect(proposalJson.proposal?.proposedPipelineYaml).toContain('initSql: packages/db/init.sql');
      expect(proposalJson.proposal?.proposedPipelineYaml).toContain('allowScripts:');
      expect(proposalJson.proposal?.proposedPipelineYaml).toContain('bcrypt');
      expect(proposalJson.savedPipelineYaml).not.toContain('services:');
      expect(proposalJson.savedPipelineYaml).not.toContain('allowScripts:');

      const starterCfgRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/lunary-demo/config',
        headers: { authorization: `Bearer ${org1Admin.token}` },
      });
      expect(starterCfgRes.statusCode).toBe(200);
      trackBody(starterCfgRes.body);
      const starterCfg = starterCfgRes.json() as { pipelineYaml: string };
      expect(starterCfg.pipelineYaml).toBe(proposalJson.savedPipelineYaml);
      expect(starterCfg.pipelineYaml).not.toContain('services:');
      expect(starterCfg.pipelineYaml).not.toContain('allowScripts:');

      // 3. PUT /config with proposedPipelineYaml applies services & allowScripts and transitions status -> 'applied'
      const putRes = await app.inject({
        method: 'PUT',
        url: '/api/v1/security/targets/lunary-demo/config',
        headers: { authorization: `Bearer ${org1Admin.token}` },
        payload: {
          pipelineYaml: proposalJson.proposal!.proposedPipelineYaml!,
          envText: `STRIPE_KEY=${VAULTED_STRIPE_SECRET}\n`,
        },
      });
      expect(putRes.statusCode).toBe(200);
      trackBody(putRes.body);
      const putJson = putRes.json() as {
        target: {
          manifest: {
            services?: Array<{ kind: string; initSql?: string }>;
            sandboxBuild?: { allowScripts?: string[] };
          };
          envKeys: string[];
          environmentProposal: { status: string; appliedAt: string | null } | null;
        };
      };
      expect(putJson.target.manifest.services).toEqual([
        { kind: 'postgres', initSql: 'packages/db/init.sql' },
      ]);
      expect(putJson.target.manifest.sandboxBuild?.allowScripts).toEqual(['bcrypt']);
      expect(putJson.target.envKeys).toEqual(['STRIPE_KEY']);
      expect(putJson.target.environmentProposal?.status).toBe('applied');
      expect(putJson.target.environmentProposal?.appliedAt).toEqual(expect.any(String));

      // 4. POST /resync must NOT re-run environment-builder
      const resyncRes = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/lunary-demo/resync',
        headers: { authorization: `Bearer ${org1Admin.token}` },
        payload: { pullRemote: true },
      });
      expect(resyncRes.statusCode).toBe(200);
      trackBody(resyncRes.body);
      await container.services.environmentBuilder.idle();
      expect(resolveModelCalls).toBe(1);

      // 5. RBAC & cross-org isolation on POST /environment-agent and GET /environment-proposal
      const memberTrigger = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/lunary-demo/environment-agent',
        headers: { authorization: `Bearer ${memberToken}` },
      });
      expect(memberTrigger.statusCode).toBe(403);
      trackBody(memberTrigger.body);

      const crossOrgProposal = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/lunary-demo/environment-proposal',
        headers: { authorization: `Bearer ${org2Admin.token}` },
      });
      expect(crossOrgProposal.statusCode).toBe(404);
      trackBody(crossOrgProposal.body);

      const crossOrgTrigger = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/lunary-demo/environment-agent',
        headers: { authorization: `Bearer ${org2Admin.token}` },
      });
      expect(crossOrgTrigger.statusCode).toBe(404);
      trackBody(crossOrgTrigger.body);

      // org_admin triggers re-run -> 202 queued: true
      const adminTrigger = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/lunary-demo/environment-agent',
        headers: { authorization: `Bearer ${org1Admin.token}` },
      });
      expect(adminTrigger.statusCode).toBe(202);
      trackBody(adminTrigger.body);
      expect(adminTrigger.json()).toMatchObject({
        targetId: 'lunary-demo',
        queued: true,
        proposal: { status: 'running' },
      });
      await container.services.environmentBuilder.idle();
      expect(resolveModelCalls).toBe(2);

      // security_engineer triggers re-run -> 202 queued: true
      const engineerTrigger = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/lunary-demo/environment-agent',
        headers: { authorization: `Bearer ${engineerToken}` },
      });
      expect(engineerTrigger.statusCode).toBe(202);
      trackBody(engineerTrigger.body);
      expect(engineerTrigger.json()).toMatchObject({
        targetId: 'lunary-demo',
        queued: true,
        proposal: { status: 'running' },
      });
      await container.services.environmentBuilder.idle();
      expect(resolveModelCalls).toBe(3);

      // Final GET /environment-proposal also remains secret-blind
      const afterRerunRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/lunary-demo/environment-proposal',
        headers: { authorization: `Bearer ${org1Admin.token}` },
      });
      expect(afterRerunRes.statusCode).toBe(200);
      trackBody(afterRerunRes.body);
      expect(seenResponses.length).toBeGreaterThan(0);
    } finally {
      await app.close();
    }
  });
});
