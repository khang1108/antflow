import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError, ValidationError } from '../../core/errors';
import { buildSecurityCodeGraph } from '../../engine/code-graph';
import { createSurfaceAttackTree, applyLeafOnlyUpdate } from '../../engine/adversarial/pttAttackTree';
import { hypothesisSubject } from '../../engine/adversarial/exploitSubject';
import { SilentModelRefusalError } from '../../engine/runtime/agentHarness';
import {
  classifyPipelineError,
  extractSemanticAstDiff,
  projectForBlue,
  projectForRed,
  type IncidentBlackboard,
} from './incidentBlackboard';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function makeGraphWorkspace(files: Record<string, string>) {
  const dir = mkdtempSync(path.join(tmpdir(), 'antflow-blackboard-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf-8');
  }
  return dir;
}

const TEST_SUBJECT = hypothesisSubject({
  id: 'hyp-transfer-1',
  origin: 'recon',
  title: 'Missing ownership guard on POST /transfer',
  cweId: 'CWE-639',
  severity: 'HIGH',
  attackVector: 'Transfer funds from another tenant wallet',
  affectedFiles: ['src/routes/transfer.ts'],
  entrypoints: [{ kind: 'http_route', methodOrAction: 'POST /transfer', location: 'src/routes/transfer.ts:10' }],
});

describe('REQ-014 — IncidentBlackboard, extractSemanticAstDiff, I-6 projection & error classification', () => {
  it('REQ_014_extractSemanticAstDiff_summarizes_changed_functions_guards_and_routes_without_remediation_prose', () => {
    const beforeRoot = makeGraphWorkspace({
      'src/routes/transfer.ts': `
        export function transferFunds(req: any, res: any) {
          return res.json({ ok: true });
        }
        export function registerTransfer(app: any) {
          app.post('/transfer', transferFunds);
        }
      `,
      'src/routes/admin.ts': `
        function oldGuard(_req: any, _res: any, next: any) { next(); }
        function resetSystem(_req: any, res: any) { return res.json({ reset: true }); }
        export function registerAdmin(app: any) {
          app.post('/admin/reset', oldGuard, resetSystem);
        }
      `,
      'src/routes/health.ts': `
        export function registerHealth(app: any) {
          app.get('/health', (_req: any, res: any) => res.json({ ok: true }));
        }
      `,
    });

    const afterRoot = makeGraphWorkspace({
      'src/routes/transfer.ts': `
        function requireAuth(_req: any, _res: any, next: any) { next(); }
        function validateOwnership(userId: string) { return Boolean(userId); }
        export function transferFunds(req: any, res: any) {
          validateOwnership(req.userId);
          return res.json({ ok: true });
        }
        export function registerTransfer(app: any) {
          app.post('/transfer', requireAuth, transferFunds);
        }
      `,
      'src/routes/admin.ts': `
        function resetSystem(_req: any, res: any) { return res.json({ reset: true }); }
        export function registerAdmin(app: any) {
          app.post('/admin/reset', resetSystem);
        }
      `,
      'src/routes/health.ts': `
        export function registerHealth(app: any) {
          app.get('/health', (_req: any, res: any) => res.json({ ok: true }));
        }
      `,
    });

    const beforeGraph = buildSecurityCodeGraph({
      workspaceRoot: beforeRoot,
      targetId: 'finledger-pay',
      auditScope: 'full_service',
    });
    const afterGraph = buildSecurityCodeGraph({
      workspaceRoot: afterRoot,
      targetId: 'finledger-pay',
      auditScope: 'full_service',
    });

    const diff = extractSemanticAstDiff({
      beforeGraph,
      afterGraph,
      changedFiles: ['src/routes/transfer.ts', 'src/routes/admin.ts'],
    });

    expect(diff.changedFiles).toEqual(['src/routes/transfer.ts', 'src/routes/admin.ts']);
    expect(diff.changedFunctions.some((fn) => fn.name.includes('validateOwnership') && fn.change === 'added')).toBe(true);
    expect(diff.addedGuards.some((g) => g.entrypoint.includes('/transfer') && g.guard.includes('requireAuth'))).toBe(true);
    expect(diff.removedGuards.some((g) => g.entrypoint.includes('/admin/reset') && g.guard.includes('oldGuard'))).toBe(true);
    expect(diff.touchedRoutes.some((r) => r.entrypoint.includes('/transfer'))).toBe(true);
    expect(diff.touchedRoutes.some((r) => r.entrypoint.includes('/health'))).toBe(false);

    const serialized = JSON.stringify(diff);
    expect(serialized).not.toMatch(/remediationPlan|rationale|strategy|risks/i);

    const emptyDiff = extractSemanticAstDiff({ beforeGraph, afterGraph, changedFiles: [] });
    expect(emptyDiff).toEqual({
      changedFiles: [],
      changedFunctions: [],
      addedGuards: [],
      removedGuards: [],
      touchedRoutes: [],
    });

    const modifiedDiff = extractSemanticAstDiff({
      beforeGraph,
      afterGraph,
      changedFiles: ['src/routes/transfer.ts'],
    });
    expect(modifiedDiff.changedFunctions.some((fn) => fn.name.includes('transferFunds') && fn.change === 'modified')).toBe(true);
  });

  it('REQ_014_projectForBlue_and_projectForRed_enforce_strict_I6_isolation', () => {
    const baseTree = createSurfaceAttackTree({ subject: TEST_SUBJECT });
    const leafId = Object.keys(baseTree.nodes).find((id) => id.startsWith('leaf-'))!;
    const ptt = applyLeafOnlyUpdate(baseTree, {
      op: 'update_leaf',
      nodeId: leafId,
      status: 'failed',
      evidence: 'RED_PTT_INTERNAL_NOTE: rejected missing X-Tenant-Id header',
    });

    const board: IncidentBlackboard = {
      incidentId: 'inc_1',
      findingId: 'fnd_1',
      findingKey: 'auth_bypass-1',
      subject: TEST_SUBJECT,
      changedFiles: ['src/routes/transfer.ts'],
      semanticAstDiff: {
        changedFiles: ['src/routes/transfer.ts'],
        changedFunctions: [{ name: 'validateOwnership', file: 'src/routes/transfer.ts', change: 'added' }],
        addedGuards: [{ entrypoint: 'POST /transfer', guard: 'requireAuth', file: 'src/routes/transfer.ts' }],
        removedGuards: [],
        touchedRoutes: [{ entrypoint: 'POST /transfer', file: 'src/routes/transfer.ts' }],
      },
      redPtt: ptt,
      redProse: ['RED_PROSE_SECRET: try prototype pollution on /transfer'],
      remediationPlan: {
        findingId: 'auth_bypass-1',
        round: 1,
        strategy: 'code_mitigation',
        filesToChange: ['src/routes/transfer.ts'],
        risks: ['BLUE_PLAN_RISK_SECRET: sibling /refund route shares helper'],
      },
      blueCounterexamples: [
        {
          round: 1,
          diffSha256: 'a'.repeat(64),
          changedFiles: ['src/routes/transfer.ts'],
          strategy: 'internal-blue-strategy-secret',
          failureKind: 'bypassed_by_variant',
          summary: 'BLUE_COUNTEREXAMPLE_NOTE: bypassed by red-llm-v2',
        },
      ],
    };

    const blueView = projectForBlue(board);
    expect('redPtt' in blueView).toBe(false);
    expect('redProse' in blueView).toBe(false);
    expect(blueView.remediationPlan?.findingId).toBe('auth_bypass-1');
    expect(blueView.blueCounterexamples).toHaveLength(1);
    expect('strategy' in blueView.blueCounterexamples[0]!).toBe(false);
    const blueJson = JSON.stringify(blueView);
    expect(blueJson).not.toContain('RED_PTT_INTERNAL_NOTE');
    expect(blueJson).not.toContain('RED_PROSE_SECRET');
    expect(blueJson).not.toContain('red-llm-v2');

    const redView = projectForRed(board);
    expect('blueCounterexamples' in redView).toBe(false);
    expect('remediationPlan' in redView).toBe(false);
    expect(redView.redPtt?.subjectId).toBe(ptt.subjectId);
    expect(redView.semanticAstDiff?.addedGuards[0]?.guard).toBe('requireAuth');
    const redJson = JSON.stringify(redView);
    expect(redJson).not.toContain('BLUE_PLAN_RISK_SECRET');
    expect(redJson).not.toContain('BLUE_COUNTEREXAMPLE_NOTE');
    expect(redJson).not.toContain('internal-blue-strategy-secret');
  });

  it('REQ_014_classifyPipelineError_distinguishes_infra_retryable_silent_refusal_and_security_verdict', () => {
    expect(classifyPipelineError(new SilentModelRefusalError())).toBe('silent_refusal');

    expect(classifyPipelineError(Object.assign(new Error('Too Many Requests'), { statusCode: 429 }))).toBe(
      'infra_retryable',
    );
    expect(classifyPipelineError(Object.assign(new Error('Upstream 503'), { status: 503 }))).toBe('infra_retryable');
    expect(classifyPipelineError(new Error('Docker daemon unreachable'))).toBe('infra_retryable');
    expect(classifyPipelineError(Object.assign(new Error('Timed out'), { name: 'TimeoutError' }))).toBe(
      'infra_retryable',
    );
    expect(classifyPipelineError(Object.assign(new Error('socket reset'), { code: 'ECONNRESET' }))).toBe(
      'infra_retryable',
    );

    expect(classifyPipelineError(new ValidationError('Invalid scenario request'))).toBe('security_verdict');
    expect(classifyPipelineError(new ForbiddenError('IAM denied tool call'))).toBe('security_verdict');
    expect(classifyPipelineError(new Error('Exploit did not flip frozen oracle'))).toBe('security_verdict');
  });
});
