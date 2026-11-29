import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { UnauthorizedError } from '../../../core/errors';
import { createOrganizationRepository } from '../../../platform/auth/organization.repository';
import { createDatabaseClient } from '../../../db/client';
import { FleetGraphService } from '../../../platform/fleet/fleetGraph.service';
import { targetManifestSchema } from '../../../contracts/types';
import { createSecurityTargetsRepository } from '../../../platform/targets/targets.repository';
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

    // 5b. POST /fleet-graph/query supports v7.0 trust_gaps mode
    const trustGapsRes = await app.inject({
      method: 'POST',
      url: '/api/v1/security/fleet-graph/query',
      headers: { authorization: 'Bearer token-org-1' },
      payload: { query: 'trust_gaps', targetId: 'orders-ts' },
    });
    expect(trustGapsRes.statusCode).toBe(200);
    expect(Array.isArray(trustGapsRes.json().trustGaps)).toBe(true);

    // 6. L2 /targets/:id/code-graph enforces orgId isolation (org-2 -> 404; org-1 -> 200)
    const org2L2 = await app.inject({
      method: 'GET',
      url: '/api/v1/security/targets/orders-ts/code-graph?lens=attack_surface',
      headers: { authorization: 'Bearer token-org-2' },
    });
    expect(org2L2.statusCode).toBe(404);

    const org1L2 = await app.inject({
      method: 'GET',
      url: '/api/v1/security/targets/orders-ts/code-graph?lens=cve_reachability&package=lodash&symbols=defaultsDeep',
      headers: { authorization: 'Bearer token-org-1' },
    });
    expect(org1L2.statusCode).toBe(200);
    expect(org1L2.json().targetId).toBe('orders-ts');
    expect(org1L2.json().lens).toBe('cve_reachability');
    expect(org1L2.json().nodes.some((n: { metadata?: { sinkCategory?: string } }) => n.metadata?.sinkCategory === 'SINK_VULN_DEP_CALL')).toBe(true);

    // 7. L2 /targets/:id/code-snippet enforces PathContainment (403 on .env.sandbox / symlink / ..), orgId (404), & SecretRedactor
    const outsideFile = path.join(fixturesRoot, 'outside-secret.txt');
    writeFileSync(outsideFile, 'HOST_SECRET=leak\n', 'utf-8');
    symlinkSync(outsideFile, path.join(fixturesRoot, 'orders-ts', 'src', 'escape.ts'));
    writeFileSync(
      path.join(fixturesRoot, 'orders-ts', 'src', 'leak.ts'),
      'export const tok = "ghp_1234567890abcdef1234567890abcdef1234";\n',
      'utf-8',
    );

    const org2Snippet = await app.inject({
      method: 'GET',
      url: '/api/v1/security/targets/orders-ts/code-snippet?relativePath=src/app.ts&line=1',
      headers: { authorization: 'Bearer token-org-2' },
    });
    expect(org2Snippet.statusCode).toBe(404);

    const envSnippet = await app.inject({
      method: 'GET',
      url: '/api/v1/security/targets/orders-ts/code-snippet?relativePath=.env.sandbox&line=1',
      headers: { authorization: 'Bearer token-org-1' },
    });
    expect(envSnippet.statusCode).toBe(403);

    const symlinkSnippet = await app.inject({
      method: 'GET',
      url: '/api/v1/security/targets/orders-ts/code-snippet?relativePath=src/escape.ts&line=1',
      headers: { authorization: 'Bearer token-org-1' },
    });
    expect(symlinkSnippet.statusCode).toBe(403);

    const safeSnippet = await app.inject({
      method: 'GET',
      url: '/api/v1/security/targets/orders-ts/code-snippet?relativePath=src/leak.ts&line=1',
      headers: { authorization: 'Bearer token-org-1' },
    });
    expect(safeSnippet.statusCode).toBe(200);
    expect(safeSnippet.json().lines[0].text).not.toContain('ghp_1234567890abcdef');

    dbClient.close();
  });

  it('wires vaultCrypto into shared FleetGraphService in createContainer so vaulted .env envOverrides resolve cross-service URLs', async () => {
    const fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-container-fleet-vault-'));
    tempDirs.push(fixturesRoot);

    const callerDir = path.join(fixturesRoot, 'edge-caller');
    const calleeDir = path.join(fixturesRoot, 'core-callee');
    mkdirSync(path.join(callerDir, 'src'), { recursive: true });
    mkdirSync(path.join(calleeDir, 'src'), { recursive: true });
    writeFileSync(
      path.join(callerDir, 'src', 'app.ts'),
      `import express from 'express';\nconst app = express();\napp.post('/checkout', async (_req, res) => {\n  await fetch(\`\${process.env.CORE_API_URL}/internal/settle\`, { method: 'POST' });\n  res.json({ ok: true });\n});\n`,
      'utf-8',
    );
    writeFileSync(
      path.join(calleeDir, 'src', 'app.ts'),
      `import express from 'express';\nconst app = express();\napp.post('/internal/settle', (_req, res) => {\n  res.json({ settled: true });\n});\n`,
      'utf-8',
    );

    const { buildApp } = await import('../../../app');
    const { app, container } = buildApp({ dbPath: ':memory:', fixturesRoot });
    try {
      const signup = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-up',
        payload: {
          email: 'vault-fleet@org.test',
          password: 'Password123!@#',
          displayName: 'Vault Admin',
          orgName: 'Vault Fleet Org',
        },
      });
      expect(signup.statusCode).toBe(201);
      const { token, session } = signup.json() as {
        token: string;
        session: { principal: { id: string; orgId: string } };
      };
      const ctx = {
        orgId: session.principal.orgId,
        actorId: session.principal.id,
        correlationId: 'vault-fleet-seed',
      };
      const nowIso = new Date().toISOString();

      await container.repositories.securityTargets.create(ctx, {
        ownerPrincipalId: ctx.actorId,
        nowIso,
        encryptedEnvText: container.security.vaultCrypto.encrypt('CORE_API_URL=https://core-callee.internal'),
        envKeys: ['CORE_API_URL'],
        manifest: targetManifestSchema.parse({
          targetId: 'edge-caller',
          displayName: 'Edge Caller',
          repoRef: 'https://github.com/acme/edge-caller.git',
          runtime: { language: 'node_ts', startCommand: 'node src/app.js', testCommand: 'npm test' },
        }),
      });
      await container.repositories.securityTargets.create(ctx, {
        ownerPrincipalId: ctx.actorId,
        nowIso,
        manifest: targetManifestSchema.parse({
          targetId: 'core-callee',
          displayName: 'Core Callee',
          repoRef: 'https://github.com/acme/core-callee.git',
          runtime: { language: 'node_ts', startCommand: 'node src/app.js', testCommand: 'npm test' },
        }),
      });

      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/security/fleet-graph',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().fleet.crossServiceLinks).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            producerServiceId: 'edge-caller',
            consumerServiceId: 'core-callee',
            protocol: 'http',
            channelName: '/internal/settle',
          }),
        ]),
      );
    } finally {
      await app.close();
    }
  });
});
