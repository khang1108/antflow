import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { tool } from 'ai';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../../app';
import { resolveBackendSrcPath } from '../../core/config/paths';
import { ConflictError, ForbiddenError, ValidationError } from '../../core/errors';
import { createAuditRepository } from '../../core/auditRepository';
import { createJobQueue } from '../../core/queue/jobQueue';
import { createDatabaseClient } from '../../db/client';
import {
  approvalRequests,
  humanPrincipals,
  securityFindings,
} from '../../db/schema';
import { createFakeGitHubPublisherPort } from '../../integrations/github/fakeGitHubPublisherPort';
import { safeGitArgs } from '../../integrations/github/githubPublisherPort';
import { computeActionFingerprint } from '../../integrations/github/githubPublisher';
import { newJudgeRequestId } from '../../workforce/roles/arbiter/judgeEvidence.repository';
import { targetManifestSchema } from '../../contracts/types';
import type { SecurityCodeGraph } from '../../engine/code-graph/types';
import { createIncidentPipeline } from '../../workflow/pipeline/incidentPipeline';
import { createCampaignRepository } from '../../workforce/harness/campaign/campaign.repository';
import { createCampaignAgentRunRepository } from '../../workforce/harness/campaign/campaignAgentRuns.repository';
import { createCampaignBlackboardRepository } from '../../workforce/harness/campaign/campaignBlackboard';
import { runRedCampaign } from '../../workforce/harness/campaign/campaignRunner';
import { PrincipalRegistry, resolveTestPrincipals } from '../../workforce/harness/principals';
import {
  HUMAN_GATED_SCOPES,
  assertToolsAllowlisted,
  enforceAgentScope,
} from '../../workforce/harness/agentPermissions';
import { loadAllAgentDefinitions, loadAgentFile } from '../../workforce/harness/definitions/agents';
import { loadAllPlaybookDefinitions } from '../../workforce/harness/definitions/playbooks';
import { AgentDisabledError, effectiveAgentSetting } from './agentSettings.service';

const cleanups: Array<() => Promise<void> | void> = [];
const tempDirs: string[] = [];

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!();
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeAgentMarkdown(opts: {
  name?: string;
  team: 'red' | 'blue' | 'arbiter' | 'intel';
  tools: string[];
}): string {
  const dir = makeTempDir('antflow-agent-md-');
  const filePath = path.join(dir, `${opts.name ?? 'test-agent'}.md`);
  writeFileSync(
    filePath,
    [
      '---',
      `name: ${opts.name ?? 'test-agent'}`,
      `team: ${opts.team}`,
      'effort: low',
      `tools: [${opts.tools.join(', ')}]`,
      'max_steps: 5',
      '---',
      'Test system prompt.',
      '',
    ].join('\n'),
    'utf-8',
  );
  return filePath;
}

function toolCallResult(toolName: string, input: unknown, id = 'tc_1'): LanguageModelV3GenerateResult {
  return {
    content: [{ type: 'tool-call', toolCallId: id, toolName, input: JSON.stringify(input) }],
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    },
    warnings: [],
  };
}

describe('Agents, not workers — spec §6 invariants', () => {
  it('I-1: refuses HUMAN_GATED_SCOPES at load time and at call time with denied audit under agent:<name>', async () => {
    for (const gated of HUMAN_GATED_SCOPES) {
      const mdPath = writeAgentMarkdown({ name: 'rogue-blue', team: 'blue', tools: [gated] });
      expect(() => loadAgentFile(mdPath)).toThrow(ValidationError);
    }

    const db = createDatabaseClient(':memory:');
    cleanups.push(() => db.close());
    db.raw.exec(`INSERT INTO organizations (id, name, created_at, updated_at) VALUES ('org_1', 'Org 1', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z')`);
    const auditRepository = createAuditRepository(db);

    for (const actionScope of HUMAN_GATED_SCOPES) {
      await expect(
        enforceAgentScope(
          { orgId: 'org_1', correlationId: 'corr-gated', auditRepository },
          { name: 'patch-author', team: 'blue' },
          { actionScope, targetType: 'repo', targetId: 'finledger-pay' },
        ),
      ).rejects.toThrow(ForbiddenError);
    }

    const audits = await auditRepository.listByOrg('org_1');
    expect(audits).toHaveLength(HUMAN_GATED_SCOPES.size);
    for (const scope of HUMAN_GATED_SCOPES) {
      expect(
        audits.some(
          (a) => a.actorPrincipalId === 'agent:patch-author' && a.action === scope && a.outcome === 'denied',
        ),
      ).toBe(true);
    }
  });

  it('I-2: enforces team permission ceiling and rejects unknown tools at definition load time', () => {
    for (const team of ['red', 'arbiter', 'intel'] as const) {
      for (const writeTool of ['apply_worktree_patch', 'edit_file_block', 'write_new_file']) {
        expect(() => loadAgentFile(writeAgentMarkdown({ team, tools: [writeTool] }))).toThrow(ValidationError);
      }
    }
    for (const sandboxTool of ['run_in_sandbox', 'sandbox_http_probe']) {
      expect(() => loadAgentFile(writeAgentMarkdown({ team: 'intel', tools: [sandboxTool] }))).toThrow(ValidationError);
    }
    expect(() =>
      loadAgentFile(writeAgentMarkdown({ team: 'blue', tools: ['not_a_registered_tool'] })),
    ).toThrow(ValidationError);

    // Positive control: blue may list worktree writes, and red/arbiter may list sandbox execution.
    expect(() =>
      loadAgentFile(writeAgentMarkdown({ team: 'blue', tools: ['edit_file_block', 'run_in_sandbox'] })),
    ).not.toThrow();
    expect(() =>
      loadAgentFile(writeAgentMarkdown({ team: 'red', tools: ['sandbox_http_probe'] })),
    ).not.toThrow();
  });

  it('I-3: enforces frontmatter tool allowlist and audits every scoped call (allow + deny) under agent:<name>', async () => {
    const def = loadAgentFile(
      writeAgentMarkdown({ name: 'surface-mapper', team: 'red', tools: ['query_code_graph'] }),
    );
    expect(() => assertToolsAllowlisted(def, ['query_code_graph', 'finish_task'], ['finish_task'])).not.toThrow();
    expect(() => assertToolsAllowlisted(def, ['query_code_graph', 'sandbox_http_probe'])).toThrow(ForbiddenError);

    const db = createDatabaseClient(':memory:');
    cleanups.push(() => db.close());
    db.raw.exec(`INSERT INTO organizations (id, name, created_at, updated_at) VALUES ('org_1', 'Org 1', '2026-12-02T00:00:00Z', '2026-12-02T00:00:00Z')`);
    const auditRepository = createAuditRepository(db);

    await enforceAgentScope(
      { orgId: 'org_1', correlationId: 'corr-1', auditRepository },
      { name: 'surface-mapper', team: 'red' },
      { actionScope: 'workspace:files:read', targetType: 'workspace', targetId: 'src/app.ts' },
    );
    await expect(
      enforceAgentScope(
        { orgId: 'org_1', correlationId: 'corr-2', auditRepository },
        { name: 'surface-mapper', team: 'red' },
        { actionScope: 'workspace:worktree:write', targetType: 'worktree', targetId: 'src/app.ts' },
      ),
    ).rejects.toThrow(ForbiddenError);

    const audits = await auditRepository.listByOrg('org_1');
    expect(audits).toHaveLength(2);
    expect(audits.some((a) => a.actorPrincipalId === 'agent:surface-mapper' && a.outcome === 'success')).toBe(true);
    expect(audits.some((a) => a.actorPrincipalId === 'agent:surface-mapper' && a.outcome === 'denied')).toBe(true);
  });

  it('I-4: disabled team or agent is skipped with blackboard note in campaigns and escalates incident pipelines', async () => {
    const built = buildApp({ dbPath: ':memory:', pipelineSteps: [] });
    cleanups.push(() => built.app.close());
    const { container } = built;
    await container.jobs.outboxDispatcher.stop();
    await container.jobs.prStatusPoller.stop();

    const signUp = await built.app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Disabled Agent Org',
        displayName: 'Org Admin',
        email: 'admin@disabled-test.local',
        password: 'StrongPassword!123',
      },
    });
    expect(signUp.statusCode).toBe(201);
    const signed = signUp.json() as { session: { organization: { id: string }; principal: { id: string } } };
    const ctx = {
      orgId: signed.session.organization.id,
      actorId: signed.session.principal.id,
      correlationId: 'corr-disabled',
    };

    // Disable only `authz-prober` while keeping team `red` (`red-lead`) enabled.
    await container.services.agentSettings.update(ctx, {
      scopeKind: 'agent',
      scopeId: 'authz-prober',
      model: null,
      effort: null,
      enabled: false,
    });

    const leadToolCalls: Array<Record<string, unknown>> = [];
    let leadStep = 0;
    const redLeadModel = new MockLanguageModelV3({
      doGenerate: async () => {
        if (leadStep++ === 0) {
          return toolCallResult(
            'spawn_agent',
            { agent: 'authz-prober', playbookId: 'api1-bola', task: 'probe bola' },
            'sp_1',
          );
        }
        return toolCallResult('finish_task', { summary: 'done without disabled agent' }, 'fin_1');
      },
    });
    const authzProberGenerate = vi.fn(async () => toolCallResult('finish_task', { summary: 'should never run' }, 'h_1'));
    const disabledHunterModel = new MockLanguageModelV3({ doGenerate: authzProberGenerate });
    const fallbackModel = new MockLanguageModelV3({
      doGenerate: async () => toolCallResult('finish_task', { summary: 'planner idle' }, 'pl_1'),
    });

    const principals = new PrincipalRegistry(
      resolveTestPrincipals(
        {
          testPrincipals: [
            { name: 'user_a', description: 'User A', headersFromEnv: { Authorization: 'TA' }, ownedObjects: ['obj-a'] },
            { name: 'user_b', description: 'User B', headersFromEnv: { Authorization: 'TB' }, ownedObjects: ['obj-b'] },
          ],
        },
        { TA: 'Bearer a', TB: 'Bearer b' },
      ),
      {},
      () => new Date('2026-12-02T00:00:00Z'),
    );
    const graph: SecurityCodeGraph = {
      artifact: {} as SecurityCodeGraph['artifact'],
      externalCalls: [],
      nodes: [
        {
          id: 'r_bola',
          label: 'GET /accounts/:id',
          kind: 'entry_http',
          sourceFile: 'src/routes/accounts.ts',
          line: 10,
          metadata: { routePath: '/accounts/:id', httpMethod: 'GET' },
        },
      ],
      edges: [{ source: 'r_bola', target: 'mw:auth', relation: 'guarded_by', confidence: 'EXTRACTED' }],
    };

    const agentRunsRepo = createCampaignAgentRunRepository(container.dbClient);
    const blackboard = createCampaignBlackboardRepository(container.dbClient);

    const campaignResult = await runRedCampaign(
      {
        campaigns: createCampaignRepository(container.dbClient),
        blackboard,
        agentRunLedger: {
          open: async (run) => (await agentRunsRepo.open({ ...run, orgId: ctx.orgId })).id,
          close: async (runId, result) => void (await agentRunsRepo.close(ctx.orgId, runId, result)),
        },
        agents: loadAllAgentDefinitions(),
        playbooks: loadAllPlaybookDefinitions(),
        clock: container.security.clock,
        resolveAgentModel: async (orgId, agent) => {
          // Real kill-switch check runs first; enabled agents get mocked models instead of needing a live provider.
          const settings = await container.repositories.agentSettings.listByOrg(orgId);
          const effective = effectiveAgentSetting(settings, agent);
          if (!effective.enabled) throw new AgentDisabledError(agent.name, agent.team, effective.disabledBy!);
          return {
            model:
              agent.name === 'red-lead'
                ? redLeadModel
                : agent.name === 'authz-prober'
                  ? disabledHunterModel
                  : fallbackModel,
            providerConfigId: 'cfg_mock',
            provider: 'bedrock',
            modelId: 'mock-model',
            callSettings: {},
          };
        },
        securityToolsFor: () => ({
          query_code_graph: tool({ description: 'stub', inputSchema: z.object({}).passthrough(), execute: async () => ({}) }),
          read_file_slice: tool({ description: 'stub', inputSchema: z.object({}).passthrough(), execute: async () => ({}) }),
          sandbox_http_probe: tool({
            description: 'stub',
            inputSchema: z.object({}).passthrough(),
            execute: async () => {
              leadToolCalls.push({ probed: true });
              return { ok: true, responses: [], healthAliveAfter: true };
            },
          }),
        }),
        judgeCandidate: async () => ({ sessionId: 'js_1', verdict: 'rejected', reasoning: 'none' }),
      },
      {
        ctx,
        targetId: 'finledger-pay',
        kind: 'audit',
        accountableHumanId: ctx.actorId,
        sessionId: 'audit_disabled_1',
        codeGraph: graph,
        principals,
        brief: 'Test disabled agent spawn behavior',
      },
    );

    expect(authzProberGenerate).not.toHaveBeenCalled();
    const loggedRuns = await agentRunsRepo.listByCampaign(ctx.orgId, campaignResult.campaign.id);
    expect(loggedRuns.some((r) => r.agent === 'authz-prober')).toBe(false);
    expect(loggedRuns.some((r) => r.agent === 'red-lead')).toBe(true);
    const notes = await blackboard.listEntries(ctx.orgId, campaignResult.campaign.id);
    expect(
      notes.some(
        (n) => n.kind === 'note' && n.body.includes("Agent 'authz-prober' is disabled") && n.body.includes('continues without it'),
      ),
    ).toBe(true);

    // Part B: Pipeline step hitting a disabled team transitions the incident cleanly to `escalated`.
    await container.services.agentSettings.update(ctx, {
      scopeKind: 'team',
      scopeId: 'blue',
      model: null,
      effort: null,
      enabled: false,
    });
    const incident = await container.services.incidents.open(ctx, {
      source: 'audit',
      targetId: 'finledger-pay',
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
      title: 'Escalation on disabled team',
    });
    await container.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'Triage' });
    await container.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'Exploit' });
    await container.services.incidents.transition(ctx, incident.id, 'contained_remediating', { reason: 'Confirmed' });
    const pipeline = createIncidentPipeline({
      incidents: container.services.incidents,
      queue: createJobQueue(),
      steps: [
        {
          name: 'blue-patch-step',
          run: async () => {
            await container.services.agentSettings.resolveAgentModel(ctx.orgId, {
              name: 'patch-author',
              team: 'blue',
              effort: 'high',
            });
            return { kind: 'continue' };
          },
        },
      ],
    });
    await pipeline.runNow(ctx.orgId, incident.id);
    const afterIncident = (await container.services.incidents.get(ctx, incident.id)).incident;
    expect(afterIncident.status).toBe('escalated');
    expect(afterIncident.statusReason).toMatch(/^Needs a human: Team 'blue' is disabled/);
  });

  it('I-5: resolves agent override > team default > org default, enforces effort ceiling & org_admin RBAC with audit', async () => {
    const built = buildApp({ dbPath: ':memory:', pipelineSteps: [] });
    cleanups.push(() => built.app.close());
    const { app, container } = built;
    await container.jobs.outboxDispatcher.stop();
    await container.jobs.prStatusPoller.stop();

    const adminSignUp = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Model Resolution Org',
        displayName: 'Admin User',
        email: 'admin@models.local',
        password: 'StrongPassword!123',
      },
    });
    expect(adminSignUp.statusCode).toBe(201);
    const adminBody = adminSignUp.json() as { session: { organization: { id: string }; principal: { id: string } } };
    const orgId = adminBody.session.organization.id;
    const adminCtx = { orgId, actorId: adminBody.session.principal.id, correlationId: 'corr-models' };

    const { saltHex, hashHex } = container.security.passwordHasher.hash('StrongPassword!123');
    await container.repositories.auth.createPrincipal({
      id: 'usr_eng',
      orgId,
      email: 'eng@models.local',
      displayName: 'Security Engineer',
      initials: 'SE',
      roles: ['security_engineer'],
      authSource: 'local_session',
      passwordSalt: saltHex,
      passwordHash: hashHex,
      isActive: true,
      createdAt: '2026-12-02T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    });

    // Non-org_admin cannot mutate agent settings.
    await expect(
      container.services.agentSettings.update(
        { orgId, actorId: 'usr_eng', correlationId: 'corr-rbac' },
        { scopeKind: 'team', scopeId: 'red', model: null, effort: 'low', enabled: true },
      ),
    ).rejects.toThrow(ForbiddenError);

    const providerOrgDefault = await container.services.llmProvider.createConfig(adminCtx, {
      displayName: 'Org Default',
      provider: 'anthropic',
      apiKey: 'sk-ant-test-org-default',
      defaultModel: 'claude-sonnet-4-5-20250929',
      allowedModels: ['claude-sonnet-4-5-20250929', 'claude-haiku-4-5-20251001'],
      isDefault: true,
    });
    const providerFast = await container.services.llmProvider.createConfig(adminCtx, {
      displayName: 'Team OpenAI',
      provider: 'openai',
      apiKey: 'sk-openai-test-team',
      defaultModel: 'gpt-4o',
      allowedModels: ['gpt-4o', 'gpt-4.1'],
      isDefault: false,
    });

    const settingsSvc = container.services.agentSettings;

    // 1. No team/agent rows -> falls back to org default provider; keeps requested effort.
    const fallback = await settingsSvc.resolveAgentModel(orgId, {
      name: 'exploit-author',
      team: 'red',
      effort: 'high',
    });
    expect(fallback.modelId).toBe('claude-sonnet-4-5-20250929');
    expect(fallback.effort).toBe('high');

    // 2. Team default overrides org default and caps requested effort (`high` -> `medium`).
    await settingsSvc.update(adminCtx, {
      scopeKind: 'team',
      scopeId: 'red',
      model: { providerConfigId: providerFast.provider.id, modelId: 'gpt-4o' },
      effort: 'medium',
      enabled: true,
    });
    const viaTeam = await settingsSvc.resolveAgentModel(orgId, {
      name: 'exploit-author',
      team: 'red',
      effort: 'high',
    });
    expect(viaTeam.modelId).toBe('gpt-4o');
    expect(viaTeam.effort).toBe('medium');

    // Agent asking for `low` under a `medium` ceiling keeps `low` (ceiling never raises effort).
    const lowerEffort = await settingsSvc.resolveAgentModel(orgId, {
      name: 'surface-mapper',
      team: 'red',
      effort: 'low',
    });
    expect(lowerEffort.effort).toBe('low');

    // 3. Per-agent override beats team default.
    await settingsSvc.update(adminCtx, {
      scopeKind: 'agent',
      scopeId: 'exploit-author',
      model: { providerConfigId: providerOrgDefault.provider.id, modelId: 'claude-haiku-4-5-20251001' },
      effort: 'low',
      enabled: true,
    });
    const viaAgent = await settingsSvc.resolveAgentModel(orgId, {
      name: 'exploit-author',
      team: 'red',
      effort: 'high',
    });
    expect(viaAgent.modelId).toBe('claude-haiku-4-5-20251001');
    expect(viaAgent.effort).toBe('low');

    // 4. Switching off the team disables even an explicitly enabled agent override.
    await settingsSvc.update(adminCtx, {
      scopeKind: 'team',
      scopeId: 'red',
      model: { providerConfigId: providerFast.provider.id, modelId: 'gpt-4o' },
      effort: 'medium',
      enabled: false,
    });
    await expect(
      settingsSvc.resolveAgentModel(orgId, { name: 'exploit-author', team: 'red', effort: 'high' }),
    ).rejects.toThrow(AgentDisabledError);

    const auditRows = await container.repositories.audits.listByOrg(orgId);
    expect(auditRows.filter((a) => a.action === 'agent.settings.updated').length).toBeGreaterThanOrEqual(3);
  });

  it('I-6: approval is incident-keyed, single-use per actionFingerprint, and authorizes only org_admin or accountable human', async () => {
    const root = makeTempDir('antflow-i6-repo-');
    const gitEnv = {
      PATH: process.env.PATH,
      HOME: root,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    };
    const git = (...args: string[]) =>
      execFileSync('git', [...safeGitArgs, ...args], {
        cwd: root,
        env: gitEnv,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    git('init', '-b', 'main');
    writeFileSync(path.join(root, 'app.txt'), 'base\n');
    git('add', '.');
    git('commit', '-m', 'base');
    const base = git('rev-parse', 'HEAD');
    const branch = 'antflow/fix-i6';
    git('checkout', '-b', branch);
    writeFileSync(path.join(root, 'app.txt'), 'fixed\n');
    git('add', '.');
    git('commit', '-m', 'fix');
    const diff = createHash('sha256')
      .update(execFileSync('git', [...safeGitArgs, 'diff', '--binary', base, 'HEAD'], { cwd: root, env: gitEnv }))
      .digest('hex');

    const fake = createFakeGitHubPublisherPort();
    const now = new Date('2026-12-02T00:00:00.000Z');
    const built = buildApp({
      dbPath: ':memory:',
      githubPublisherPort: fake,
      clock: { now: () => now },
      pipelineSteps: [],
      worktreeResolver: {
        async resolve() {
          return { worktreePath: realpathSync(root), currentDiffSha256: diff };
        },
      },
    });
    cleanups.push(() => built.app.close());
    const c = built.container;
    await c.jobs.outboxDispatcher.stop();
    await c.jobs.prStatusPoller.stop();

    const owner = await c.services.auth.signUp(
      { orgName: 'Approval Org', email: 'owner@apr.local', displayName: 'Owner', password: 'StrongPassword!123' },
      { correlationId: 'corr-apr' },
    );
    const outsider = await c.services.auth.signUp(
      { orgName: 'Other Org', email: 'other@apr.local', displayName: 'Other', password: 'StrongPassword!123' },
      { correlationId: 'corr-other' },
    );
    const ctx = { orgId: owner.session.organization.id, actorId: owner.session.principal.id, correlationId: 'corr-apr' };

    const { saltHex, hashHex } = c.security.passwordHasher.hash('StrongPassword!123');
    await c.repositories.auth.createPrincipal({
      id: 'usr_non_owner',
      orgId: ctx.orgId,
      email: 'member@apr.local',
      displayName: 'Member',
      initials: 'MB',
      roles: ['member'],
      authSource: 'local_session',
      passwordSalt: saltHex,
      passwordHash: hashHex,
      isActive: true,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    // Downgrade owner's rolesJson to `['member']` so authorization relies on accountableHumanId check.
    await c.dbClient.db
      .update(humanPrincipals)
      .set({ rolesJson: JSON.stringify(['member']) })
      .where(and(eq(humanPrincipals.orgId, ctx.orgId), eq(humanPrincipals.id, ctx.actorId)));

    await c.repositories.securityTargets.create(ctx, {
      ownerPrincipalId: ctx.actorId,
      nowIso: now.toISOString(),
      manifest: targetManifestSchema.parse({
        targetId: 'test',
        displayName: 'Test',
        repoRef: 'https://github.com/example/test',
        githubRepo: 'example/test',
        runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
      }),
    });
    const incident = await c.services.incidents.open(ctx, {
      source: 'audit',
      targetId: 'test',
      accountableHumanId: ctx.actorId,
      severity: 'HIGH',
    });
    await c.services.incidents.transition(ctx, incident.id, 'triaging', { reason: 'Triage' });
    await c.services.incidents.transition(ctx, incident.id, 'exploiting', { reason: 'Exploit' });
    await c.services.incidents.transition(ctx, incident.id, 'contained_remediating', { reason: 'Confirmed' });
    const finding = await c.services.incidents.attachFinding(ctx, incident.id, {
      findingKey: 'V1',
      title: 'Confirmed SQLi',
      vulnClass: 'injection',
      severity: 'HIGH',
      branchName: branch,
    });
    await c.services.incidents.transitionFinding(ctx, incident.id, finding.id, 'engaging');

    const judgeSessionId = await c.repositories.judgeEvidence.startSession({
      orgId: ctx.orgId,
      purpose: 'patch',
      systemId: 'sys-i6',
      incidentId: incident.id,
      findingId: finding.id,
      startedAt: now.toISOString(),
    });
    const pocId = newJudgeRequestId();
    const ctlId = newJudgeRequestId();
    await c.repositories.judgeEvidence.recordRequest({
      orgId: ctx.orgId,
      id: pocId,
      sessionId: judgeSessionId,
      serviceId: 'test',
      purpose: 'poc_replay',
      request: {},
      response: { status: 403 },
      recordedAt: now.toISOString(),
    });
    await c.repositories.judgeEvidence.recordRequest({
      orgId: ctx.orgId,
      id: ctlId,
      sessionId: judgeSessionId,
      serviceId: 'test',
      purpose: 'control',
      request: {},
      response: { status: 200 },
      recordedAt: now.toISOString(),
    });
    await c.repositories.judgeEvidence.finishSession(ctx.orgId, judgeSessionId, {
      verdict: 'fixed',
      verdictDowngraded: false,
      reasoning: 'Fixed',
      citedRequestIds: [pocId, ctlId],
      facts: null,
      modelId: 'mock',
      transcript: [],
      finishedAt: now.toISOString(),
    });

    await c.services.incidents.transitionFinding(ctx, incident.id, finding.id, 'verified', {
      diffSha256: diff,
      finalVerification: {
        findingId: finding.id,
        diffSha256: diff,
        testCommandPassed: true,
        existingTestsUnmodified: true,
        judgeSessionId,
        judgeVerdict: 'fixed',
        verifiedOn: [],
      },
    });
    await c.repositories.incidents.createTrustReport(ctx, {
      incidentId: incident.id,
      findingId: finding.id,
      diffSha256: diff,
      verdict: 'verified',
      gates: (['tests', 'judge_fixed', 'integrity'] as const).map((id) => ({ id, passed: true, detail: 'ok' })),
      judgeSessionId,
      changeClass: null,
      changeClassReasons: [],
      autonomyLevel: null,
      autonomyReason: null,
      warnings: [],
      advisoryReview: null,
      createdAt: now.toISOString(),
    });

    const pendingFinding = await c.services.githubPublisher.publishFinding(ctx, {
      incidentId: incident.id,
      findingId: finding.id,
    });
    const approvals = await c.services.githubPublisher.listApprovals(ctx);
    expect(approvals).toHaveLength(1);
    const approval = approvals[0]!;
    expect(approval.incidentId).toBe(incident.id);
    expect(approval.requestedBy).toBe('system:publisher');
    expect(approval.actionFingerprint).toBe(computeActionFingerprint(null, incident.id, finding.id, diff));

    // Cross-org and non-accountable same-org principals cannot decide the approval.
    await expect(
      c.services.githubPublisher.decideApproval(
        { orgId: outsider.session.organization.id, actorId: outsider.session.principal.id, correlationId: 'c1' },
        approval.id,
        'approved',
      ),
    ).rejects.toThrow();
    await expect(
      c.services.githubPublisher.decideApproval(
        { orgId: ctx.orgId, actorId: 'usr_non_owner', correlationId: 'c2' },
        approval.id,
        'approved',
      ),
    ).rejects.toThrow(ForbiddenError);

    // Fingerprint TOCTOU mismatch rejects and leaves PR uncreated.
    await c.dbClient.db
      .update(approvalRequests)
      .set({ actionFingerprint: 'f'.repeat(64) })
      .where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approval.id)));
    await expect(
      c.services.githubPublisher.decideApproval(ctx, approval.id, 'approved'),
    ).rejects.toThrow(ConflictError);
    expect(fake.openedPrs).toHaveLength(0);

    // Restore fingerprint -> single-use consumption succeeds and replay fails.
    await c.dbClient.db
      .update(approvalRequests)
      .set({ actionFingerprint: approval.actionFingerprint })
      .where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, pendingFinding.approvalRequestId!)));
    const consumed = await c.services.githubPublisher.decideApproval(ctx, approval.id, 'approved');
    expect(consumed.status).toBe('consumed');
    expect(fake.openedPrs).toHaveLength(1);
    await expect(
      c.services.githubPublisher.decideApproval(ctx, approval.id, 'approved'),
    ).rejects.toThrow(ConflictError);

    const persistedFinding = await c.dbClient.db
      .select()
      .from(securityFindings)
      .where(eq(securityFindings.id, finding.id))
      .get();
    expect(persistedFinding?.prNumber).toBeTruthy();
  });

  it('I-7: migrates pre-0017 DB through 0017 and 0018 without cascade loss, preserving incidents, settings, approvals and FK integrity', () => {
    const dir = makeTempDir('antflow-mig0017-');
    const dbPath = path.join(dir, 'pre0017.db');
    const migrationsDir = resolveBackendSrcPath('db', 'migrations');
    const migrationFiles = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql') && f < '0017_')
      .sort();
    expect(migrationFiles.at(-1)).toBe('0016_agent_run_lineage.sql');

    const pre = new DatabaseSync(dbPath);
    pre.exec('CREATE TABLE IF NOT EXISTS _migrations (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL);');
    const recordMigration = pre.prepare('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)');
    for (const file of migrationFiles) {
      const sql = readFileSync(path.join(migrationsDir, file), 'utf-8');
      pre.exec('PRAGMA foreign_keys = OFF');
      pre.exec('BEGIN IMMEDIATE');
      pre.exec(sql);
      recordMigration.run(file, '2026-12-01T00:00:00.000Z');
      pre.exec('COMMIT');
      pre.exec('PRAGMA foreign_keys = ON');
    }

    // Seed pre-0017 worker-centered state with foreign keys enabled.
    pre.exec(`
      PRAGMA foreign_keys = ON;
      INSERT INTO organizations (id, name, created_at, updated_at, slug)
        VALUES ('org_pre', 'Pre Org', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', 'pre-org');
      INSERT INTO human_principals (id, org_id, email, display_name, roles_json, auth_source, created_at, updated_at)
        VALUES ('usr_pre', 'org_pre', 'pre@org.local', 'Pre Admin', '["org_admin"]', 'local_session', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');

      INSERT INTO digital_workers (id, org_id, display_name, role_title, accountable_human_id, lifecycle_state, runtime_binding_ref, created_by, updated_by, created_at, updated_at)
        VALUES
          ('wrk_red', 'org_pre', 'Red Op', 'Red Team Operator', 'usr_pre', 'active', '{"model":{"providerConfigId":"cfg_red","modelId":"claude-sonnet","effort":"high"}}', 'usr_pre', 'usr_pre', '2026-12-01T00:00:00Z', '2026-12-01T01:00:00Z'),
          ('wrk_blue', 'org_pre', 'Blue Eng', 'Blue Team Engineer', 'usr_pre', 'suspended', NULL, 'usr_pre', 'usr_pre', '2026-12-01T00:00:00Z', '2026-12-01T01:00:00Z'),
          ('wrk_gk', 'org_pre', 'Gatekeeper', 'Security Gatekeeper', 'usr_pre', 'suspended', '{"model":{"providerConfigId":"cfg_gk","modelId":"claude-haiku","effort":"medium"}}', 'usr_pre', 'usr_pre', '2026-12-01T00:00:00Z', '2026-12-01T01:00:00Z'),
          ('wrk_retired', 'org_pre', 'Old Arbiter', 'Arbiter', 'usr_pre', 'retired', '{"model":{"providerConfigId":"cfg_old","modelId":"old-model","effort":"low"}}', 'usr_pre', 'usr_pre', '2026-12-01T00:00:00Z', '2026-12-01T01:00:00Z');

      INSERT INTO assignments (id, org_id, worker_id, requester_principal_id, title, goal, acceptance_criteria_json, priority, status, owner_principal_id, created_by, updated_by, created_at, updated_at)
        VALUES ('asg_1', 'org_pre', 'wrk_red', 'usr_pre', 'Investigate', 'Fix', '[]', 'high', 'running', 'usr_pre', 'usr_pre', 'usr_pre', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
      INSERT INTO work_sessions (id, org_id, assignment_id, worker_id, provider_adapter, status, created_by, created_at, updated_at)
        VALUES
          ('sess_inc', 'org_pre', 'asg_1', 'wrk_red', 'bedrock', 'running', 'usr_pre', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
          ('sess_orphan', 'org_pre', 'asg_1', 'wrk_red', 'bedrock', 'completed', 'usr_pre', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');

      INSERT INTO security_incidents (id, org_id, source, target_id, assignment_id, session_id, accountable_human_id, status, title, opened_at, updated_at)
        VALUES ('inc_pre', 'org_pre', 'audit', 'finledger-pay', 'asg_1', 'sess_inc', 'usr_pre', 'contained_remediating', 'Preserved Incident', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');

      INSERT INTO runtime_events (id, org_id, session_id, correlation_id, sequence_number, idempotency_key, event_type, origin, sanitized_payload_json, occurred_at)
        VALUES
          ('evt_keep_1', 'org_pre', 'sess_inc', 'c1', 1, 'k1', 'AUDIT_STARTED', 'pipeline', '{}', '2026-12-01T00:01:00Z'),
          ('evt_keep_2', 'org_pre', 'sess_inc', 'c1', 4, 'k4', 'EXPLOIT_CONFIRMED', 'pipeline', '{}', '2026-12-01T00:02:00Z'),
          ('evt_drop_orphan', 'org_pre', 'sess_orphan', 'c2', 1, 'ko', 'AUDIT_STARTED', 'pipeline', '{}', '2026-12-01T00:03:00Z');

      INSERT INTO approval_requests (id, org_id, session_id, worker_id, action_fingerprint, subject, resource, scope, policy_version, status, expires_at, created_at)
        VALUES
          ('apr_mapped', 'org_pre', 'sess_inc', 'wrk_gk', '${'a'.repeat(64)}', 'Open Draft PR', '{}', 'github_draft_pr', 'B10-v1', 'pending', '2026-12-10T00:00:00Z', '2026-12-01T00:00:00Z'),
          ('apr_unmapped_pending', 'org_pre', 'sess_orphan', 'wrk_red', '${'b'.repeat(64)}', 'Orphan pending', '{}', 'github_draft_pr', 'B10-v1', 'pending', '2026-12-10T00:00:00Z', '2026-12-01T00:00:00Z'),
          ('apr_unmapped_consumed', 'org_pre', 'sess_orphan', 'wrk_red', '${'c'.repeat(64)}', 'Orphan consumed', '{}', 'github_draft_pr', 'B10-v1', 'consumed', '2026-12-10T00:00:00Z', '2026-12-01T00:00:00Z');

      INSERT INTO work_artifacts (id, org_id, assignment_id, session_id, artifact_type, uri_or_path, checksum, provenance_json, review_status, created_at, updated_at)
        VALUES
          ('art_mapped', 'org_pre', 'asg_1', 'sess_inc', 'patch', 'fix.patch', 'sum1', '{}', 'pending', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'),
          ('art_unmapped', 'org_pre', 'asg_1', 'sess_orphan', 'patch', 'old.patch', 'sum2', '{}', 'approved', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');

      INSERT INTO audit_events (id, org_id, actor_principal_id, worker_id, action, target_type, target_id, outcome, correlation_id, evidence_json, occurred_at)
        VALUES ('aud_pre', 'org_pre', 'usr_pre', 'wrk_red', 'workspace:files:read', 'workspace', 'src/app.ts', 'success', 'c1', '{}', '2026-12-01T00:00:00Z');

      INSERT INTO campaigns (id, org_id, target_id, kind, status, accountable_human_id, session_id, created_at, updated_at)
        VALUES ('camp_pre', 'org_pre', 'finledger-pay', 'audit', 'completed', 'usr_pre', 'sess_inc', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');

      INSERT INTO campaign_agent_runs (id, org_id, campaign_id, agent, worker_id, model_id, input_tokens, output_tokens, estimated_usd, started_at, finished_at)
        VALUES
          ('car_1', 'org_pre', 'camp_pre', 'authz-prober', 'wrk_red', 'm', 100, 20, 0.01, '2026-12-01T00:00:00Z', '2026-12-01T00:01:00Z'),
          ('car_2', 'org_pre', 'camp_pre', 'patch-author', 'wrk_blue', 'm', 200, 40, 0.02, '2026-12-01T00:01:00Z', '2026-12-01T00:02:00Z'),
          ('car_3', 'org_pre', 'camp_pre', 'arbiter-judge', 'wrk_red', 'm', 300, 60, 0.03, '2026-12-01T00:02:00Z', '2026-12-01T00:03:00Z'),
          ('car_4', 'org_pre', 'camp_pre', 'anomaly-triage', 'wrk_red', 'm', 50, 10, 0.005, '2026-12-01T00:03:00Z', NULL);
    `);
    pre.close();

    // Open with real database client -> applies 0017 & 0018 via FK-off runner.
    const migrated = createDatabaseClient(dbPath);
    cleanups.push(() => migrated.close());

    // 1. Incidents survive (no cascade delete) and receive max event_sequence.
    const incRow = migrated.raw
      .prepare('SELECT id, event_sequence FROM security_incidents WHERE id = ?')
      .get('inc_pre') as { id: string; event_sequence: number } | undefined;
    expect(incRow).toEqual({ id: 'inc_pre', event_sequence: 4 });

    // 2. agent_settings carries over active model picks and suspended workers, skipping retired workers.
    const settingsRows = migrated.raw
      .prepare('SELECT scope_kind, scope_id, provider_config_id, model_id, effort, enabled FROM agent_settings WHERE org_id = ?')
      .all('org_pre') as Array<{
        scope_kind: string;
        scope_id: string;
        provider_config_id: string | null;
        model_id: string | null;
        effort: string | null;
        enabled: number;
      }>;
    const byKey = new Map(settingsRows.map((r) => [`${r.scope_kind}:${r.scope_id}`, r]));
    expect(byKey.get('team:red')).toMatchObject({
      provider_config_id: 'cfg_red',
      model_id: 'claude-sonnet',
      effort: 'high',
      enabled: 1,
    });
    expect(byKey.get('team:blue')).toMatchObject({
      provider_config_id: null,
      model_id: null,
      enabled: 0,
    });
    expect(byKey.get('agent:gatekeeper-reviewer')).toMatchObject({
      provider_config_id: 'cfg_gk',
      model_id: 'claude-haiku',
      effort: 'medium',
      enabled: 0,
    });
    expect(byKey.has('team:arbiter')).toBe(false); // wrk_retired must not migrate.

    // 3. Approvals rekeyed to incident_id + requested_by; unmapped pending expired.
    const approvalRows = migrated.raw
      .prepare('SELECT id, incident_id, requested_by, status FROM approval_requests WHERE org_id = ?')
      .all('org_pre') as Array<{ id: string; incident_id: string | null; requested_by: string; status: string }>;
    const aprById = new Map(approvalRows.map((a) => [a.id, a]));
    expect(aprById.get('apr_mapped')).toEqual({
      id: 'apr_mapped',
      incident_id: 'inc_pre',
      requested_by: 'legacy:Security Gatekeeper',
      status: 'pending',
    });
    expect(aprById.get('apr_unmapped_pending')).toEqual({
      id: 'apr_unmapped_pending',
      incident_id: null,
      requested_by: 'legacy:Red Team Operator',
      status: 'expired',
    });
    expect(aprById.get('apr_unmapped_consumed')).toEqual({
      id: 'apr_unmapped_consumed',
      incident_id: null,
      requested_by: 'legacy:Red Team Operator',
      status: 'consumed',
    });

    // 4. runtime_events and work_artifacts rekeyed to incident_id cleanly.
    const evtRows = migrated.raw
      .prepare('SELECT id, incident_id FROM runtime_events ORDER BY id')
      .all() as Array<{ id: string; incident_id: string }>;
    expect(evtRows).toEqual([
      { id: 'evt_keep_1', incident_id: 'inc_pre' },
      { id: 'evt_keep_2', incident_id: 'inc_pre' },
    ]);
    const artRows = migrated.raw
      .prepare('SELECT id, incident_id FROM work_artifacts ORDER BY id')
      .all() as Array<{ id: string; incident_id: string | null }>;
    expect(artRows).toEqual([
      { id: 'art_mapped', incident_id: 'inc_pre' },
      { id: 'art_unmapped', incident_id: null },
    ]);

    // 5. audit_events dropped worker_id and kept rows.
    const audCols = migrated.raw.prepare('PRAGMA table_info(audit_events)').all() as Array<{ name: string }>;
    expect(audCols.some((c) => c.name === 'worker_id')).toBe(false);
    expect(migrated.raw.prepare('SELECT COUNT(*) AS cnt FROM audit_events').get()).toEqual({ cnt: 1 });

    // 6. campaign_agent_runs preserves rows & cost totals and maps team accurately.
    const runRows = migrated.raw
      .prepare('SELECT agent, team, input_tokens, output_tokens, estimated_usd FROM campaign_agent_runs ORDER BY id')
      .all() as Array<{ agent: string; team: string; input_tokens: number; output_tokens: number; estimated_usd: number }>;
    expect(runRows).toHaveLength(4);
    expect(runRows.map((r) => [r.agent, r.team])).toEqual([
      ['authz-prober', 'red'],
      ['patch-author', 'blue'],
      ['arbiter-judge', 'arbiter'],
      ['anomaly-triage', 'intel'],
    ]);
    expect(runRows.reduce((s, r) => s + r.input_tokens, 0)).toBe(650);
    expect(runRows.reduce((s, r) => s + r.output_tokens, 0)).toBe(130);
    expect(runRows.reduce((s, r) => s + r.estimated_usd, 0)).toBeCloseTo(0.065, 6);

    // 7. Dropped worker tables are gone and PRAGMA foreign_key_check is completely clean.
    const tables = migrated.raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tables.map((t) => t.name));
    for (const dropped of [
      'digital_workers',
      'job_description_versions',
      'worker_capability_grants',
      'assignments',
      'work_sessions',
      'adversary_variants',
    ]) {
      expect(tableSet.has(dropped)).toBe(false);
    }
    expect(migrated.raw.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });
});
