import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildSecurityCodeGraph,
  querySecurityCodeGraph,
  renderCodeGraphReport,
} from './index';
import { computeGodNodes } from './analyze/analyze';
import { extractTypeScriptFile } from './extract/extractTs';
import { extractPythonFiles } from './extract/extractPy';
import type { RawCodeGraphEdge, RawCodeGraphNode } from './types';

describe('Native Security Graphify Engine (code-graph)', () => {
  const tempDirs: string[] = [];

  function makeRepo(files: Record<string, string>): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-graph-'));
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

  it('propagates GUARDED_BY router middleware, detects shared-state contention, ranks unguarded paths first, excludes file god nodes, and computes diff blast radius', () => {
    const repo = makeRepo({
      'src/middleware/auth.ts': `
        export function requireAuth(req: any, _res: any, next: any) { next(); }
        export function requireRole(role: string) { return (_req: any, _res: any, next: any) => next(); }
      `,
      'src/ledger/walletStore.ts': `
        export const walletStore = {
          balances: new Map<string, number>(),
          debit(id: string, amount: number) {
            const cur = this.balances.get(id) ?? 0;
            this.balances.set(id, cur - amount);
          },
          credit(id: string, amount: number) {
            const cur = this.balances.get(id) ?? 0;
            this.balances.set(id, cur + amount);
          }
        };
      `,
      'src/routes/adminRoutes.ts': `
        import { Router } from 'express';
        import { walletStore } from '../ledger/walletStore';
        export const adminRouter = Router();
        adminRouter.post('/fee-config', (req: any, res: any) => {
          walletStore.credit('treasury', Number(req.body.fee));
          res.json({ ok: true });
        });
      `,
      'src/routes/walletRoutes.ts': `
        import { Router } from 'express';
        import { walletStore } from '../ledger/walletStore';
        import { requireAuth } from '../middleware/auth';
        export const walletRouter = Router();
        walletRouter.post('/wallets/:id/withdraw', requireAuth, (req: any, res: any) => {
          walletStore.debit(req.params.id, req.body.amount);
          res.json({ ok: true });
        });
        walletRouter.post('/settlements/:txId/refund', requireAuth, (req: any, res: any) => {
          walletStore.credit(req.body.walletId, req.body.amount);
          res.json({ ok: true });
        });
      `,
      'src/routes/redirectRoutes.ts': `
        import { Router } from 'express';
        export const redirectRouter = Router();
        redirectRouter.get('/oauth/callback-finish', (req: any, res: any) => {
          res.redirect(req.query.redirectUri);
        });
      `,
      'src/app.ts': `
        import express from 'express';
        import { requireAuth, requireRole } from './middleware/auth';
        import { adminRouter } from './routes/adminRoutes';
        import { walletRouter } from './routes/walletRoutes';
        import { redirectRouter } from './routes/redirectRoutes';

        export function createApp() {
          const app = express();
          app.use('/admin', requireAuth, requireRole('SUPER_ADMIN'), adminRouter);
          app.use('/api', walletRouter);
          app.use('/gateway', redirectRouter);
          return app;
        }
      `,
    });

    const graph = buildSecurityCodeGraph({
      workspaceRoot: repo,
      targetId: 'finledger-pay',
      auditScope: 'diff_scoped',
      diffChangedFiles: ['src/ledger/walletStore.ts'],
    });

    // 1. Router-level middleware propagation (D2-FL false-positive killer!)
    const mwChain = querySecurityCodeGraph(graph, {
      query: 'middleware_chain',
      filter: '/admin/fee-config',
    }) as { routes: Array<{ entrypoint: string; guards: Array<{ guard: string }> }> };
    expect(mwChain.routes).toHaveLength(1);
    expect(mwChain.routes[0]?.guards.map((g) => g.guard)).toEqual(
      expect.arrayContaining(['requireAuth', 'requireRole(SUPER_ADMIN)']),
    );

    // 2. Shared-state contention between withdraw and refund
    const shared = querySecurityCodeGraph(graph, {
      query: 'shared_state',
      filter: 'walletStore',
    }) as { sharedStateContention: Array<{ storeName: string; writers: Array<{ entrypoint: string; hasAtomicLockHint: boolean }> }> };
    expect(shared.sharedStateContention.length).toBeGreaterThanOrEqual(1);
    const walletContention = shared.sharedStateContention[0]!;
    const writerNames = walletContention.writers.map((w) => w.entrypoint);
    expect(writerNames).toEqual(
      expect.arrayContaining([
        'POST /api/wallets/:id/withdraw',
        'POST /api/settlements/:txId/refund',
      ]),
    );
    expect(walletContention.writers.every((w) => w.hasAtomicLockHint === false)).toBe(true);

    // 3. Unguarded attack paths (callback-finish) ranked before guarded paths
    const paths = graph.artifact.attackPaths;
    expect(paths.length).toBeGreaterThanOrEqual(3);
    expect(paths[0]?.guards).toEqual([]);
    expect(paths[0]?.entrypoint).toBe('GET /gateway/oauth/callback-finish');
    expect(paths[0]?.sinkCategory).toBe('SINK_REDIRECT');

    // 4. God nodes exclude file hubs
    expect(graph.artifact.godNodes.every((g) => g.kind !== 'file')).toBe(true);

    // 5. Diff blast radius traces callers/importers of walletStore.ts
    expect(graph.artifact.diffBlastRadiusFiles).toEqual(
      expect.arrayContaining([
        'src/ledger/walletStore.ts',
        'src/routes/adminRoutes.ts',
        'src/routes/walletRoutes.ts',
      ]),
    );

    const report = renderCodeGraphReport(graph);
    expect(report).toContain('Security Graphify Report');
    expect(report).toContain('walletStore');
  });

  it('extracts Python FastAPI routes, Depends guards, include_router guards, and HTTP/Archive sinks safely', () => {
    const repo = makeRepo({
      'app/auth.py': `
def require_auth():
    return "user"
`,
      'app/routes.py': `
from fastapi import APIRouter, Depends
import httpx
import zipfile
from .auth import require_auth

doc_router = APIRouter()

@doc_router.post("/import-archive")
def import_archive(file_path: str, user=Depends(require_auth)):
    with zipfile.ZipFile(file_path) as zf:
        zf.extractall("/tmp/out")

@doc_router.post("/webhook-preview")
def preview(url: str):
    return httpx.get(url, follow_redirects=True)
`,
      'app/main.py': `
from fastapi import FastAPI, Depends
from app.routes import doc_router
from app.auth import require_auth

app = FastAPI()
app.include_router(doc_router, prefix="/documents", dependencies=[Depends(require_auth)])
`,
    });

    const graph = buildSecurityCodeGraph({
      workspaceRoot: repo,
      targetId: 'docflow-vault-py',
      auditScope: 'full_service',
    });

    expect(graph.artifact.stats.files).toBe(3);
    expect(graph.artifact.stats.entrypoints).toBe(2);
    expect(graph.artifact.stats.sinks).toBeGreaterThanOrEqual(2);

    const previewPath = graph.artifact.attackPaths.find((p) =>
      p.entrypoint.includes('/documents/webhook-preview'),
    );
    expect(previewPath).toBeDefined();
    expect(previewPath?.guards).toContain('require_auth');
    expect(previewPath?.sinkCategory).toBe('SINK_HTTP_OUTBOUND');

    const archivePath = graph.artifact.attackPaths.find((p) =>
      p.entrypoint.includes('/documents/import-archive'),
    );
    expect(archivePath).toBeDefined();
    expect(archivePath?.sinkCategory).toBe('SINK_FS_ARCHIVE');
  });

  it('resolves the real store name through `this.<store>.<method>()` calls in TypeScript', () => {
    const repo = makeRepo({
      'src/ledger/walletService.ts': `
        export class WalletService {
          walletStore = {
            debit(id: string, amount: number) {},
            credit(id: string, amount: number) {},
          };
          withdraw(id: string, amount: number) {
            this.walletStore.debit(id, amount);
          }
        }
      `,
    });

    const extraction = extractTypeScriptFile(
      path.join(repo, 'src/ledger/walletService.ts'),
      'src/ledger/walletService.ts',
    );
    const storeNodes = extraction.nodes.filter((n) => n.kind === 'state_store');

    expect(storeNodes.map((n) => n.label)).toEqual(['walletStore']);
    expect(extraction.writesState).toEqual([
      expect.objectContaining({ storeName: 'walletStore' }),
    ]);
  });

  it('resolves the real store name through `self.<store>.<method>()` calls in Python', () => {
    const repo = makeRepo({
      'app/wallet_service.py': `
class WalletService:
    def withdraw(self, user_id, amount):
        self.wallet_store.debit(user_id, amount)
`,
    });

    const [extraction] = extractPythonFiles(repo, [
      {
        relativePath: 'app/wallet_service.py',
        absolutePath: path.join(repo, 'app/wallet_service.py'),
        language: 'python',
        isTest: false,
      },
    ]);
    const storeNodes = extraction!.nodes.filter((n) => n.kind === 'state_store');

    expect(storeNodes.map((n) => n.label)).toEqual(['wallet_store']);
    expect(extraction!.writesState).toEqual([
      expect.objectContaining({ storeName: 'wallet_store' }),
    ]);
  });

  it('includes high-degree class methods in godNodes, not just plain functions', () => {
    const nodes: RawCodeGraphNode[] = [
      { id: 'fn:a.ts:Hub.hub', label: '.hub()', kind: 'function', sourceFile: 'a.ts', line: 1 },
      { id: 'fn:a.ts:lowDegree', label: 'lowDegree()', kind: 'function', sourceFile: 'a.ts', line: 2 },
      ...Array.from({ length: 11 }, (_, i) => ({
        id: `fn:a.ts:caller${i}`,
        label: `caller${i}()`,
        kind: 'function' as const,
        sourceFile: 'a.ts',
        line: 10 + i,
      })),
    ];
    const edges: RawCodeGraphEdge[] = [
      ...Array.from({ length: 11 }, (_, i) => ({
        source: `fn:a.ts:caller${i}`,
        target: 'fn:a.ts:Hub.hub',
        relation: 'calls' as const,
        confidence: 'EXTRACTED' as const,
      })),
      {
        source: 'fn:a.ts:lowDegree',
        target: 'fn:a.ts:Hub.hub',
        relation: 'calls' as const,
        confidence: 'EXTRACTED' as const,
      },
    ];

    const godNodes = computeGodNodes(nodes, edges, 10);

    expect(godNodes.map((n) => n.id)).toContain('fn:a.ts:Hub.hub');
    expect(godNodes.find((n) => n.id === 'fn:a.ts:Hub.hub')?.edges).toBe(12);
  });
});
