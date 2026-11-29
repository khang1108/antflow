import { execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { MockLanguageModelV3 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AuditEventRecord, AuditRepository } from '../../../core/audit/auditRepository';
import type { Clock } from '../../../core/security/ports';
import type {
  CapabilityGrantRecord,
  CapabilityGrantRepository,
} from '../../../platform/workers/capabilityGrant.repository';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { UPDATE_SCRATCHPAD_TOOL_NAME } from '../../harness/agentHarness';
import { createTargetArchitectureProfileStore } from '../../harness/architectureMemory';
import type { SandboxExecutor, SandboxRunResult } from '../../../engine/sandbox/dockerSandbox';
import { runReconPhase } from './reconRunner';

const FIXED_ISO = '2026-11-28T04:00:00.000Z';

function fakeClock(): Clock {
  return { now: () => new Date(FIXED_ISO) };
}

function makeGrant(actionScope: string, resourceScope: string): CapabilityGrantRecord {
  return {
    id: `grn_${actionScope}`,
    orgId: 'org_1',
    workerId: 'wrk_recon',
    effect: 'allow',
    resourceScope,
    actionScope,
    conditions: {},
    issuerPrincipalId: 'human_1',
    policyVersion: 'iam-policy.v1',
    expiresAt: null,
    revokedAt: null,
    createdAt: FIXED_ISO,
  };
}

function fakeGrantRepo(): CapabilityGrantRepository {
  const grants: CapabilityGrantRecord[] = [
    makeGrant('workspace:files:read', 'workspace:*'),
    makeGrant('workspace:worktree:write', 'workspace:*'),
    makeGrant('sandbox:exec:run', 'sandbox:*'),
    makeGrant('governance:approval:request', 'governance:*'),
  ];
  return {
    async listByWorker() {
      return grants;
    },
    async listActiveByWorker() {
      return grants;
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
      throw new Error('not implemented');
    },
  };
}

function fakeAuditRepo(): AuditRepository {
  const events: AuditEventRecord[] = [];
  return {
    async append(ctx, input) {
      const record: AuditEventRecord = {
        id: `aud_${events.length + 1}`,
        orgId: ctx.orgId,
        actorPrincipalId: ctx.actorId,
        workerId: input.workerId ?? null,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        outcome: input.outcome,
        correlationId: ctx.correlationId,
        evidence: input.evidence ?? {},
        occurredAt: FIXED_ISO,
      };
      events.push(record);
      return record;
    },
    async listByOrg() {
      return events;
    },
  };
}

function fakeSandbox(): SandboxExecutor {
  const okResult: SandboxRunResult = {
    exitCode: 0,
    stdout: '',
    stderr: '',
    timedOut: false,
    durationMs: 1,
    isolated: true,
  };
  return {
    async run() {
      return okResult;
    },
    async checkHealth() {
      return { status: 'ok' };
    },
  };
}

function toolCallTurn(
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

describe('REQ-V70-2A: Two-Tier Hierarchical Recon, Track Context Isolation & Architecture Memory Re-Hydration', () => {
  let repoRoot: string;

  beforeEach(() => {
    repoRoot = mkdtempSync(path.join(tmpdir(), 'antflow-hier-recon-'));
    execSync('git init -q -b main', { cwd: repoRoot });
    execSync('git config user.email recon-test@example.com', { cwd: repoRoot });
    execSync('git config user.name ReconTest', { cwd: repoRoot });

    mkdirSync(path.join(repoRoot, 'src', 'middleware'), { recursive: true });
    mkdirSync(path.join(repoRoot, 'src', 'store'), { recursive: true });
    mkdirSync(path.join(repoRoot, 'src', 'routes'), { recursive: true });

    writeFileSync(
      path.join(repoRoot, 'package.json'),
      JSON.stringify({ name: 'hier-target', version: '1.0.0' }, null, 2),
      'utf-8',
    );

    // Sensitive .env file that must never pass groundHypothesisFiles
    writeFileSync(path.join(repoRoot, '.env'), 'SUPER_SECRET=1\n', 'utf-8');

    // File 1: Auth middleware + Track 1 private marker
    writeFileSync(
      path.join(repoRoot, 'src', 'middleware', 'auth.ts'),
      [
        "import jwt from 'jsonwebtoken';",
        "export const TRACK_1_ONLY_SECRET_MARKER = 'TRACK_1_PRIVATE_FILE_SLICE_99421';",
        'export function requireAuth(req: Record<string, unknown>, _res: unknown, next: () => void) {',
        "  jwt.verify(String(req.authorization ?? ''), 'pub-key');",
        '  next();',
        '}',
      ].join('\n'),
      'utf-8',
    );

    // File 2: Shared state store for state_contention_surface
    writeFileSync(
      path.join(repoRoot, 'src', 'store', 'ledgerStore.ts'),
      [
        'export const ledgerStore = {',
        '  balances: new Map<string, number>(),',
        '  debit(accountId: string, amount: number) {',
        '    const current = this.balances.get(accountId) ?? 0;',
        '    this.balances.set(accountId, current - amount);',
        '  },',
        '  credit(accountId: string, amount: number) {',
        '    const current = this.balances.get(accountId) ?? 0;',
        '    this.balances.set(accountId, current + amount);',
        '  },',
        '};',
      ].join('\n'),
      'utf-8',
    );

    // File 3: Guarded & unguarded auth/admin routes
    writeFileSync(
      path.join(repoRoot, 'src', 'routes', 'authRoutes.ts'),
      [
        "import { Router } from 'express';",
        "import { requireAuth } from '../middleware/auth';",
        'export const authRouter = Router();',
        "authRouter.get('/profile', requireAuth, (_req, res) => {",
        '  res.json({ ok: true });',
        '});',
        "authRouter.post('/admin/override', (_req, res) => {",
        '  res.json({ overridden: true });',
        '});',
      ].join('\n'),
      'utf-8',
    );

    // File 4: Concurrent unlocked state writers on ledgerStore
    writeFileSync(
      path.join(repoRoot, 'src', 'routes', 'ledgerRoutes.ts'),
      [
        "import { Router } from 'express';",
        "import { requireAuth } from '../middleware/auth';",
        "import { ledgerStore } from '../store/ledgerStore';",
        'export const ledgerRouter = Router();',
        "ledgerRouter.post('/wallets/:id/withdraw', requireAuth, (req, res) => {",
        '  ledgerStore.debit(req.params.id, Number(req.body.amount));',
        '  res.json({ ok: true });',
        '});',
        "ledgerRouter.post('/wallets/:id/refund', requireAuth, (req, res) => {",
        '  ledgerStore.credit(req.params.id, Number(req.body.amount));',
        '  res.json({ ok: true });',
        '});',
      ].join('\n'),
      'utf-8',
    );

    // File 5: Outbound HTTP & redirect sinks for external_io_surface
    writeFileSync(
      path.join(repoRoot, 'src', 'routes', 'webhookRoutes.ts'),
      [
        "import { Router } from 'express';",
        'export const webhookRouter = Router();',
        "webhookRouter.post('/webhooks/preview', (req, res) => {",
        '  fetch(String(req.body.url)).then(() => res.redirect(String(req.body.next)));',
        '});',
      ].join('\n'),
      'utf-8',
    );

    // File 6: Express app entrypoint mounting routers
    writeFileSync(
      path.join(repoRoot, 'src', 'app.ts'),
      [
        "import express from 'express';",
        "import { authRouter } from './routes/authRoutes';",
        "import { ledgerRouter } from './routes/ledgerRoutes';",
        "import { webhookRouter } from './routes/webhookRoutes';",
        'export function createApp() {',
        '  const app = express();',
        "  app.use('/api', authRouter);",
        "  app.use('/api', ledgerRouter);",
        "  app.use('/hooks', webhookRouter);",
        '  return app;',
        '}',
      ].join('\n'),
      'utf-8',
    );

    execSync('git add src package.json && git commit -q -m "initial multi-surface target"', {
      cwd: repoRoot,
    });
  });

  afterEach(() => {
    rmSync(repoRoot, { recursive: true, force: true });
  });

  it('enforces 100% track context-window isolation, grounds/deduplicates/sorts hypotheses, and persists architecture memory', async () => {
    const architectureMemory = createTargetArchitectureProfileStore();
    const stepCountersByTrack = new Map<number, number>();
    let sawPrivateMarkerInsideTrack1 = false;
    let subsequentTrackStepCount = 0;

    const model = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        const promptJson = JSON.stringify(callOptions.prompt);
        const trackMatch = promptJson.match(/Scoped Reconnaissance Track (\d+) of (\d+)/);
        const trackNumber = trackMatch ? Number(trackMatch[1]) : 1;
        const stepInTrack = stepCountersByTrack.get(trackNumber) ?? 0;
        stepCountersByTrack.set(trackNumber, stepInTrack + 1);

        if (trackNumber === 1) {
          if (stepInTrack === 0) {
            return toolCallTurn([
              {
                toolCallId: 't1_read',
                toolName: 'read_file_slice',
                input: { relativePath: 'src/middleware/auth.ts', startLine: 1, endLine: 20 },
              },
            ]);
          }
          if (stepInTrack === 1) {
            if (promptJson.includes('TRACK_1_PRIVATE_FILE_SLICE_99421')) {
              sawPrivateMarkerInsideTrack1 = true;
            }
            return toolCallTurn([
              {
                toolCallId: 't1_pad',
                toolName: UPDATE_SCRATCHPAD_TOOL_NAME,
                input: {
                  verifiedGuards: ['GET /api/profile guarded by requireAuth'],
                  notes: ['ORG_1_EXCLUSIVE_RECON_NOTE_7788'],
                },
              },
            ]);
          }
          return toolCallTurn([
            {
              toolCallId: 't1_emit',
              toolName: 'emit_track_findings',
              input: {
                entrypoints: [
                  {
                    kind: 'http_route',
                    methodOrAction: 'POST /api/admin/override',
                    location: 'src/routes/authRoutes.ts:7',
                  },
                ],
                trustBoundaries: ['public-http-ingress'],
                hypotheses: [
                  {
                    id: 'H-AUTH',
                    title: 'Unauthenticated admin override endpoint',
                    cweId: 'CWE-862',
                    severity: 'HIGH',
                    affectedFiles: [
                      'src/routes/authRoutes.ts:7',
                      'src/nonexistent.ts',
                      '../../etc/passwd',
                      '.env',
                    ],
                    attackVector: 'POST /api/admin/override without requireAuth middleware',
                    whyStaticScannerMisses: 'Sibling route in same router has requireAuth',
                  },
                ],
              },
            },
          ]);
        }

        // Every step of Track 2+ MUST have a fresh context window with ZERO leakage from Track 1
        subsequentTrackStepCount += 1;
        expect(promptJson).not.toContain('TRACK_1_PRIVATE_FILE_SLICE_99421');
        expect(promptJson).not.toContain('ORG_1_EXCLUSIVE_RECON_NOTE_7788');

        if (trackNumber === 2) {
          if (stepInTrack === 0) {
            return toolCallTurn([
              {
                toolCallId: 't2_read',
                toolName: 'read_file_slice',
                input: { relativePath: 'src/store/ledgerStore.ts', startLine: 1, endLine: 20 },
              },
            ]);
          }
          return toolCallTurn([
            {
              toolCallId: 't2_emit',
              toolName: 'emit_track_findings',
              input: {
                entrypoints: [
                  {
                    kind: 'http_route',
                    methodOrAction: 'POST /api/wallets/:id/withdraw',
                    location: 'src/routes/ledgerRoutes.ts:5',
                  },
                ],
                trustBoundaries: ['ledger-state-boundary'],
                hypotheses: [
                  {
                    id: 'H-RACE',
                    title: 'Concurrent double-spend race on ledgerStore',
                    cweId: 'CWE-362',
                    severity: 'CRITICAL',
                    affectedFiles: ['src/routes/ledgerRoutes.ts', 'src/store/ledgerStore.ts'],
                    attackVector: 'Parallel POST /api/wallets/:id/withdraw requests without lock',
                    whyStaticScannerMisses: 'Requires multi-request interleaving across shared Map',
                  },
                  {
                    // Duplicate overlapping hypothesis with Track 1 (same CWE-862 + overlapping src/routes/authRoutes.ts)
                    id: 'H-AUTH-DUP',
                    title: 'Duplicate auth hypothesis on authRoutes',
                    cweId: 'cwe-862',
                    severity: 'MEDIUM',
                    affectedFiles: ['src/routes/authRoutes.ts'],
                    attackVector: 'POST /api/admin/override',
                    whyStaticScannerMisses: 'Router-level inspection needed',
                  },
                ],
              },
            },
          ]);
        }

        // Track 3+ (e.g. external_io_surface)
        return toolCallTurn([
          {
            toolCallId: `t${trackNumber}_emit`,
            toolName: 'emit_track_findings',
            input: {
              entrypoints: [
                {
                  kind: 'http_route',
                  methodOrAction: 'POST /hooks/webhooks/preview',
                  location: 'src/routes/webhookRoutes.ts:3',
                },
              ],
              trustBoundaries: ['outbound-webhook-fetch'],
              hypotheses: [
                {
                  id: 'H-GHOST-ONLY',
                  title: 'Purely hallucinated file hypothesis',
                  cweId: 'CWE-918',
                  severity: 'HIGH',
                  affectedFiles: ['src/hallucinatedGhost.ts', '.env', '../../etc/shadow'],
                  attackVector: 'Unreachable',
                  whyStaticScannerMisses: 'Hallucinated path',
                },
              ],
            },
          },
        ]);
      },
    });

    const reconResult = await runReconPhase({
      model,
      targetId: 'hier-target',
      auditScope: 'full_service',
      mode: 'auto',
      architectureMemory,
      toolsContext: {
        orgId: 'org_1',
        sessionId: 'sess_hier_1',
        workerId: 'wrk_recon',
        workspaceRoot: repoRoot,
        capabilityGrantRepository: fakeGrantRepo(),
        auditRepository: fakeAuditRepo(),
        clock: fakeClock(),
        sandboxExecutor: fakeSandbox(),
        secretRedactor: createSecretRedactor(),
        findingWorktrees: new Map(),
      },
    });

    expect(sawPrivateMarkerInsideTrack1).toBe(true);
    expect(subsequentTrackStepCount).toBeGreaterThanOrEqual(2);
    expect(reconResult.modeUsed).toBe('hierarchical');
    expect(reconResult.trackSummaries.length).toBeGreaterThanOrEqual(2);
    expect(reconResult.trackSummaries.map((t) => t.trackId)).toEqual(
      expect.arrayContaining(['auth_guard_surface', 'state_contention_surface', 'external_io_surface']),
    );

    const threatModel = reconResult.threatModel;
    expect(threatModel).not.toBeNull();
    // Deduplicated CWE-862 + dropped purely-hallucinated H-GHOST-ONLY -> exactly 2 grounded hypotheses
    expect(threatModel?.hypotheses).toHaveLength(2);
    // Sorted CRITICAL before HIGH
    expect(threatModel?.hypotheses.map((h) => h.severity)).toEqual(['CRITICAL', 'HIGH']);
    expect(threatModel?.hypotheses[0]?.cweId).toBe('CWE-362');
    expect(threatModel?.hypotheses[1]?.cweId).toBe('CWE-862');
    // Grounding kept ONLY real workspace files and stripped src/nonexistent.ts, ../../etc/passwd, and .env
    expect(threatModel?.hypotheses[1]?.affectedFiles).toEqual(['src/routes/authRoutes.ts']);

    // Architecture profile synthesized and persisted for (org_1, hier-target, commitSha)
    const headSha = execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf-8' }).trim();
    expect(reconResult.architectureProfile).not.toBeNull();
    expect(reconResult.architectureProfile?.commitSha).toBe(headSha);
    const storedProfile = architectureMemory.get({
      orgId: 'org_1',
      targetId: 'hier-target',
      commitSha: headSha,
    });
    expect(storedProfile).not.toBeNull();
    expect(storedProfile?.verifiedNotes).toContain('ORG_1_EXCLUSIVE_RECON_NOTE_7788');
  });

  it('re-hydrates <architecture_memory> on follow-up diff_scoped Recon for same org and blocks cross-org leakage', async () => {
    const architectureMemory = createTargetArchitectureProfileStore();

    // Run 1 (org_1, full_service): populates architectureMemory for org_1
    const seedModel = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        const promptJson = JSON.stringify(callOptions.prompt);
        const isFirstTrack = promptJson.includes('Scoped Reconnaissance Track 1 of');
        if (isFirstTrack && !promptJson.includes('ORG_1_TENANT_MEMORY_SENTINEL')) {
          return toolCallTurn([
            {
              toolCallId: 'seed_pad',
              toolName: UPDATE_SCRATCHPAD_TOOL_NAME,
              input: {
                verifiedGuards: ['requireAuth on /api/profile'],
                notes: ['ORG_1_TENANT_MEMORY_SENTINEL'],
              },
            },
          ]);
        }
        return toolCallTurn([
          {
            toolCallId: `seed_emit_${Math.random().toString(36).slice(2, 7)}`,
            toolName: 'emit_track_findings',
            input: {
              entrypoints: [],
              trustBoundaries: ['org-1-boundary'],
              hypotheses: [
                {
                  id: 'H-SEED',
                  title: 'Missing guard on admin override',
                  cweId: 'CWE-862',
                  severity: 'HIGH',
                  affectedFiles: ['src/routes/authRoutes.ts'],
                  attackVector: 'POST /api/admin/override',
                  whyStaticScannerMisses: 'Router level',
                },
              ],
            },
          },
        ]);
      },
    });

    const firstRun = await runReconPhase({
      model: seedModel,
      targetId: 'hier-target',
      auditScope: 'full_service',
      mode: 'hierarchical',
      architectureMemory,
      toolsContext: {
        orgId: 'org_1',
        sessionId: 'sess_seed',
        workerId: 'wrk_recon',
        workspaceRoot: repoRoot,
        capabilityGrantRepository: fakeGrantRepo(),
        auditRepository: fakeAuditRepo(),
        clock: fakeClock(),
        sandboxExecutor: fakeSandbox(),
        secretRedactor: createSecretRedactor(),
        findingWorktrees: new Map(),
      },
    });
    expect(firstRun.architectureProfile).not.toBeNull();

    // Advance HEAD with a new commit so diff_scoped runs on a newer commitSha
    writeFileSync(
      path.join(repoRoot, 'src', 'routes', 'webhookRoutes.ts'),
      [
        "import { Router } from 'express';",
        'export const webhookRouter = Router();',
        "webhookRouter.post('/webhooks/preview', (req, res) => {",
        '  fetch(String(req.body.targetUrl)).then(() => res.json({ proxied: true }));',
        '});',
      ].join('\n'),
      'utf-8',
    );
    execSync('git add src/routes/webhookRoutes.ts && git commit -q -m "diff change"', {
      cwd: repoRoot,
    });

    // Follow-up diff_scoped run for org_1 -> <architecture_memory> MUST be injected
    const org1Prompts: string[] = [];
    const org1DiffModel = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        org1Prompts.push(JSON.stringify(callOptions.prompt));
        return toolCallTurn([
          {
            toolCallId: `o1_emit_${org1Prompts.length}`,
            toolName: 'emit_track_findings',
            input: {
              entrypoints: [],
              trustBoundaries: [],
              hypotheses: [
                {
                  id: 'H-DIFF-1',
                  title: 'SSRF in webhook preview',
                  cweId: 'CWE-918',
                  severity: 'HIGH',
                  affectedFiles: ['src/routes/webhookRoutes.ts'],
                  attackVector: 'POST /hooks/webhooks/preview',
                  whyStaticScannerMisses: 'Dynamic URL parameter',
                },
              ],
            },
          },
        ]);
      },
    });

    await runReconPhase({
      model: org1DiffModel,
      targetId: 'hier-target',
      auditScope: 'diff_scoped',
      baseRef: 'HEAD~1',
      mode: 'hierarchical',
      architectureMemory,
      toolsContext: {
        orgId: 'org_1',
        sessionId: 'sess_diff_org1',
        workerId: 'wrk_recon',
        workspaceRoot: repoRoot,
        capabilityGrantRepository: fakeGrantRepo(),
        auditRepository: fakeAuditRepo(),
        clock: fakeClock(),
        sandboxExecutor: fakeSandbox(),
        secretRedactor: createSecretRedactor(),
        findingWorktrees: new Map(),
      },
    });

    expect(org1Prompts.length).toBeGreaterThanOrEqual(1);
    expect(org1Prompts[0]).toContain('<architecture_memory>');
    expect(org1Prompts[0]).toContain('ORG_1_TENANT_MEMORY_SENTINEL');

    // Follow-up diff_scoped run for org_2 on same targetId & shared store -> NEVER sees org_1's memory
    const org2Prompts: string[] = [];
    const org2DiffModel = new MockLanguageModelV3({
      doGenerate: async (callOptions) => {
        org2Prompts.push(JSON.stringify(callOptions.prompt));
        return toolCallTurn([
          {
            toolCallId: `o2_emit_${org2Prompts.length}`,
            toolName: 'emit_track_findings',
            input: {
              entrypoints: [],
              trustBoundaries: [],
              hypotheses: [
                {
                  id: 'H-DIFF-2',
                  title: 'SSRF in webhook preview',
                  cweId: 'CWE-918',
                  severity: 'HIGH',
                  affectedFiles: ['src/routes/webhookRoutes.ts'],
                  attackVector: 'POST /hooks/webhooks/preview',
                  whyStaticScannerMisses: 'Dynamic URL parameter',
                },
              ],
            },
          },
        ]);
      },
    });

    await runReconPhase({
      model: org2DiffModel,
      targetId: 'hier-target',
      auditScope: 'diff_scoped',
      baseRef: 'HEAD~1',
      mode: 'hierarchical',
      architectureMemory,
      toolsContext: {
        orgId: 'org_2',
        sessionId: 'sess_diff_org2',
        workerId: 'wrk_recon',
        workspaceRoot: repoRoot,
        capabilityGrantRepository: fakeGrantRepo(),
        auditRepository: fakeAuditRepo(),
        clock: fakeClock(),
        sandboxExecutor: fakeSandbox(),
        secretRedactor: createSecretRedactor(),
        findingWorktrees: new Map(),
      },
    });

    expect(org2Prompts.length).toBeGreaterThanOrEqual(1);
    for (const p of org2Prompts) {
      expect(p).not.toContain('<architecture_memory>');
      expect(p).not.toContain('ORG_1_TENANT_MEMORY_SENTINEL');
      expect(p).not.toContain('org-1-boundary');
    }
  });
});
