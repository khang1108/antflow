import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asSchema } from 'ai';
import { ForbiddenError, NotFoundError } from '../../core/errors';
import type { Clock } from '../../core/security/ports';
import type { AuditEventRecord, AuditRepository } from '../../core/audit/auditRepository';
import type {
  CapabilityGrantRecord,
  CapabilityGrantRepository,
} from '../../platform/workers/capabilityGrant.repository';
import { LocalProcessSandboxExecutor, type SandboxExecutor } from '../../engine/sandbox/dockerSandbox';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import { createSecurityTools, type SecurityToolsContext } from './tools';
import type { SecurityCodeGraph } from '../../engine/code-graph';

const FIXED_NOW = '2026-11-21T00:00:00.000Z';

function fakeClock(): Clock {
  return { now: () => new Date(FIXED_NOW) };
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

function makeGrant(overrides: Partial<CapabilityGrantRecord>): CapabilityGrantRecord {
  return {
    id: 'grn_test',
    orgId: 'org_1',
    workerId: 'wrk_1',
    effect: 'allow',
    resourceScope: 'workspace:/tmp',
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

function fakeAuditRepository(): AuditRepository & { records: AuditEventRecord[] } {
  const records: AuditEventRecord[] = [];
  return {
    records,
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

const fixtureGraph: SecurityCodeGraph = {
  artifact: {
    targetId: 'demo-target',
    auditScope: 'full_service',
    stats: { files: 1, symbols: 1, entrypoints: 1, sinks: 1, attackPaths: 1, sharedStateContentions: 0 },
    godNodes: [],
    attackPaths: [
      {
        entrypoint: 'POST /pay',
        sink: 'ledger.write',
        guards: [],
        sharedStateWith: [],
        filesInPath: ['a.ts'],
      },
    ],
    sharedStateContention: [],
    surprisingConnections: [],
    diffBlastRadiusFiles: [],
  },
  nodes: [],
  edges: [],
  externalCalls: [],
};

describe('security-engine tools', () => {
  let workspaceRoot: string;

  beforeEach(() => {
    workspaceRoot = mkdtempSync(path.join(tmpdir(), 'antflow-tools-'));
    execSync('git init -q', { cwd: workspaceRoot });
    execSync('git config user.email test@example.com', { cwd: workspaceRoot });
    execSync('git config user.name Test', { cwd: workspaceRoot });
    writeFileSync(path.join(workspaceRoot, 'app.ts'), 'export const a = 1;\n', 'utf-8');
    writeFileSync(path.join(workspaceRoot, '.env'), 'SECRET=shh\n', 'utf-8');
    execSync('git add -A && git commit -q -m init', { cwd: workspaceRoot });
  });

  afterEach(() => {
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  function buildContext(
    overrides: Partial<SecurityToolsContext> & { grants?: CapabilityGrantRecord[] } = {},
  ): { context: SecurityToolsContext; audit: ReturnType<typeof fakeAuditRepository> } {
    const audit = fakeAuditRepository();
    const { grants, ...rest } = overrides;
    const context: SecurityToolsContext = {
      orgId: 'org_1',
      workerId: 'wrk_1',
      sessionId: 'sess_1',
      workspaceRoot,
      codeGraph: fixtureGraph,
      capabilityGrantRepository: fakeGrantRepository(grants ?? []),
      auditRepository: audit,
      clock: fakeClock(),
      sandboxExecutor: new LocalProcessSandboxExecutor({ maxConcurrent: 1 }) as SandboxExecutor,
      secretRedactor: createSecretRedactor(),
      findingWorktrees: new Map(),
      ...rest,
    };
    return { context, audit };
  }

  describe('query_code_graph', () => {
    it('returns graph data when granted', async () => {
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
      });
      const tools = createSecurityTools(context);
      const result = (await tools.query_code_graph.execute!(
        { query: 'overview' },
        { toolCallId: 't1', messages: [], context: {} },
      )) as Record<string, unknown>;
      expect(result.targetId).toBe('demo-target');
    });

    it('denies and logs audit when no grant exists', async () => {
      const { context, audit } = buildContext({ grants: [] });
      const tools = createSecurityTools(context);
      await expect(
        tools.query_code_graph.execute!({ query: 'overview' }, { toolCallId: 't1', messages: [], context: {} }),
      ).rejects.toThrow(ForbiddenError);
      expect(audit.records.some((r) => r.outcome === 'denied' && r.action === 'workspace:files:read')).toBe(
        true,
      );
    });
  });

  describe('read_file_slice', () => {
    it('reads a slice of an allowed file', async () => {
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
      });
      const tools = createSecurityTools(context);
      const result = (await tools.read_file_slice.execute!(
        { relativePath: 'app.ts' },
        { toolCallId: 't1', messages: [], context: {} },
      )) as { content: string };
      expect(result.content).toContain('export const a = 1;');
    });

    it('blocks reading .env even when the worker is granted workspace:files:read, and logs the denial', async () => {
      const { context, audit } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
      });
      const tools = createSecurityTools(context);
      await expect(
        tools.read_file_slice.execute!({ relativePath: '.env' }, { toolCallId: 't1', messages: [], context: {} }),
      ).rejects.toThrow(ForbiddenError);
      expect(
        audit.records.some(
          (r) => r.outcome === 'denied' && r.targetId === '.env' && r.action === 'workspace:files:read',
        ),
      ).toBe(true);
    });
  });

  describe('list_repo_tree', () => {
    it('lists files and skips sensitive paths', async () => {
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
      });
      const tools = createSecurityTools(context);
      const result = (await tools.list_repo_tree.execute!({}, { toolCallId: 't1', messages: [], context: {} })) as {
        entries: string[];
      };
      expect(result.entries).toContain('app.ts');
      expect(result.entries).not.toContain('.env');
      expect(result.entries.some((e) => e.startsWith('.git'))).toBe(false);
    });
  });

  describe('search_code', () => {
    it('finds matches via an injected ripgrep-like execFileSyncFn', async () => {
      const rgOutput = [
        JSON.stringify({ type: 'begin', data: { path: { text: 'app.ts' } } }),
        JSON.stringify({
          type: 'match',
          data: { path: { text: 'app.ts' }, lines: { text: 'export const a = 1;\n' }, line_number: 1 },
        }),
        JSON.stringify({ type: 'end', data: { path: { text: 'app.ts' } } }),
      ].join('\n');
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
        execFileSyncFn: (() => rgOutput) as never,
      });
      const tools = createSecurityTools(context);
      const result = (await tools.search_code.execute!(
        { query: 'const a' },
        { toolCallId: 't1', messages: [], context: {} },
      )) as { matches: unknown[] };
      expect(result.matches).toHaveLength(1);
    });

    it('returns an empty match list when the injected execFileSyncFn signals rg exit code 1 (no matches)', async () => {
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
        execFileSyncFn: (() => {
          const error = new Error('rg exited 1') as Error & { status: number };
          error.status = 1;
          throw error;
        }) as never,
      });
      const tools = createSecurityTools(context);
      const result = (await tools.search_code.execute!(
        { query: 'nomatch' },
        { toolCallId: 't1', messages: [], context: {} },
      )) as { matches: unknown[] };
      expect(result.matches).toHaveLength(0);
    });
  });

  describe('run_in_sandbox', () => {
    it('denies and logs audit when the worker has no sandbox:exec:run grant', async () => {
      const { context, audit } = buildContext({ grants: [] });
      const tools = createSecurityTools(context);
      await expect(
        tools.run_in_sandbox.execute!({ command: ['node', '-e', '1'] }, { toolCallId: 't1', messages: [], context: {} }),
      ).rejects.toThrow(ForbiddenError);
      expect(audit.records.some((r) => r.outcome === 'denied' && r.action === 'sandbox:exec:run')).toBe(true);
    });

    it('runs the command when granted', async () => {
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'sandbox:exec:run', resourceScope: 'sandbox:session:sess_1' })],
      });
      const tools = createSecurityTools(context);
      const result = (await tools.run_in_sandbox.execute!(
        { command: ['node', '-e', 'console.log(1)'] },
        { toolCallId: 't1', messages: [], context: {} },
      )) as { exitCode: number | null; stdout: string; isolated: boolean };
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('1');
      expect(result.isolated).toBe(false);
    });
  });

  describe('submit_variants', () => {
    const exploit = {
      findingId: 'f1',
      round: 0,
      impactCheck: {
        combinator: 'all' as const,
        probes: [{ method: 'GET' as const, path: '/debug/state', jsonPath: '$.polluted', op: 'eq' as const, value: true }],
      },
      variants: [{ id: 'v1', description: 'pollute', requests: [{ method: 'POST' as const, path: '/prefs', body: '{}' }] }],
    };
    const sandboxGrant = () => makeGrant({ actionScope: 'sandbox:exec:run', resourceScope: 'sandbox:session:sess_1' });

    it('denies and audits a worker without sandbox:exec:run, and a worker with an explicit deny', async () => {
      for (const grants of [
        [],
        [sandboxGrant(), makeGrant({ effect: 'deny', actionScope: 'sandbox:exec:run', resourceScope: 'sandbox:session:sess_1' })],
      ]) {
        const { context, audit } = buildContext({ grants, findingWorktrees: new Map([['f1', workspaceRoot]]) });
        const tools = createSecurityTools(context);
        await expect(
          tools.submit_variants.execute!(exploit, { toolCallId: 't1', messages: [], context: {} }),
        ).rejects.toThrow(ForbiddenError);
        expect(audit.records.some((r) => r.outcome === 'denied' && r.action === 'sandbox:exec:run')).toBe(true);
      }
    });

    it('refuses a finding with no registered worktree even when granted', async () => {
      const { context } = buildContext({ grants: [sandboxGrant()] });
      const tools = createSecurityTools(context);
      await expect(
        tools.submit_variants.execute!(exploit, { toolCallId: 't1', messages: [], context: {} }),
      ).rejects.toThrow(NotFoundError);
    });

    it('accepts a well-formed round-0 exploit when granted', async () => {
      const { context } = buildContext({ grants: [sandboxGrant()], findingWorktrees: new Map([['f1', workspaceRoot]]) });
      const tools = createSecurityTools(context);
      const result = (await tools.submit_variants.execute!(exploit, {
        toolCallId: 't1',
        messages: [],
        context: {},
      })) as { accepted: string[]; impactCheckSha256?: string };
      expect(result.accepted).toEqual(['v1']);
      expect(result.impactCheckSha256).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  describe('apply_worktree_patch', () => {
    const diff = [
      '--- a/app.ts',
      '+++ b/app.ts',
      '@@ -1 +1,2 @@',
      ' export const a = 1;',
      '+export const b = 2;',
      '',
    ].join('\n');

    it('applies a valid unified diff inside a registered worktree', async () => {
      const { context } = buildContext({
        grants: [
          makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` }),
        ],
        findingWorktrees: new Map([['finding-1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);
      const result = (await tools.apply_worktree_patch.execute!(
        { findingId: 'finding-1', unifiedDiff: diff },
        { toolCallId: 't1', messages: [], context: {} },
      )) as { applied: boolean };
      expect(result.applied).toBe(true);
      expect(readFileSync(path.join(workspaceRoot, 'app.ts'), 'utf-8')).toContain('export const b = 2;');
    });

    it('applies a model diff with a miscounted hunk header and no final newline', async () => {
      const { context } = buildContext({
        grants: [
          makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` }),
        ],
        findingWorktrees: new Map([['finding-1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);
      const sloppy = ['--- a/app.ts', '+++ b/app.ts', '@@ -1,3 +1,4 @@', ' export const a = 1;', '+export const c = 3;'].join(
        '\n',
      );
      const result = (await tools.apply_worktree_patch.execute!(
        { findingId: 'finding-1', unifiedDiff: sloppy },
        { toolCallId: 't1', messages: [], context: {} },
      )) as { applied: boolean };
      expect(result.applied).toBe(true);
      expect(readFileSync(path.join(workspaceRoot, 'app.ts'), 'utf-8')).toContain('export const c = 3;');
    });

    it('a malformed hunk gets an actionable error that never reveals server paths', async () => {
      const { context } = buildContext({
        grants: [
          makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` }),
        ],
        findingWorktrees: new Map([['finding-1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);
      const elided = ['--- a/app.ts', '+++ b/app.ts', '@@ -1,3 +1,3 @@', ' export const a = 1;', '...', '+x', ''].join('\n');
      const error = await Promise.resolve(
        tools.apply_worktree_patch.execute!(
          { findingId: 'finding-1', unifiedDiff: elided },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(error?.message).toMatch(/Malformed unified diff at line \d+/);
      expect(error?.message).not.toContain(workspaceRoot);
      expect(error?.message).not.toContain('.antflow-patch-');
    });

    it('rejects a diff whose paths escape the worktree', async () => {
      const { context } = buildContext({
        grants: [
          makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` }),
        ],
        findingWorktrees: new Map([['finding-1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);
      const escapingDiff = ['--- a/../../etc/passwd', '+++ b/../../etc/passwd', '@@ -1 +1 @@', '-x', '+y', ''].join(
        '\n',
      );
      await expect(
        tools.apply_worktree_patch.execute!(
          { findingId: 'finding-1', unifiedDiff: escapingDiff },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);
    });

    it('throws NotFoundError for an unregistered findingId', async () => {
      const { context } = buildContext({
        grants: [
          makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` }),
        ],
        findingWorktrees: new Map(),
      });
      const tools = createSecurityTools(context);
      await expect(
        tools.apply_worktree_patch.execute!(
          { findingId: 'missing', unifiedDiff: diff },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).rejects.toThrow(NotFoundError);
    });

    it('rejects a patch modifying a pre-existing test file and logs a denied audit event', async () => {
      mkdirSync(path.join(workspaceRoot, 'tests'), { recursive: true });
      writeFileSync(path.join(workspaceRoot, 'tests', 'existing.test.ts'), 'export const t = 1;\n', 'utf-8');
      execSync('git add -A && git commit -q -m "add existing test"', { cwd: workspaceRoot });

      const { context, audit } = buildContext({
        grants: [
          makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` }),
        ],
        findingWorktrees: new Map([['finding-1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);
      const editExistingTestDiff = [
        '--- a/tests/existing.test.ts',
        '+++ b/tests/existing.test.ts',
        '@@ -1 +1 @@',
        '-export const t = 1;',
        '+export const t = 2;',
        '',
      ].join('\n');

      await expect(
        tools.apply_worktree_patch.execute!(
          { findingId: 'finding-1', unifiedDiff: editExistingTestDiff },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);
      expect(
        audit.records.some(
          (r) =>
            r.outcome === 'denied' &&
            r.action === 'workspace:worktree:write' &&
            r.evidence?.reason === 'blocked_after_grant',
        ),
      ).toBe(true);
    });

    it('allows a patch adding a brand-new regression test file', async () => {
      const { context } = buildContext({
        grants: [
          makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` }),
        ],
        findingWorktrees: new Map([['finding-1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);
      const newTestDiff = [
        'diff --git a/tests/regression-new.test.ts b/tests/regression-new.test.ts',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/tests/regression-new.test.ts',
        '@@ -0,0 +1 @@',
        '+export const regression = true;',
        '',
      ].join('\n');

      const result = (await tools.apply_worktree_patch.execute!(
        { findingId: 'finding-1', unifiedDiff: newTestDiff },
        { toolCallId: 't1', messages: [], context: {} },
      )) as { applied: boolean };
      expect(result.applied).toBe(true);
      expect(readFileSync(path.join(workspaceRoot, 'tests', 'regression-new.test.ts'), 'utf-8')).toContain(
        'export const regression = true;',
      );
    });
  });

  describe('submit_approval_gate', () => {
    const artifact = {
      approvalRequestId: 'apr_1',
      sessionId: 'sess_1',
      findingId: 'finding-1',
      actionFingerprint: 'a'.repeat(64),
      prMode: 'github_not_connected' as const,
      publishMode: 'human_approval' as const,
      dualOracle: {
        phase: 'phase1_deterministic' as const,
        securityPocRedToGreen: true as const,
        regressionTestsPassed: true as const,
        existingTestsUnmodified: true as const,
        retriesUsed: 0,
        evidenceSummary: 'poc went red to green',
      },
      advisoryReviews: [],
      complianceSummaryTT77: {
        assessmentPeriodMonths: 3 as const,
        highCriticalConfirmedCount: 1,
        falsePositivesFilteredCount: 0,
        recommendation: 'BLOCK_RELEASE_UNTIL_MERGED' as const,
      },
    };

    it('reports pending_persistence honestly when no persistence hook is wired', async () => {
      const { context } = buildContext({
        grants: [
          makeGrant({ actionScope: 'governance:approval:request', resourceScope: 'governance:session:sess_1' }),
        ],
      });
      const tools = createSecurityTools(context);
      const result = (await tools.submit_approval_gate.execute!(artifact, {
        toolCallId: 't1',
        messages: [],
        context: {},
      })) as { status: string };
      expect(result.status).toBe('pending_persistence');
    });

    it('reports accepted when a persistence hook is wired and succeeds', async () => {
      let received: unknown;
      const { context } = buildContext({
        grants: [
          makeGrant({ actionScope: 'governance:approval:request', resourceScope: 'governance:session:sess_1' }),
        ],
        onSubmitApprovalGate: async (a) => {
          received = a;
        },
      });
      const tools = createSecurityTools(context);
      const result = (await tools.submit_approval_gate.execute!(artifact, {
        toolCallId: 't1',
        messages: [],
        context: {},
      })) as { status: string };
      expect(result.status).toBe('accepted');
      expect((received as { approvalRequestId: string }).approvalRequestId).toBe('apr_1');
    });
  });

  describe('get_context_pack', () => {
    it('returns the injected role-scoped ContextPack when workspace:files:read is granted', async () => {
      const samplePack = { role: 'blue', advisory: { advisoryId: 'GHSA-1' }, roundsSummary: [] };
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
        contextPack: samplePack,
      });
      const tools = createSecurityTools(context);
      const result = await tools.get_context_pack.execute!({}, { toolCallId: 't1', messages: [], context: {} });
      expect(result).toEqual(samplePack);
    });

    it('denies get_context_pack and records an audit event when workspace:files:read is missing', async () => {
      const { context, audit } = buildContext({
        grants: [],
        contextPack: { role: 'red' },
      });
      const tools = createSecurityTools(context);
      await expect(
        tools.get_context_pack.execute!({}, { toolCallId: 't1', messages: [], context: {} }),
      ).rejects.toThrow(ForbiddenError);
      expect(audit.records.some((r) => r.outcome === 'denied' && r.action === 'workspace:files:read')).toBe(true);
    });
  });

  describe('REQ-005: search_code cap=50 + groupedByFile, read_file_slice ast_block, load_skill & ports', () => {
    it('REQ_005_search_code_caps_at_50_matches_and_returns_grouped_by_file_summary', async () => {
      const rgLines: string[] = [];
      for (let i = 0; i < 60; i += 1) {
        const file = i < 35 ? 'src/a.ts' : 'src/b.ts';
        rgLines.push(
          JSON.stringify({
            type: 'match',
            data: { path: { text: file }, lines: { text: `const hit${i} = true;\n` }, line_number: i + 1 },
          }),
        );
      }
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
        execFileSyncFn: (() => rgLines.join('\n')) as never,
      });
      const tools = createSecurityTools(context);

      // Schema must enforce MAX_SEARCH_MATCHES = 50
      const schemaResult = await asSchema(tools.search_code.inputSchema).validate?.({ query: 'hit', limit: 51 });
      expect(schemaResult?.success).toBe(false);

      const result = (await tools.search_code.execute!(
        { query: 'hit' },
        { toolCallId: 't1', messages: [], context: {} },
      )) as { matches: unknown[]; groupedByFile?: Record<string, number> };

      expect(result.matches.length).toBeLessThanOrEqual(50);
      expect(result.groupedByFile).toBeDefined();
      expect(result.groupedByFile!['src/a.ts']).toBe(35);
      expect(result.groupedByFile!['src/b.ts']).toBe(15);
    });

    it('REQ_005_read_file_slice_ast_block_returns_compound_block_returns_and_callee_hints', async () => {
      mkdirSync(path.join(workspaceRoot, 'src'), { recursive: true });
      const fileLines = [
        'export function helperCheck(x: number): boolean {',
        '  return x > 0;',
        '}',
        '',
        'export function processOrder(amount: number) {',
        '  const a = 1;',
        '  const b = 2;',
        '  const c = 3;',
        '  const d = 4;',
        '  const e = 5;',
        '  const f = 6;',
        '  const g = 7;',
        '  const h = 8;',
        '  const i = 9;',
        '  const j = 10;',
        '  const k = 11;',
        '  const l = 12;',
        '  const m = 13;',
        '  const n = 14;',
        '  if (!helperCheck(amount)) {',
        '    return { ok: false, reason: "invalid" };',
        '  }',
        '  const total = amount + a + b + c + d + e + f + g + h + i + j + k + l + m + n;',
        '  return { ok: true, total };',
        '}',
      ];
      writeFileSync(path.join(workspaceRoot, 'src', 'orders.ts'), fileLines.join('\n'), 'utf-8');

      const graphWithCallee: SecurityCodeGraph = {
        ...fixtureGraph,
        nodes: [
          {
            id: 'fn:src/orders.ts:helperCheck',
            label: 'helperCheck',
            kind: 'function',
            sourceFile: 'src/orders.ts',
            line: 1,
          },
        ],
      };

      const { context } = buildContext({
        codeGraph: graphWithCallee,
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
      });
      const tools = createSecurityTools(context);

      const result = (await tools.read_file_slice.execute!(
        { relativePath: 'src/orders.ts', mode: 'ast_block', targetLine: 20 },
        { toolCallId: 't1', messages: [], context: {} },
      )) as {
        relativePath: string;
        content: string;
        compoundBlock?: { startLine: number; endLine: number; blockText: string };
        functionSignature?: string | null;
        returnStatements?: Array<{ line: number; text: string }>;
        calleeHints?: Array<{ label: string; sourceFile: string; line: number }>;
      };

      expect(result.compoundBlock).toBeDefined();
      expect(result.functionSignature).toContain('processOrder');
      expect(result.returnStatements).toBeDefined();
      expect(result.returnStatements!.length).toBeGreaterThanOrEqual(2);
      expect(result.calleeHints).toBeDefined();
      expect(result.calleeHints!.some((h) => h.label === 'helperCheck')).toBe(true);
      expect(result.calleeHints!.length).toBeLessThanOrEqual(5);
    });

    it('REQ_005_load_skill_gates_by_iam_validates_ids_and_returns_redacted_playbooks', async () => {
      const deniedCtx = buildContext({ grants: [] });
      const deniedTools = createSecurityTools(deniedCtx.context);
      await expect(
        deniedTools.load_skill.execute!(
          { skillIds: ['owasp-deep'] },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);
      expect(
        deniedCtx.audit.records.some((r) => r.outcome === 'denied' && r.action === 'workspace:files:read'),
      ).toBe(true);

      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:files:read', resourceScope: `workspace:${workspaceRoot}` })],
      });
      const tools = createSecurityTools(context);

      await expect(
        tools.load_skill.execute!(
          { skillIds: ['nonexistent-skill-id'] },
          { toolCallId: 't2', messages: [], context: {} },
        ),
      ).rejects.toThrow(NotFoundError);

      const res = (await tools.load_skill.execute!(
        { skillIds: ['owasp-deep', 'prototype-pollution'] },
        { toolCallId: 't3', messages: [], context: {} },
      )) as { skills: Array<{ id: string; content: string }> };
      expect(res.skills).toHaveLength(2);
      expect(res.skills[0]?.id).toBe('owasp-deep');
      expect(res.skills[0]?.content.length).toBeGreaterThan(50);
    });

    it('REQ_005_query_traffic_and_propose_containment_preserve_stub_when_omitted_and_delegate_redacted_when_provided', async () => {
      const grants = [
        makeGrant({ actionScope: 'monitoring:traffic:read', resourceScope: 'monitoring:target:inc_1' }),
        makeGrant({ actionScope: 'containment:action:propose', resourceScope: 'containment:target:inc_1' }),
      ];

      // Omitted providers preserve honest not_available_in_phase
      const omitted = buildContext({ grants });
      const omittedTools = createSecurityTools(omitted.context);
      expect(
        await omittedTools.query_traffic.execute!(
          {
            incidentId: 'inc_1',
            timeRange: { from: '2026-11-26T00:00:00Z', to: '2026-11-26T01:00:00Z' },
          },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).toEqual({ status: 'not_available_in_phase' });
      expect(
        await omittedTools.propose_containment.execute!(
          { incidentId: 'inc_1', playbookEntryId: 'pb_1', routeScope: ['/pay'], ttlMinutes: 60 },
          { toolCallId: 't2', messages: [], context: {} },
        ),
      ).toEqual({ status: 'not_available_in_phase' });

      // Provided ports delegate and redact secrets
      const wired = buildContext({
        grants,
        trafficReader: async () => ({
          events: [{ path: '/pay', tokenLeak: 'sk-ant-secretvalue123456' }],
        }),
        containmentProposer: async (input) => ({
          proposalId: 'prop_1',
          incidentId: input.incidentId,
          note: 'secret=AKIA1234567890ABCDEF',
        }),
      });
      const wiredTools = createSecurityTools(wired.context);

      const traffic = (await wiredTools.query_traffic.execute!(
        {
          incidentId: 'inc_1',
          timeRange: { from: '2026-11-26T00:00:00Z', to: '2026-11-26T01:00:00Z' },
        },
        { toolCallId: 't3', messages: [], context: {} },
      )) as Record<string, unknown>;
      expect(JSON.stringify(traffic)).not.toContain('sk-ant-secretvalue123456');
      expect(JSON.stringify(traffic)).toContain('[REDACTED_API_KEY]');

      const proposal = (await wiredTools.propose_containment.execute!(
        { incidentId: 'inc_1', playbookEntryId: 'pb_1', routeScope: ['/pay'], ttlMinutes: 60 },
        { toolCallId: 't4', messages: [], context: {} },
      )) as Record<string, unknown>;
      expect(proposal.proposalId).toBe('prop_1');
      expect(JSON.stringify(proposal)).not.toContain('AKIA1234567890ABCDEF');
    });

    it('REQ_005_sandbox_http_probe_checks_iam_delegates_redacted_and_enforces_quota_of_6', async () => {
      const denied = buildContext({
        grants: [],
        httpProber: async () => ({ ok: true, responses: [], healthAliveAfter: true }),
      });
      await expect(
        createSecurityTools(denied.context).sandbox_http_probe.execute!(
          { requests: [{ method: 'GET', path: '/health' }] },
          { toolCallId: 't0', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);

      const grants = [makeGrant({ actionScope: 'sandbox:exec:run', resourceScope: 'sandbox:session:sess_1' })];
      const omittedTools = createSecurityTools(buildContext({ grants }).context);
      expect(
        await omittedTools.sandbox_http_probe.execute!(
          { requests: [{ method: 'GET', path: '/health' }] },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).toEqual({ status: 'not_available_in_phase' });

      let probeCalls = 0;
      const { context } = buildContext({
        grants,
        httpProber: async () => {
          probeCalls += 1;
          return {
            ok: true,
            responses: [{ index: 0, status: 200, bodyPreview: 'Authorization: Bearer my-secret-jwt-token-123' }],
            healthAliveAfter: true,
          };
        },
      });
      const tools = createSecurityTools(context);

      for (let i = 0; i < 6; i += 1) {
        const res = await tools.sandbox_http_probe.execute!(
          { requests: [{ method: 'GET', path: '/health' }] },
          { toolCallId: `p_${i}`, messages: [], context: {} },
        );
        expect('ok' in res && res.ok).toBe(true);
        expect(JSON.stringify(res)).not.toContain('my-secret-jwt-token-123');
      }
      expect(probeCalls).toBe(6);

      await expect(
        tools.sandbox_http_probe.execute!(
          { requests: [{ method: 'GET', path: '/health' }] },
          { toolCallId: 'p_7', messages: [], context: {} },
        ),
      ).rejects.toThrow(/quota|limit|exceeded|6/i);
    });
  });

  describe('REQ-006: edit_file_block & write_new_file with fuzzy matching, syntax linter & auto-revert', () => {
    it('REQ_006_edit_file_block_enforces_iam_worktree_lookup_and_blocks_existing_tests_and_sensitive_paths', async () => {
      mkdirSync(path.join(workspaceRoot, 'tests'), { recursive: true });
      writeFileSync(path.join(workspaceRoot, 'tests', 'existing.test.ts'), 'export const t = 1;\n', 'utf-8');
      execSync('git add -A && git commit -q -m "add test"', { cwd: workspaceRoot });

      // Missing IAM grant
      const noGrant = buildContext({ grants: [], findingWorktrees: new Map([['f1', workspaceRoot]]) });
      await expect(
        createSecurityTools(noGrant.context).edit_file_block.execute!(
          { findingId: 'f1', relativePath: 'app.ts', target: 'export const a = 1;', replacement: 'export const a = 2;' },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);

      // Unregistered findingId
      const writeGrant = makeGrant({
        actionScope: 'workspace:worktree:write',
        resourceScope: `workspace:${workspaceRoot}`,
      });
      const missingWt = buildContext({ grants: [writeGrant], findingWorktrees: new Map() });
      await expect(
        createSecurityTools(missingWt.context).edit_file_block.execute!(
          { findingId: 'missing', relativePath: 'app.ts', target: 'export const a = 1;', replacement: 'export const a = 2;' },
          { toolCallId: 't2', messages: [], context: {} },
        ),
      ).rejects.toThrow(NotFoundError);

      // Pre-existing test file blocked + audited
      const existingTestCtx = buildContext({
        grants: [writeGrant],
        findingWorktrees: new Map([['f1', workspaceRoot]]),
      });
      await expect(
        createSecurityTools(existingTestCtx.context).edit_file_block.execute!(
          {
            findingId: 'f1',
            relativePath: 'tests/existing.test.ts',
            target: 'export const t = 1;',
            replacement: 'export const t = 2;',
          },
          { toolCallId: 't3', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);
      expect(
        existingTestCtx.audit.records.some(
          (r) => r.outcome === 'denied' && r.evidence?.reason === 'blocked_after_grant',
        ),
      ).toBe(true);

      // .env blocked
      await expect(
        createSecurityTools(existingTestCtx.context).edit_file_block.execute!(
          { findingId: 'f1', relativePath: '.env', target: 'SECRET=shh', replacement: 'SECRET=open' },
          { toolCallId: 't4', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);
    });

    it('REQ_006_edit_file_block_supports_exact_and_fuzzy_anchor_matching_and_rejects_ambiguous_targets', async () => {
      const targetCode = [
        'export function greet(name: string): string {',
        '  const normalized = name.trim();',
        '  return `Hello, ${normalized}`;',
        '}',
        '',
        'export function duplicateAnchor(): number {',
        '  const v = 1;',
        '  return v;',
        '}',
        '',
        'export function duplicateAnchorTwo(): number {',
        '  const v = 1;',
        '  return v;',
        '}',
        '',
      ].join('\n');
      writeFileSync(path.join(workspaceRoot, 'greet.ts'), targetCode, 'utf-8');

      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` })],
        findingWorktrees: new Map([['f1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);

      // Exact match
      const exactRes = await tools.edit_file_block.execute!(
        {
          findingId: 'f1',
          relativePath: 'greet.ts',
          target: '  return `Hello, ${normalized}`;',
          replacement: '  return `Hi, ${normalized}`;',
        },
        { toolCallId: 't1', messages: [], context: {} },
      );
      expect(exactRes).toMatchObject({
        applied: true,
        findingId: 'f1',
        relativePath: 'greet.ts',
        matchedMode: 'exact',
      });

      // Fuzzy whitespace/indentation match
      const fuzzyRes = await tools.edit_file_block.execute!(
        {
          findingId: 'f1',
          relativePath: 'greet.ts',
          target: '    const   normalized   =   name.trim();\n    return `Hi, ${normalized}`;',
          replacement: '  const normalized = name.trim().toLowerCase();\n  return `Hi, ${normalized}`;',
        },
        { toolCallId: 't2', messages: [], context: {} },
      );
      expect(fuzzyRes).toMatchObject({
        applied: true,
        findingId: 'f1',
        relativePath: 'greet.ts',
        matchedMode: 'fuzzy',
      });
      expect(readFileSync(path.join(workspaceRoot, 'greet.ts'), 'utf-8')).toContain('toLowerCase()');

      // Ambiguous fuzzy block (neither occurrence is exact, both match similarly) must not mutate disk
      const beforeAmbiguous = readFileSync(path.join(workspaceRoot, 'greet.ts'), 'utf-8');
      await expect(
        tools.edit_file_block.execute!(
          {
            findingId: 'f1',
            relativePath: 'greet.ts',
            target: '    const   v  =  1;\n    return   v;',
            replacement: '  const v = 2;\n  return v;',
          },
          { toolCallId: 't3', messages: [], context: {} },
        ),
      ).rejects.toThrow(/ambiguous|multiple|unique/i);
      expect(readFileSync(path.join(workspaceRoot, 'greet.ts'), 'utf-8')).toBe(beforeAmbiguous);
    });

    it('REQ_006_apply_worktree_patch_rejects_git_renames_to_sensitive_paths_and_existing_tests', async () => {
      writeFileSync(path.join(workspaceRoot, 'src.ts'), 'export const safe = 1;\n', 'utf-8');
      mkdirSync(path.join(workspaceRoot, 'tests'), { recursive: true });
      writeFileSync(path.join(workspaceRoot, 'tests', 'existing.test.ts'), 'export const keep = 1;\n', 'utf-8');

      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` })],
        findingWorktrees: new Map([['finding-1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);

      const renameToEnvDiff = [
        'diff --git a/src.ts b/.env',
        'similarity index 100%',
        'rename from src.ts',
        'rename to .env',
      ].join('\n');

      await expect(
        tools.apply_worktree_patch.execute!(
          { findingId: 'finding-1', unifiedDiff: renameToEnvDiff },
          { toolCallId: 'r1', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);

      const renameToExistingTestDiff = [
        'diff --git a/src.ts b/tests/existing.test.ts',
        'similarity index 100%',
        'rename from src.ts',
        'rename to tests/existing.test.ts',
      ].join('\n');

      await expect(
        tools.apply_worktree_patch.execute!(
          { findingId: 'finding-1', unifiedDiff: renameToExistingTestDiff },
          { toolCallId: 'r2', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);
    });

    it('REQ_006_edit_file_block_reverts_ts_and_json_and_py_files_on_post_edit_syntax_errors', async () => {
      const origTs = 'export const valid = 42;\n';
      const origJson = '{"ok": true}\n';
      const origPy = 'def add(a, b):\n    return a + b\n';
      writeFileSync(path.join(workspaceRoot, 'valid.ts'), origTs, 'utf-8');
      writeFileSync(path.join(workspaceRoot, 'config.json'), origJson, 'utf-8');
      writeFileSync(path.join(workspaceRoot, 'calc.py'), origPy, 'utf-8');

      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` })],
        findingWorktrees: new Map([['f1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);

      // Broken TypeScript
      const badTs = (await tools.edit_file_block.execute!(
        {
          findingId: 'f1',
          relativePath: 'valid.ts',
          target: 'export const valid = 42;',
          replacement: 'export const valid = (((;',
        },
        { toolCallId: 't1', messages: [], context: {} },
      )) as
        | {
            applied: true;
            findingId: string;
            relativePath: string;
            startLine: number;
            endLine: number;
            matchedMode: 'exact' | 'fuzzy';
          }
        | {
            applied: false;
            reverted: true;
            syntaxErrors: string[];
            previewWithEdit: string;
            originalSnippet: string;
          };
      expect(badTs).toMatchObject({ applied: false, reverted: true });
      if (!badTs.applied) {
        expect(badTs.syntaxErrors.length).toBeGreaterThan(0);
        expect(badTs.originalSnippet).toContain('42');
      }
      expect(readFileSync(path.join(workspaceRoot, 'valid.ts'), 'utf-8')).toBe(origTs);

      // Broken JSON
      const badJson = await tools.edit_file_block.execute!(
        {
          findingId: 'f1',
          relativePath: 'config.json',
          target: '{"ok": true}',
          replacement: '{"ok": }',
        },
        { toolCallId: 't2', messages: [], context: {} },
      );
      expect(badJson).toMatchObject({ applied: false, reverted: true });
      expect(readFileSync(path.join(workspaceRoot, 'config.json'), 'utf-8')).toBe(origJson);

      // Broken Python
      const badPy = await tools.edit_file_block.execute!(
        {
          findingId: 'f1',
          relativePath: 'calc.py',
          target: '    return a + b',
          replacement: 'return (a +',
        },
        { toolCallId: 't3', messages: [], context: {} },
      );
      expect(badPy).toMatchObject({ applied: false, reverted: true });
      expect(readFileSync(path.join(workspaceRoot, 'calc.py'), 'utf-8')).toBe(origPy);
    });

    it('REQ_006_write_new_file_creates_new_regression_test_rejects_existing_and_unlinks_on_syntax_error', async () => {
      const { context } = buildContext({
        grants: [makeGrant({ actionScope: 'workspace:worktree:write', resourceScope: `workspace:${workspaceRoot}` })],
        findingWorktrees: new Map([['f1', workspaceRoot]]),
      });
      const tools = createSecurityTools(context);

      // Rejects existing file in worktree / HEAD
      await expect(
        tools.write_new_file.execute!(
          { findingId: 'f1', relativePath: 'app.ts', content: 'export const x = 1;\n' },
          { toolCallId: 't1', messages: [], context: {} },
        ),
      ).rejects.toThrow(/already exists|exists/i);

      // Rejects sensitive path
      await expect(
        tools.write_new_file.execute!(
          { findingId: 'f1', relativePath: '.env.local', content: 'SECRET=1\n' },
          { toolCallId: 't2', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);

      // Auto-unlinks on syntax error
      const badNew = await tools.write_new_file.execute!(
        { findingId: 'f1', relativePath: 'src/broken.ts', content: 'export const x = (((;\n' },
        { toolCallId: 't3', messages: [], context: {} },
      );
      expect(badNew).toMatchObject({ created: false, reverted: true });
      expect(() => readFileSync(path.join(workspaceRoot, 'src', 'broken.ts'), 'utf-8')).toThrow(/ENOENT/);

      // Rejects pre-existing test file with ForbiddenError (even if removed from working tree while still in HEAD)
      mkdirSync(path.join(workspaceRoot, 'tests'), { recursive: true });
      writeFileSync(path.join(workspaceRoot, 'tests', 'preexisting.test.ts'), 'export const orig = 1;\n', 'utf-8');
      execSync('git add -A && git commit -q -m "seed preexisting test"', { cwd: workspaceRoot });
      await expect(
        tools.write_new_file.execute!(
          { findingId: 'f1', relativePath: 'tests/preexisting.test.ts', content: 'export const tampered = 2;\n' },
          { toolCallId: 't_pre', messages: [], context: {} },
        ),
      ).rejects.toThrow(ForbiddenError);

      // Allows brand-new regression test file when syntax is valid
      const goodNewTest = await tools.write_new_file.execute!(
        {
          findingId: 'f1',
          relativePath: 'tests/regression-new.test.ts',
          content: 'export const regressionPassed = true;\n',
        },
        { toolCallId: 't4', messages: [], context: {} },
      );
      expect(goodNewTest).toEqual({
        created: true,
        findingId: 'f1',
        relativePath: 'tests/regression-new.test.ts',
      });
      expect(readFileSync(path.join(workspaceRoot, 'tests', 'regression-new.test.ts'), 'utf-8')).toContain(
        'regressionPassed = true',
      );
    });
  });

  describe('Phase 1 — Universal Graph ACI modes (trace_call_chain, inspect_route_contract, find_shared_io, fleet_trust_gaps)', () => {
    it('enforces listEffectiveByWorker deny precedence and scrubs secrets via SecretRedactor across all 4 new modes', async () => {
      const embeddedPat = 'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
      const customSecret = 'org-internal-signing-secret-xyz987';

      const richGraph: SecurityCodeGraph = {
        artifact: {
          targetId: 'storefront-bff',
          auditScope: 'full_service',
          stats: {
            files: 1,
            symbols: 1,
            entrypoints: 1,
            sinks: 1,
            attackPaths: 1,
            sharedStateContentions: 1,
          },
          godNodes: [],
          attackPaths: [],
          sharedStateContention: [],
          surprisingConnections: [],
          diffBlastRadiusFiles: [],
        },
        nodes: [
          {
            id: 'entry:src/orders.ts:10:POST:/orders/checkout',
            label: 'POST /orders/checkout',
            kind: 'entry_http',
            sourceFile: 'src/orders.ts',
            line: 10,
            metadata: {
              httpMethod: 'POST',
              routePath: '/orders/checkout',
              inputSchemaName: `CheckoutDto_${customSecret}`,
              inputSchemaFields: [
                { name: 'sku', type: 'string', required: true, source: 'body', validator: 'zod' },
              ],
              acceptedHeaders: ['x-user-id'],
              ioEffects: ['DB_READ', 'DB_WRITE', 'HTTP_CLIENT'],
              txScoped: false,
              hasAwaitBetweenReadAndWrite: true,
            },
          },
          {
            id: 'fn:src/orders.ts:reserveInventory',
            label: 'reserveInventory()',
            kind: 'function',
            sourceFile: 'src/orders.ts',
            line: 25,
            metadata: {
              signatureSummary: `async function reserveInventory(token = "${embeddedPat}")`,
              ioEffects: ['DB_READ', 'DB_WRITE', 'HTTP_CLIENT'],
              txScoped: false,
              hasAwaitBetweenReadAndWrite: true,
            },
          },
          {
            id: `store:stock_${customSecret}`,
            label: `stock_${customSecret}`,
            kind: 'state_store',
            sourceFile: 'src/orders.ts',
            line: 30,
            metadata: { storeName: `stock_${customSecret}` },
          },
          {
            id: 'channel:http:http://inventory-svc/internal/stock/:sku/reserve',
            label: 'HTTP http://inventory-svc/internal/stock/:sku/reserve',
            kind: 'channel',
            sourceFile: 'src/orders.ts',
            line: 35,
            metadata: {
              channelProtocol: 'http',
              channelName: 'http://inventory-svc/internal/stock/:sku/reserve',
              forwardedHeaders: ['x-user-id'],
            },
          },
        ],
        edges: [
          {
            source: 'entry:src/orders.ts:10:POST:/orders/checkout',
            target: 'fn:src/orders.ts:reserveInventory',
            relation: 'calls',
            confidence: 'EXTRACTED',
            location: 'src/orders.ts:12',
          },
          {
            source: 'fn:src/orders.ts:reserveInventory',
            target: `store:stock_${customSecret}`,
            relation: 'reads_state',
            confidence: 'EXTRACTED',
            location: 'src/orders.ts:28',
          },
          {
            source: 'fn:src/orders.ts:reserveInventory',
            target: `store:stock_${customSecret}`,
            relation: 'writes_state',
            confidence: 'EXTRACTED',
            location: 'src/orders.ts:31',
          },
          {
            source: 'fn:src/orders.ts:reserveInventory',
            target: 'channel:http:http://inventory-svc/internal/stock/:sku/reserve',
            relation: 'publishes_to',
            confidence: 'EXTRACTED',
            location: 'src/orders.ts:35',
          },
        ],
        externalCalls: [],
      };

      const fleetProvider = () => ({
        services: [
          { targetId: 'storefront-bff', files: 1, entrypoints: 1, sinks: 1, externalCalls: 0 },
          { targetId: 'inventory-svc', files: 1, entrypoints: 1, sinks: 1, externalCalls: 0 },
        ],
        crossServiceLinks: [
          {
            producerServiceId: 'storefront-bff',
            consumerServiceId: 'inventory-svc',
            protocol: 'http' as const,
            channelName: '/internal/stock/:sku/reserve',
            source: 'static_ast' as const,
            confidence: 'EXTRACTED' as const,
            forwardedIdentityHeaders: ['x-user-id'],
            trustGap: true,
          },
        ],
        fleetDependencyIndex: {},
        crossServiceAttackPaths: [],
        trustGaps: [
          {
            producerServiceId: 'storefront-bff',
            producerEntry: 'POST /orders/checkout',
            consumerServiceId: 'inventory-svc',
            consumerRoute: '/internal/stock/:sku/reserve',
            protocol: 'http' as const,
            forwardedIdentityHeaders: ['x-user-id'],
            forwardedIdentityFields: [],
            acceptedIdentityInputs: ['x-user-id'],
            consumerGuarded: false as const,
            reason: `Unguarded internal route leaked ${embeddedPat} and ${customSecret}`,
          },
        ],
      });

      // Verify top-level inputSchema remains a plain JSON Schema object for Bedrock tool-calling
      const { context: allowedCtx } = buildContext({
        codeGraph: richGraph,
        fleetGraphProvider: fleetProvider,
        secretRedactor: createSecretRedactor([customSecret]),
        grants: [
          makeGrant({
            id: 'g-allow',
            effect: 'allow',
            actionScope: 'workspace:files:read',
            resourceScope: `workspace:${workspaceRoot}`,
          }),
        ],
      });
      const allowedTools = createSecurityTools(allowedCtx);
      const jsonSchema = await asSchema(allowedTools.query_code_graph.inputSchema).jsonSchema;
      expect(jsonSchema.type).toBe('object');

      const traceOut = await allowedTools.query_code_graph.execute!(
        {
          query: 'trace_call_chain',
          filter: { symbolOrRoute: 'POST /orders/checkout', direction: 'callees', maxDepth: 4, crossRepo: true },
        },
        { toolCallId: 'ug-1', messages: [], context: {} },
      );
      const contractOut = await allowedTools.query_code_graph.execute!(
        { query: 'inspect_route_contract', filter: { route: '/orders/checkout' } },
        { toolCallId: 'ug-2', messages: [], context: {} },
      );
      const sharedIoOut = await allowedTools.query_code_graph.execute!(
        { query: 'find_shared_io', filter: { resourceId: 'stock' } },
        { toolCallId: 'ug-3', messages: [], context: {} },
      );
      const trustGapsOut = await allowedTools.query_code_graph.execute!(
        { query: 'fleet_trust_gaps', filter: 'storefront-bff' },
        { toolCallId: 'ug-4', messages: [], context: {} },
      );

      for (const payload of [traceOut, contractOut, sharedIoOut, trustGapsOut]) {
        const serialized = JSON.stringify(payload);
        expect(serialized).not.toContain(embeddedPat);
        expect(serialized).not.toContain(customSecret);
      }

      // Explicit deny via listEffectiveByWorker overrides allow across all 4 modes
      const { context: deniedCtx, audit: deniedAudit } = buildContext({
        codeGraph: richGraph,
        fleetGraphProvider: fleetProvider,
        grants: [
          makeGrant({
            id: 'g-allow',
            effect: 'allow',
            actionScope: 'workspace:files:read',
            resourceScope: `workspace:${workspaceRoot}`,
          }),
          makeGrant({
            id: 'g-deny',
            effect: 'deny',
            actionScope: 'workspace:files:read',
            resourceScope: `workspace:${workspaceRoot}`,
          }),
        ],
      });
      const deniedTools = createSecurityTools(deniedCtx);

      const deniedInputs = [
        { query: 'trace_call_chain' as const, filter: 'POST /orders/checkout' },
        { query: 'inspect_route_contract' as const, filter: '/orders/checkout' },
        { query: 'find_shared_io' as const, filter: 'stock' },
        { query: 'fleet_trust_gaps' as const },
      ];
      for (const inp of deniedInputs) {
        await expect(
          deniedTools.query_code_graph.execute!(inp, { toolCallId: `d-${inp.query}`, messages: [], context: {} }),
        ).rejects.toThrow(ForbiddenError);
      }
      const deniedRecords = deniedAudit.records.filter(
        (r) => r.outcome === 'denied' && r.action === 'workspace:files:read',
      );
      expect(deniedRecords).toHaveLength(4);
    });
  });
});
