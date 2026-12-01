import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { extractAstCompoundContext } from './astContext';
import { buildSecurityCodeGraph, querySecurityCodeGraph } from '../index';

describe('REQ-004: AST-Stratified Retrieval & Sibling Discovery', () => {
  const tempDirs: string[] = [];

  function makeRepo(files: Record<string, string>): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-ast-ctx-'));
    tempDirs.push(dir);
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(dir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content, 'utf-8');
    }
    return dir;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('REQ_004_extracts_smallest_enclosing_ts_compound_block_between_20_and_100_lines_with_signature_and_returns', () => {
    const lines = [
      "import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';",
      '',
      'export function registerTransferRoutes(app: FastifyInstance, ledger: { debit: (id: string, n: number) => boolean }) {',
      '  app.get("/health", async (_req, reply) => {',
      '    return reply.send({ ok: true });',
      '  });',
      '',
      '  async function handleTransfer(req: FastifyRequest, reply: FastifyReply) {',
      '    const body = req.body as { accountId?: string; amount?: number };',
      '    if (!body || typeof body.accountId !== "string") {',
      '      return reply.status(400).send({ error: "missing accountId" });',
      '    }',
      '    if (typeof body.amount !== "number" || body.amount <= 0) {',
      '      return reply.status(400).send({ error: "invalid amount" });',
      '    }',
      '    const sanitizedAccount = body.accountId.trim();',
      '    const step1 = sanitizedAccount.length > 0;',
      '    const step2 = Number.isFinite(body.amount);',
      '    const step3 = step1 && step2;',
      '    if (!step3) {',
      '      return reply.status(422).send({ error: "validation failed" });',
      '    }',
      '    try {',
      '      const debited = ledger.debit(sanitizedAccount, body.amount);',
      '      if (!debited) {',
      '        return reply.status(409).send({ error: "insufficient funds" });',
      '      }',
      '      const receipt = {',
      '        accountId: sanitizedAccount,',
      '        amount: body.amount,',
      '        currency: "VND",',
      '        settled: true,',
      '      };',
      '      return reply.send({ ok: true, receipt });',
      '    } catch (err) {',
      '      const message = err instanceof Error ? err.message : "unknown";',
      '      return reply.status(500).send({ error: message });',
      '    }',
      '  }',
      '',
      '  app.post("/transfers", handleTransfer);',
      '}',
      '',
    ];
    const sourceText = lines.join('\n');
    const targetLine = lines.findIndex((l) => l.includes('ledger.debit(')) + 1;

    const ctx = extractAstCompoundContext({
      filePath: 'src/routes/transfer.ts',
      sourceText,
      targetLine,
      minLines: 20,
      maxLines: 100,
      maxLevels: 5,
    });

    expect(ctx.language).toBe('ts_js');
    expect(ctx.targetLine).toBe(targetLine);
    expect(ctx.startLine).toBeLessThanOrEqual(8);
    expect(ctx.endLine).toBeGreaterThanOrEqual(38);
    const blockLines = ctx.endLine - ctx.startLine + 1;
    expect(blockLines).toBeGreaterThanOrEqual(20);
    expect(blockLines).toBeLessThanOrEqual(100);
    expect(ctx.blockText).toContain('ledger.debit(sanitizedAccount, body.amount)');
    expect(ctx.blockText).not.toContain('app.get("/health"');
    expect(ctx.functionSignature).toContain('handleTransfer');
    expect(ctx.returnStatements.length).toBeGreaterThanOrEqual(6);
    expect(ctx.returnStatements.some((r) => r.text.includes('reply.status(409)'))).toBe(true);
    expect(ctx.returnStatements.some((r) => r.text.includes('reply.send({ ok: true, receipt })'))).toBe(true);
  });

  it('REQ_004_falls_back_gracefully_to_nearest_enclosing_function_for_small_files', () => {
    const sourceText = [
      'export function computeFee(amount: number): number {',
      '  if (amount <= 0) {',
      '    return 0;',
      '  }',
      '  return Math.round(amount * 0.01);',
      '}',
    ].join('\n');

    const ctx = extractAstCompoundContext({
      filePath: 'src/fee.ts',
      sourceText,
      targetLine: 5,
      minLines: 20,
      maxLines: 100,
      maxLevels: 5,
    });

    expect(ctx.startLine).toBe(1);
    expect(ctx.endLine).toBe(6);
    expect(ctx.functionSignature).toContain('computeFee');
    expect(ctx.returnStatements).toHaveLength(2);
  });

  it('REQ_004_extracts_python_compound_block_signature_and_returns', () => {
    const pyLines = [
      'from fastapi import APIRouter',
      'from fastapi.responses import JSONResponse',
      '',
      'router = APIRouter()',
      '',
      '@router.post("/vault/unpack")',
      'def unpack_vault(archive_name: str, target_dir: str):',
      '    if not archive_name:',
      '        return JSONResponse({"error": "missing"}, status_code=400)',
      '    cleaned = archive_name.strip()',
      '    step_a = len(cleaned) > 0',
      '    step_b = len(target_dir) > 0',
      '    step_c = step_a and step_b',
      '    step_d = not cleaned.startswith("/")',
      '    step_e = ".." not in cleaned',
      '    step_f = step_c and step_d',
      '    step_g = step_e and step_f',
      '    if not step_g:',
      '        return {"ok": False, "reason": "unsafe"}',
      '    result_path = f"{target_dir}/{cleaned}"',
      '    mode = "safe"',
      '    metadata = {"path": result_path, "mode": mode}',
      '    audit_flag = True',
      '    if not audit_flag:',
      '        return {"ok": False}',
      '    return {"ok": True, "metadata": metadata}',
      '',
    ];
    const sourceText = pyLines.join('\n');
    const targetLine = pyLines.findIndex((l) => l.includes('result_path =')) + 1;

    const ctx = extractAstCompoundContext({
      filePath: 'app/routes/vault.py',
      sourceText,
      targetLine,
      minLines: 15,
      maxLines: 100,
      maxLevels: 5,
    });

    expect(ctx.language).toBe('python');
    expect(ctx.functionSignature).toContain('def unpack_vault');
    expect(ctx.blockText).toContain('result_path =');
    expect(ctx.returnStatements.length).toBeGreaterThanOrEqual(4);
    expect(ctx.returnStatements.some((r) => r.text.includes('JSONResponse'))).toBe(true);
  });

  it('REQ_004_query_symbol_skeleton_returns_signatures_and_spans_without_bodies', () => {
    const repo = makeRepo({
      'src/service/ledger.ts': [
        'export function transferFunds(fromId: string, toId: string, amount: number): boolean {',
        '  const secretBodyLine = fromId + toId + String(amount);',
        '  return secretBodyLine.length > 0;',
        '}',
        '',
        'export function reverseTransfer(txId: string): void {',
        '  const internalDetail = txId;',
        '  void internalDetail;',
        '}',
      ].join('\n'),
    });

    const graph = buildSecurityCodeGraph({
      workspaceRoot: repo,
      targetId: 'skeleton-target',
      auditScope: 'full_service',
    });

    const result = querySecurityCodeGraph(graph, {
      query: 'symbol_skeleton',
      filter: 'transfer',
    }) as {
      matches?: Array<{
        id: string;
        label: string;
        kind: string;
        sourceFile: string;
        line: number;
        signatureSummary: string;
      }>;
    };

    expect(Array.isArray(result.matches)).toBe(true);
    expect(result.matches!.length).toBeGreaterThanOrEqual(2);
    const transferMatch = result.matches!.find((m) => m.label.includes('transferFunds'));
    expect(transferMatch).toBeDefined();
    expect(transferMatch!.sourceFile).toBe('src/service/ledger.ts');
    expect(transferMatch!.line).toBe(1);
    expect(transferMatch!.signatureSummary).toContain('transferFunds');
    expect(JSON.stringify(transferMatch)).not.toContain('secretBodyLine');
  });

  it('REQ_004_query_sibling_handlers_returns_colocated_routes_and_guarded_by_chains', () => {
    const repo = makeRepo({
      'src/middleware/auth.ts': `
        export function requireAuth(req: any, _res: any, next: any) { next(); }
      `,
      'src/routes/walletRoutes.ts': `
        import { Router } from 'express';
        import { requireAuth } from '../middleware/auth';
        export const walletRouter = Router();
        walletRouter.post('/withdraw', requireAuth, (req: any, res: any) => {
          res.json({ ok: true });
        });
        walletRouter.post('/refund', (req: any, res: any) => {
          res.json({ ok: true });
        });
      `,
      'src/routes/adminRoutes.ts': `
        import { Router } from 'express';
        export const adminRouter = Router();
        adminRouter.post('/fee-config', (req: any, res: any) => {
          res.json({ ok: true });
        });
      `,
      'src/app.ts': `
        import express from 'express';
        import { walletRouter } from './routes/walletRoutes';
        import { adminRouter } from './routes/adminRoutes';
        const app = express();
        app.use('/api', walletRouter);
        app.use('/admin', adminRouter);
      `,
    });

    const graph = buildSecurityCodeGraph({
      workspaceRoot: repo,
      targetId: 'sibling-target',
      auditScope: 'full_service',
    });

    const result = querySecurityCodeGraph(graph, {
      query: 'sibling_handlers',
      filter: '/withdraw',
    }) as {
      siblings?: Array<{
        entrypoint: string;
        sourceFile: string;
        line: number;
        guards: Array<{ guard: string }>;
      }>;
    };

    expect(Array.isArray(result.siblings)).toBe(true);
    const entrypoints = result.siblings!.map((s) => s.entrypoint);
    expect(entrypoints).toEqual(
      expect.arrayContaining(['POST /api/withdraw', 'POST /api/refund']),
    );
    expect(entrypoints).not.toContain('POST /admin/fee-config');
    const withdraw = result.siblings!.find((s) => s.entrypoint === 'POST /api/withdraw');
    const refund = result.siblings!.find((s) => s.entrypoint === 'POST /api/refund');
    expect(withdraw?.guards.map((g) => g.guard)).toContain('requireAuth');
    expect(refund?.guards).toEqual([]);
  });
});
