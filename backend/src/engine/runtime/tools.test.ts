import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ForbiddenError, NotFoundError } from '../../core/errors';
import type { Clock } from '../../core/security/ports';
import type { AuditEventRecord, AuditRepository } from '../../core/audit/auditRepository';
import type {
  CapabilityGrantRecord,
  CapabilityGrantRepository,
} from '../../workers/capabilityGrant.repository';
import { LocalProcessSandboxExecutor, type SandboxExecutor } from './dockerSandbox';
import { createSecretRedactor } from '../guardrails/secretRedactor';
import { createSecurityTools, type SecurityToolsContext } from './tools';
import type { SecurityCodeGraph } from '../code-graph';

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
});
