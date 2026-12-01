import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../../core/errors';
import { createSecretRedactor } from '../../guardrails/secretRedactor';
import {
  buildSecurityCodeGraph,
  extractContainedCodeSnippet,
  MAX_PROJECTED_NODES,
  MAX_SNIPPET_LINES,
  projectSecurityCodeGraph,
} from '../index';
import type { SecurityCodeGraph } from '../types';

describe('Graph Projection & Contained Code Snippet', () => {
  const tempDirs: string[] = [];

  function makeRepo(files: Record<string, string>): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-proj-'));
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

  it('projects 4 Security Lenses cleanly (decoy guard toggle, conservative CVE fallback, shared_state race, diff blast radius)', () => {
    const repo = makeRepo({
      'src/app.ts': `
        import express from 'express';
        import _ from 'lodash';

        const app = express();
        const requireAuth = (_req: any, _res: any, next: any) => next();

        app.post('/admin/safe', requireAuth, async (req: any, res: any) => {
          res.json({ ok: true });
        });

        app.post('/wallets/:id/withdraw', async (req: any, res: any) => {
          const merged = _.defaultsDeep({}, req.body);
          await ledgerStore.update(merged);
          await fetch('http://finledger-pay:3000/wallets/' + req.params.id + '/withdraw', { method: 'POST' });
          res.json({ ok: true });
        });

        export function dynamicCall(fnName: string, data: unknown) {
          return (_ as Record<string, (a: unknown) => unknown>)[fnName]?.(data);
        }
      `,
    });

    const graph = buildSecurityCodeGraph({
      workspaceRoot: repo,
      targetId: 'minibank-mobile',
      auditScope: 'full_service',
    });

    // 1. Attack Surface: includeGuarded=false hides guarded /admin/safe decoy
    const surfaceAll = projectSecurityCodeGraph({
      orgId: 'org-1',
      targetId: 'minibank-mobile',
      language: 'node_ts',
      graph,
      lens: 'attack_surface',
      cached: false,
      includeGuarded: true,
      shieldByRoutePath: new Map([['/wallets/:id/withdraw', 'active']]),
    });
    expect(surfaceAll.nodes.some((n) => n.label.includes('/admin/safe'))).toBe(true);
    const withdrawEntry = surfaceAll.nodes.find((n) => n.label.includes('/wallets/:id/withdraw'));
    expect(withdrawEntry?.shieldStatus).toBe('active');

    const surfaceUnguarded = projectSecurityCodeGraph({
      orgId: 'org-1',
      targetId: 'minibank-mobile',
      language: 'node_ts',
      graph,
      lens: 'attack_surface',
      cached: false,
      includeGuarded: false,
    });
    expect(surfaceUnguarded.nodes.some((n) => n.label.includes('/admin/safe'))).toBe(false);
    expect(surfaceUnguarded.nodes.some((n) => n.label.includes('/wallets/:id/withdraw'))).toBe(true);

    // 2. CVE Reachability: lodash + defaultsDeep
    const cve = projectSecurityCodeGraph({
      orgId: 'org-1',
      targetId: 'minibank-mobile',
      language: 'node_ts',
      graph,
      lens: 'cve_reachability',
      cached: true,
      cveFilter: { package: 'lodash', symbols: ['defaultsDeep'] },
    });
    expect(cve.reachabilitySummary).toEqual({
      package: 'lodash',
      pathCount: expect.any(Number),
      conservativeFallbackUsed: expect.any(Boolean),
    });
    expect(cve.nodes.some((n) => n.metadata?.sinkCategory === 'SINK_VULN_DEP_CALL')).toBe(true);

    // 3. Shared State lens
    const shared = projectSecurityCodeGraph({
      orgId: 'org-1',
      targetId: 'minibank-mobile',
      language: 'node_ts',
      graph,
      lens: 'shared_state',
      cached: false,
    });
    expect(shared.nodes.every((n) => n.rank <= 4)).toBe(true);

    // 4. Hubs & Blast Radius with explicit diff override
    const blast = projectSecurityCodeGraph({
      orgId: 'org-1',
      targetId: 'minibank-mobile',
      language: 'node_ts',
      graph,
      lens: 'hubs_blast_radius',
      cached: false,
      diffFilesOverride: ['src/app.ts'],
    });
    expect(blast.nodes.some((n) => n.inDiffBlastRadius === true)).toBe(true);
  });

  it('caps large graphs at <= 150 nodes with zero dangling edges and marks truncated=true', () => {
    const bigGraph: SecurityCodeGraph = {
      artifact: {
        targetId: 'mono',
        auditScope: 'full_service',
        stats: {
          files: 50,
          symbols: 220,
          entrypoints: 2,
          sinks: 2,
          attackPaths: 1,
          sharedStateContentions: 0,
        },
        godNodes: [],
        attackPaths: [],
        sharedStateContention: [],
        surprisingConnections: [],
        diffBlastRadiusFiles: [],
      },
      nodes: [
        {
          id: 'entry:1',
          label: 'POST /pay',
          kind: 'entry_http',
          sourceFile: 'src/pay.ts',
          line: 10,
          metadata: { httpMethod: 'POST', routePath: '/pay' },
        },
        {
          id: 'sink:1',
          label: 'SINK_LEDGER_WRITE:transfer',
          kind: 'sink',
          sourceFile: 'src/ledger.ts',
          line: 25,
          metadata: { sinkCategory: 'SINK_LEDGER_WRITE' },
        },
        ...Array.from({ length: 220 }, (_, i) => ({
          id: `fn:${i}`,
          label: `helper${i}`,
          kind: 'function' as const,
          sourceFile: `src/helpers/h${i % 10}.ts`,
          line: i + 1,
        })),
      ],
      edges: [
        { source: 'entry:1', target: 'fn:0', relation: 'calls', confidence: 'EXTRACTED' },
        { source: 'fn:0', target: 'sink:1', relation: 'reaches_sink', confidence: 'EXTRACTED' },
        ...Array.from({ length: 219 }, (_, i) => ({
          source: 'entry:1',
          target: `fn:${i + 1}`,
          relation: 'calls' as const,
          confidence: 'EXTRACTED' as const,
        })),
        ...Array.from({ length: 219 }, (_, i) => ({
          source: `fn:${i + 1}`,
          target: 'sink:1',
          relation: 'reaches_sink' as const,
          confidence: 'EXTRACTED' as const,
        })),
      ],
      externalCalls: [],
    };

    const projected = projectSecurityCodeGraph({
      orgId: 'org-1',
      targetId: 'mono',
      language: 'node_ts',
      graph: bigGraph,
      lens: 'attack_surface',
      cached: false,
    });

    expect(projected.truncated).toBe(true);
    expect(projected.nodes.length).toBeLessThanOrEqual(MAX_PROJECTED_NODES);
    const nodeIds = new Set(projected.nodes.map((n) => n.id));
    expect(nodeIds.has('entry:1')).toBe(true);
    expect(nodeIds.has('sink:1')).toBe(true);
    // Zero dangling edges invariant
    for (const edge of projected.edges) {
      expect(nodeIds.has(edge.source)).toBe(true);
      expect(nodeIds.has(edge.target)).toBe(true);
    }
  });

  it('extractContainedCodeSnippet caps <= 25 lines, redacts secrets, and blocks .env / symlinks / traversal', () => {
    const outsideDir = makeRepo({ 'secret.txt': 'TOP_SECRET=1234\n' });
    const lines = Array.from({ length: 40 }, (_, i) =>
      i === 19 ? 'const tok = "ghp_1234567890abcdef1234567890abcdef1234";' : `const line${i + 1} = ${i + 1};`,
    ).join('\n');
    const repo = makeRepo({
      '.env.sandbox': 'API_KEY=demo\n',
      'src/handler.ts': lines,
    });
    symlinkSync(path.join(outsideDir, 'secret.txt'), path.join(repo, 'src/link.ts'));

    const redactor = createSecretRedactor();
    const snippet = extractContainedCodeSnippet(
      repo,
      'demo',
      { relativePath: 'src/handler.ts', line: 20, contextLines: 12 },
      redactor,
    );
    expect(snippet.lines.length).toBeLessThanOrEqual(MAX_SNIPPET_LINES);
    const focus = snippet.lines.find((l) => l.lineNumber === 20);
    expect(focus).toBeDefined();
    expect(focus!.text).not.toContain('ghp_1234567890abcdef');

    expect(() =>
      extractContainedCodeSnippet(repo, 'demo', { relativePath: '.env.sandbox', line: 1 }, redactor),
    ).toThrow(ForbiddenError);
    expect(() =>
      extractContainedCodeSnippet(repo, 'demo', { relativePath: '../secret.txt', line: 1 }, redactor),
    ).toThrow(ForbiddenError);
    expect(() =>
      extractContainedCodeSnippet(repo, 'demo', { relativePath: 'src/link.ts', line: 1 }, redactor),
    ).toThrow(ForbiddenError);
  });

  it('retains inbound consumes_from Kafka/MQ channels and handlers in the attack_surface lens', () => {
    const repo = makeRepo({
      'src/consumer.ts': `
        export function registerConsumer(consumer: any, ledgerStore: any) {
          consumer.subscribe({ topic: 'paymesh.settlement.events' }, async (msg: any) => {
            await ledgerStore.credit(msg.walletId, msg.amount);
          });
        }
      `,
    });
    const graph = buildSecurityCodeGraph({
      workspaceRoot: repo,
      targetId: 'ledger-consumer',
      auditScope: 'full_service',
    });
    const projected = projectSecurityCodeGraph({
      orgId: 'org-1',
      targetId: 'ledger-consumer',
      language: 'node_ts',
      graph,
      lens: 'attack_surface',
      cached: false,
    });

    expect(
      projected.nodes.some(
        (n) => n.kind === 'channel' && n.metadata?.channelName === 'paymesh.settlement.events',
      ),
    ).toBe(true);
    expect(projected.edges.some((e) => e.relation === 'consumes_from')).toBe(true);
  });
});
