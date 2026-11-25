import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { UnauthorizedError } from '../../core/errors';
import { FleetGraphService } from '../../modules/security-engine/code-graph/fleetGraph.service';
import { fleetGraphRoutes } from './fleetGraph.routes';

describe('Fleet Graph API Routes (/api/v1/security/fleet-graph)', () => {
  const tempDirs: string[] = [];

  function makeRepo(files: Record<string, string>): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-fleet-api-'));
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

  it('rejects unauthenticated requests with 401 and returns stitched fleet graph & CVE impact for authenticated org', async () => {
    const tsDir = makeRepo({
      '.env.sandbox': 'ORDER_TOPIC=orders.created\n',
      'src/app.ts': `
        import express from 'express';
        import _ from 'lodash';
        const app = express();
        app.post('/orders', async (req: any, res: any) => {
          _.defaultsDeep({}, req.body);
          await producer.send({ topic: process.env.ORDER_TOPIC });
          res.json({ ok: true });
        });
      `,
    });

    const pyDir = makeRepo({
      '.env.sandbox': 'ORDER_TOPIC=orders.created\n',
      'worker.py': `
import os
import yaml

async def handle_order(consumer):
    await consumer.subscribe(os.environ.get("ORDER_TOPIC"))
    yaml.load("a: 1")
`,
    });

    const service = new FleetGraphService({
      fixturesRoot: tmpdir(),
      listOrgTargets: () => [
        { targetId: 'orders-ts', workspaceRoot: tsDir },
        { targetId: 'worker-py', workspaceRoot: pyDir },
      ],
    });

    const app = Fastify();
    await app.register(fleetGraphRoutes, {
      prefix: '/api/v1/security',
      fixturesRoot: tmpdir(),
      fleetGraphService: service,
      authenticate: async (request) => {
        if (request.headers.authorization !== 'Bearer valid-token') {
          throw new UnauthorizedError('Missing or invalid token');
        }
        request.authContext = {
          actorId: 'u1',
          correlationId: 'corr-1',
          orgId: 'org-1',
          email: 'sec@antflow.local',
          roles: ['org_admin'],
          sessionId: 's1',
        };
      },
    });

    // 1. Unauthenticated -> 401
    const unauth = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet-graph',
    });
    expect(unauth.statusCode).toBe(401);

    // 2. GET /fleet-graph -> stitched links & report
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet-graph',
      headers: { authorization: 'Bearer valid-token' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.orgId).toBe('org-1');
    expect(body.cached).toBe(false);
    expect(body.fleet.crossServiceLinks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          producerServiceId: 'orders-ts',
          consumerServiceId: 'worker-py',
          protocol: 'kafka',
          channelName: 'orders.created',
        }),
      ]),
    );
    expect(body.report).toContain('# Fleet Knowledge Graph Report');

    // 3. Second GET hits cache
    const cachedRes = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet-graph',
      headers: { authorization: 'Bearer valid-token' },
    });
    expect(cachedRes.json().cached).toBe(true);

    // 4. POST /fleet-graph/query -> cve_impact
    const queryRes = await app.inject({
      method: 'POST',
      url: '/api/v1/security/fleet-graph/query',
      headers: { authorization: 'Bearer valid-token' },
      payload: { query: 'cve_impact', package: 'yaml', symbols: ['load'] },
    });
    expect(queryRes.statusCode).toBe(200);
    expect(queryRes.json()).toMatchObject({
      package: 'yaml',
      affectedServices: ['worker-py'],
    });

    // 5. POST /fleet-graph/dispatch-plan -> affectedServices + sharedChannels
    const dispatchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/security/fleet-graph/dispatch-plan',
      headers: { authorization: 'Bearer valid-token' },
      payload: { package: 'yaml', symbols: ['load'] },
    });
    expect(dispatchRes.statusCode).toBe(200);
    expect(dispatchRes.json().affectedServices).toEqual(
      expect.arrayContaining(['worker-py', 'orders-ts']),
    );
    expect(dispatchRes.json().sharedChannels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          producerServiceId: 'orders-ts',
          consumerServiceId: 'worker-py',
          protocol: 'kafka',
        }),
      ]),
    );
  });
});
