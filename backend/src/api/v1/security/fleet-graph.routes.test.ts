import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { UnauthorizedError } from '../../../core/errors';
import { createOrganizationRepository } from '../../../auth/organization.repository';
import { createDatabaseClient } from '../../../db/client';
import { FleetGraphService } from '../../../engine/code-graph/fleetGraph.service';
import { targetManifestSchema } from '../../../engine/contracts/types';
import { createSecurityTargetsRepository } from '../../../targets/targets.repository';
import { registerFleetGraphRoutes } from './fleet-graph.routes';
import type { SecurityRoutesOptions } from './shared';

describe('Fleet Graph Security Routes (/api/v1/security/fleet-graph)', () => {
  const tempDirs: string[] = [];

  function makeFixturesRoot(targets: Record<string, Record<string, string>>): string {
    const root = mkdtempSync(path.join(tmpdir(), 'antflow-fleet-sec-'));
    tempDirs.push(root);
    for (const [targetId, files] of Object.entries(targets)) {
      for (const [rel, content] of Object.entries(files)) {
        const full = path.join(root, targetId, rel);
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(full, content, 'utf-8');
      }
    }
    return root;
  }

  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces 401 auth and strict SQLite orgId isolation via targetsRepo.listByOrg', async () => {
    const fixturesRoot = makeFixturesRoot({
      'orders-ts': {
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
      },
      'worker-py': {
        '.env.sandbox': 'ORDER_TOPIC=orders.created\n',
        'worker.py': `
import os
import yaml

async def handle_order(consumer):
    await consumer.subscribe(os.environ.get("ORDER_TOPIC"))
    yaml.load("a: 1")
`,
      },
    });

    const dbClient = createDatabaseClient(':memory:');
    const orgRepo = createOrganizationRepository(dbClient);
    const targetsRepo = createSecurityTargetsRepository(dbClient);

    await orgRepo.ensureOrganization({ id: 'org-1', name: 'Org 1' });
    await orgRepo.ensureOrganization({ id: 'org-2', name: 'Org 2' });
    await orgRepo.ensurePrincipal({
      id: 'u1',
      orgId: 'org-1',
      email: 'u1@a.local',
      displayName: 'U1',
      roles: ['org_admin'],
      authSource: 'local',
    });
    await orgRepo.ensurePrincipal({
      id: 'u2',
      orgId: 'org-2',
      email: 'u2@b.local',
      displayName: 'U2',
      roles: ['org_admin'],
      authSource: 'local',
    });

    // Register BOTH targets ONLY for org-1 (org-2 has registered nothing!)
    for (const targetId of ['orders-ts', 'worker-py'] as const) {
      await targetsRepo.create(
        { orgId: 'org-1', actorId: 'u1', correlationId: 'c1' },
        {
          manifest: targetManifestSchema.parse({
            targetId,
            displayName: targetId,
            repoRef: `https://github.com/example/${targetId}`,
            baseBranch: 'main',
            runtime: {
              language: targetId === 'worker-py' ? 'python' : 'node_ts',
              startCommand: 'echo ok',
              healthUrl: 'http://127.0.0.1:3000/health',
              testCommand: 'echo ok',
              envFile: '.env.sandbox',
            },
          }),
          ownerPrincipalId: 'u1',
          nowIso: '2026-11-25T00:00:00.000Z',
        },
      );
    }

    const fleetGraphService = new FleetGraphService({ fixturesRoot, targetsRepo });

    const app = Fastify();
    await app.register(
      async (sub) => {
        sub.addHook('preHandler', async (request) => {
          if (request.headers.authorization === 'Bearer token-org-1') {
            request.authContext = {
              actorId: 'u1',
              correlationId: 'corr-1',
              orgId: 'org-1',
              email: 'u1@a.local',
              roles: ['org_admin'],
              sessionId: 's1',
            };
            return;
          }
          if (request.headers.authorization === 'Bearer token-org-2') {
            request.authContext = {
              actorId: 'u2',
              correlationId: 'corr-2',
              orgId: 'org-2',
              email: 'u2@b.local',
              roles: ['org_admin'],
              sessionId: 's2',
            };
            return;
          }
          throw new UnauthorizedError('Missing or invalid token');
        });
        registerFleetGraphRoutes(sub, {
          fixturesRoot,
          targetsRepo,
          fleetGraphService,
        } as unknown as SecurityRoutesOptions);
      },
      { prefix: '/api/v1/security' },
    );

    // 1. Unauthenticated -> 401
    const unauth = await app.inject({ method: 'GET', url: '/api/v1/security/fleet-graph' });
    expect(unauth.statusCode).toBe(401);

    // 2. org-2 sees ZERO services despite fixtures existing on disk (tenant isolation!)
    const org2Res = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet-graph',
      headers: { authorization: 'Bearer token-org-2' },
    });
    expect(org2Res.statusCode).toBe(200);
    expect(org2Res.json().fleet.services).toEqual([]);
    expect(org2Res.json().fleet.crossServiceLinks).toEqual([]);

    // 3. org-1 sees its 2 registered services stitched over Kafka
    const org1Res = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet-graph',
      headers: { authorization: 'Bearer token-org-1' },
    });
    expect(org1Res.statusCode).toBe(200);
    expect(org1Res.json().cached).toBe(false);
    expect(org1Res.json().fleet.crossServiceLinks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          producerServiceId: 'orders-ts',
          consumerServiceId: 'worker-py',
          protocol: 'kafka',
          channelName: 'orders.created',
        }),
      ]),
    );

    // 4. Second GET for org-1 hits org-scoped cache; invalidate clears it
    const org1Cached = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet-graph',
      headers: { authorization: 'Bearer token-org-1' },
    });
    expect(org1Cached.json().cached).toBe(true);
    fleetGraphService.invalidate('org-1');
    const org1AfterInvalidate = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet-graph',
      headers: { authorization: 'Bearer token-org-1' },
    });
    expect(org1AfterInvalidate.json().cached).toBe(false);

    // 5. POST /fleet-graph/dispatch-plan -> affectedServices + sharedChannels
    const dispatchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/security/fleet-graph/dispatch-plan',
      headers: { authorization: 'Bearer token-org-1' },
      payload: { package: 'yaml', symbols: ['load'] },
    });
    expect(dispatchRes.statusCode).toBe(200);
    expect(dispatchRes.json().affectedServices).toEqual(
      expect.arrayContaining(['worker-py', 'orders-ts']),
    );

    dbClient.close();
  });
});
