import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../core/errors';
import { createSecretRedactor } from '../guardrails/secretRedactor';
import { createSecurityTools } from '../runtime/tools';
import {
  buildFleetKnowledgeGraph,
  buildSecurityCodeGraph,
  loadSandboxEnv,
  queryFleetKnowledgeGraph,
  renderFleetGraphReport,
} from './index';

describe('Multi-Repo Fleet Knowledge Graph (TS + Python)', () => {
  const tempDirs: string[] = [];

  function makeRepo(files: Record<string, string>): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-fleet-'));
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

  it('stitches TS and Python services across parameterized HTTP (:id / {id} / ${id}), Kafka, MQ, and declared gRPC, with handler-scoped consumerGuarded', () => {
    const tsGateway = makeRepo({
      '.env.sandbox': 'TRANSFER_TOPIC=payment.transfer.requested\n',
      'src/gateway.ts': `
        import express from 'express';
        import _ from 'lodash';

        const app = express();
        app.post('/v1/checkout/:walletId', async (req: any, res: any) => {
          const walletId = req.params.walletId;
          const merged = _.defaultsDeep({}, req.body);
          await fetch(\`http://docflow-vault-py:8000/v1/vault/\${walletId}/store\`, { method: 'POST', body: JSON.stringify(merged) });
          await producer.send({ topic: process.env.TRANSFER_TOPIC });
          channel.sendToQueue('settlement.jobs', Buffer.from('ok'));
          res.json({ ok: true });
        });
      `,
    });

    const pyVault = makeRepo({
      '.env.sandbox': 'TRANSFER_TOPIC=payment.transfer.requested\n',
      'src/admin.ts': `
        import express from 'express';
        const app = express();
        // Guarded admin route in the same repo must NEVER make unguarded /v1/vault/{id}/store look guarded!
        app.post('/admin/purge', requireAdmin, async (_req: any, res: any) => {
          db.query("DELETE FROM archive");
          res.json({ ok: true });
        });
      `,
      'app/main.py': `
import os
import yaml
from fastapi import FastAPI

app = FastAPI()

@app.post("/v1/vault/{id}/store")
def store_vault(id: str, payload: dict):
    parsed = yaml.load(payload["raw"])
    cursor.execute("INSERT INTO vault VALUES (?)", (parsed,))
    return {"ok": True}

async def consume_events(consumer, mq_channel):
    await consumer.subscribe(os.environ.get("TRANSFER_TOPIC"))
    mq_channel.basic_consume(queue="settlement.jobs", on_message_callback=lambda ch, m, p, b: None)
`,
    });

    const tsEnv = loadSandboxEnv(tsGateway);
    const pyEnv = loadSandboxEnv(pyVault);

    const tsGraph = buildSecurityCodeGraph({
      workspaceRoot: tsGateway,
      targetId: 'gateway-ts',
      auditScope: 'full_service',
    });

    const pyGraph = buildSecurityCodeGraph({
      workspaceRoot: pyVault,
      targetId: 'vault-py',
      auditScope: 'full_service',
    });

    const fleet = buildFleetKnowledgeGraph([
      {
        targetId: 'gateway-ts',
        graph: tsGraph,
        envMap: tsEnv,
        topology: {
          produces: [{ protocol: 'grpc', name: 'VaultService.VerifySignature', targetServiceId: 'vault-py' }],
          consumes: [],
        },
      },
      {
        targetId: 'vault-py',
        graph: pyGraph,
        envMap: pyEnv,
        topology: {
          produces: [],
          consumes: [{ protocol: 'grpc', name: 'VaultService.VerifySignature' }],
        },
      },
    ]);

    // 1. Parameterized HTTP (${walletId} -> {id}), Kafka, MQ (static_ast) and gRPC (declared)
    expect(fleet.crossServiceLinks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          producerServiceId: 'gateway-ts',
          consumerServiceId: 'vault-py',
          protocol: 'http',
          channelName: '/v1/vault/{id}/store',
          source: 'static_ast',
        }),
        expect.objectContaining({
          producerServiceId: 'gateway-ts',
          consumerServiceId: 'vault-py',
          protocol: 'kafka',
          channelName: 'payment.transfer.requested',
          source: 'static_ast',
        }),
        expect.objectContaining({
          producerServiceId: 'gateway-ts',
          consumerServiceId: 'vault-py',
          protocol: 'mq',
          channelName: 'settlement.jobs',
          source: 'static_ast',
        }),
        expect.objectContaining({
          producerServiceId: 'gateway-ts',
          consumerServiceId: 'vault-py',
          protocol: 'grpc',
          channelName: 'VaultService.VerifySignature',
          source: 'declared',
        }),
      ]),
    );

    // 2. CVE impact lookup across both TS (lodash.defaultsDeep) and Python (yaml.load)
    expect(
      queryFleetKnowledgeGraph(fleet, {
        query: 'cve_impact',
        package: 'lodash',
        symbols: ['defaultsDeep'],
      }),
    ).toMatchObject({
      package: 'lodash',
      affectedServices: ['gateway-ts'],
    });

    expect(
      queryFleetKnowledgeGraph(fleet, {
        query: 'cve_impact',
        package: 'yaml',
        symbols: ['load'],
      }),
    ).toMatchObject({
      package: 'yaml',
      affectedServices: ['vault-py'],
    });

    // 3. Handler-scoped attack paths: unguarded /v1/vault/{id}/store stays consumerGuarded: false
    // despite guarded /admin/purge existing in the same consumer repo, and does NOT include /admin/purge's sink!
    const httpPaths = fleet.crossServiceAttackPaths.filter((p) => p.protocol === 'http');
    expect(httpPaths.length).toBeGreaterThan(0);
    for (const p of httpPaths) {
      expect(p.consumerGuarded).toBe(false);
      expect(p.producerEntry).toBe('POST /v1/checkout/:walletId');
    }

    const report = renderFleetGraphReport(fleet);
    expect(report).toContain('# Fleet Knowledge Graph Report');
    expect(report).toContain('gateway-ts --[kafka:payment.transfer.requested (static_ast)]--> vault-py');
  });

  it('blocks path traversal and symlink escapes in loadSandboxEnv and redacts secret tokens', () => {
    const outsideDir = makeRepo({
      'host.env': 'SECRET_TOPIC=leaked.from.host\n',
    });
    const repoDir = makeRepo({
      '.env.sandbox': 'SAFE_TOPIC=orders.safe\nLEAKED_PAT=ghp_1234567890abcdef1234567890abcdef1234\n',
    });
    symlinkSync(path.join(outsideDir, 'host.env'), path.join(repoDir, '.env.symlink'));

    // Traversal outside workspaceRoot -> empty
    expect(loadSandboxEnv(repoDir, '../host.env')).toEqual({});
    expect(loadSandboxEnv(repoDir, path.join(outsideDir, 'host.env'))).toEqual({});
    // Symlink inside workspaceRoot -> empty
    expect(loadSandboxEnv(repoDir, '.env.symlink')).toEqual({});

    // Regular contained .env.sandbox loads and scrubs GitHub PAT via SecretRedactor
    const loaded = loadSandboxEnv(repoDir, '.env.sandbox');
    expect(loaded.SAFE_TOPIC).toBe('orders.safe');
    expect(loaded.LEAKED_PAT).not.toContain('ghp_1234567890abcdef');
  });

  it('supports configurable sourceRoots in buildSecurityCodeGraph while defaulting to whole-repo scan', () => {
    const monorepo = makeRepo({
      'packages/pay/app.ts': `
        import express from 'express';
        const app = express();
        app.post('/pay', async (_req: any, res: any) => res.json({ ok: true }));
      `,
      'packages/legacy/old.ts': `
        import express from 'express';
        const app = express();
        app.post('/legacy', async (_req: any, res: any) => res.json({ ok: true }));
      `,
    });

    const wholeRepo = buildSecurityCodeGraph({
      workspaceRoot: monorepo,
      targetId: 'mono',
      auditScope: 'full_service',
    });
    expect(wholeRepo.artifact.stats.entrypoints).toBe(2);

    const scoped = buildSecurityCodeGraph({
      workspaceRoot: monorepo,
      targetId: 'mono-pay',
      auditScope: 'full_service',
      sourceRoots: ['packages/pay'],
    });
    expect(scoped.artifact.stats.entrypoints).toBe(1);
    expect(scoped.nodes.some((n) => n.label === 'POST /pay')).toBe(true);
    expect(scoped.nodes.some((n) => n.label === 'POST /legacy')).toBe(false);
  });

  it('exposes IAM-gated fleet_* queries on query_code_graph tool and honors explicit deny precedence', async () => {
    const repoDir = makeRepo({
      'app.py': `
import yaml
def parse_doc(raw: str):
    return yaml.load(raw)
`,
    });
    const codeGraph = buildSecurityCodeGraph({
      workspaceRoot: repoDir,
      targetId: 'vault-py',
      auditScope: 'full_service',
    });
    const fleet = buildFleetKnowledgeGraph([{ targetId: 'vault-py', graph: codeGraph }]);

    let allowEffect: 'allow' | 'deny' = 'allow';
    const audits: unknown[] = [];
    const tools = createSecurityTools({
      orgId: 'org-1',
      workerId: 'wrk-recon',
      sessionId: 'sess-1',
      workspaceRoot: repoDir,
      codeGraph,
      fleetGraphProvider: () => fleet,
      capabilityGrantRepository: {
        listEffectiveByWorker: async () => [
          {
            id: 'g1',
            orgId: 'org-1',
            workerId: 'wrk-recon',
            actionScope: 'workspace:files:read',
            resourceScope: `workspace:${repoDir}`,
            effect: allowEffect,
            createdBy: 'u1',
            createdAt: '2026-11-25T00:00:00.000Z',
            expiresAt: null,
            revokedAt: null,
          },
        ],
      } as never,
      auditRepository: {
        append: async (_ctx: unknown, entry: unknown) => {
          audits.push(entry);
        },
      } as never,
      clock: { now: () => new Date('2026-11-25T00:00:00.000Z') },
      sandboxExecutor: {
        run: async () => ({ exitCode: 0, stdout: '', stderr: '', timedOut: false, durationMs: 1, isolated: true }),
        checkHealth: async () => ({ status: 'ok' }),
      },
      secretRedactor: createSecretRedactor(),
      findingWorktrees: new Map(),
    });

    const cveRes = await tools.query_code_graph.execute!(
      { query: 'fleet_cve_impact', filter: { package: 'yaml', symbols: ['load'] } },
      { toolCallId: 'tc1', messages: [], context: {} },
    );
    expect(cveRes).toMatchObject({
      package: 'yaml',
      affectedServices: ['vault-py'],
    });

    // Explicit deny via listEffectiveByWorker blocks fleet_overview and records denied audit
    allowEffect = 'deny';
    await expect(
      tools.query_code_graph.execute!(
        { query: 'fleet_overview' },
        { toolCallId: 'tc2', messages: [], context: {} },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(audits.length).toBe(2);
  });
});
