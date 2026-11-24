import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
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

  it('stitches TS and Python services across HTTP, Kafka (.env.sandbox), MQ, and declared gRPC, and indexes CVE calls in both languages', () => {
    const tsGateway = makeRepo({
      '.env.sandbox': 'TRANSFER_TOPIC=payment.transfer.requested\n',
      'src/gateway.ts': `
        import express from 'express';
        import _ from 'lodash';

        const app = express();
        app.post('/v1/checkout', async (req: any, res: any) => {
          const merged = _.defaultsDeep({}, req.body);
          await fetch('http://docflow-vault-py:8000/v1/vault/store', { method: 'POST', body: JSON.stringify(merged) });
          await producer.send({ topic: process.env.TRANSFER_TOPIC });
          channel.sendToQueue('settlement.jobs', Buffer.from('ok'));
          res.json({ ok: true });
        });
      `,
    });

    const pyVault = makeRepo({
      '.env.sandbox': 'TRANSFER_TOPIC=payment.transfer.requested\n',
      'app/main.py': `
import os
import yaml
from fastapi import FastAPI

app = FastAPI()

@app.post("/v1/vault/store")
def store_vault(payload: dict):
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

    // 1. Cross-service links across HTTP, Kafka, MQ (static_ast) and gRPC (declared)
    expect(fleet.crossServiceLinks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          producerServiceId: 'gateway-ts',
          consumerServiceId: 'vault-py',
          protocol: 'http',
          channelName: '/v1/vault/store',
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
    const lodashImpact = queryFleetKnowledgeGraph(fleet, {
      query: 'cve_impact',
      package: 'lodash',
      symbols: ['defaultsDeep'],
    });
    expect(lodashImpact).toMatchObject({
      package: 'lodash',
      affectedServices: ['gateway-ts'],
    });

    const yamlImpact = queryFleetKnowledgeGraph(fleet, {
      query: 'cve_impact',
      package: 'yaml',
      symbols: ['load'],
    });
    expect(yamlImpact).toMatchObject({
      package: 'yaml',
      affectedServices: ['vault-py'],
    });

    // 3. Cross-service attack paths flag unguarded Python consumer
    expect(fleet.crossServiceAttackPaths.length).toBeGreaterThan(0);
    expect(fleet.crossServiceAttackPaths[0]).toMatchObject({
      producerServiceId: 'gateway-ts',
      consumerServiceId: 'vault-py',
      consumerGuarded: false,
    });

    // 4. Report renders cleanly
    const report = renderFleetGraphReport(fleet);
    expect(report).toContain('# Fleet Knowledge Graph Report');
    expect(report).toContain('gateway-ts --[kafka:payment.transfer.requested (static_ast)]--> vault-py');
  });
});
