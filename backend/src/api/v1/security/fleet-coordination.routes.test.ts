import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { createOrganizationRepository } from '../../../platform/auth/organization.repository';
import { UnauthorizedError } from '../../../core/errors';
import { createDatabaseClient } from '../../../db/client';
import { FleetGraphService } from '../../../platform/fleet/fleetGraph.service';
import { targetManifestSchema } from '../../../contracts/types';
import { FleetCoordinationService } from '../../../platform/fleet/fleetCoordination.service';
import { createSecurityTargetsRepository } from '../../../platform/targets/targets.repository';
import { registerFleetCoordinationRoutes } from './fleet-coordination.routes';
import type { SecurityRoutesOptions } from './shared';

describe('Fleet Coordination Security Routes (/api/v1/security/fleet/*)', () => {
  const tempDirs: string[] = [];

  function makeFixturesRoot(targets: Record<string, Record<string, string>>): string {
    const root = mkdtempSync(path.join(tmpdir(), 'antflow-coord-sec-'));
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

  it('enforces 401, strict orgId isolation, per-repo 8-worker departments, dispatch, and peer negotiation', async () => {
    const fixturesRoot = makeFixturesRoot({
      'gateway-ts': {
        'src/app.ts': `
          import express from 'express';
          import _ from 'lodash';
          const app = express();
          app.post('/pay', async (req: any, res: any) => {
            _.defaultsDeep({}, req.body);
            await producer.send({ topic: 'payment.transfer.requested' });
            res.json({ ok: true });
          });
        `,
      },
      'ledger-py': {
        'worker.py': `
async def handle(consumer):
    await consumer.subscribe("payment.transfer.requested")
`,
      },
      'other-org-svc': {
        'app.ts': `export const ok = true;\n`,
      },
    });

    const dbClient = createDatabaseClient(':memory:');
    const orgRepo = createOrganizationRepository(dbClient);
    const targetsRepo = createSecurityTargetsRepository(dbClient);
    const now = '2026-11-25T10:00:00.000Z';

    await orgRepo.ensureOrganization({ id: 'org-1', name: 'Org 1' });
    await orgRepo.ensureOrganization({ id: 'org-2', name: 'Org 2' });
    await orgRepo.ensurePrincipal({
      id: 'u-org-1',
      orgId: 'org-1',
      email: 'sec@org1.local',
      displayName: 'Sec 1',
      roles: ['org_admin'],
      authSource: 'local',
    });
    await orgRepo.ensurePrincipal({
      id: 'u-org-2',
      orgId: 'org-2',
      email: 'sec@org2.local',
      displayName: 'Sec 2',
      roles: ['org_admin'],
      authSource: 'local',
    });

    for (const [orgId, targetId] of [
      ['org-1', 'gateway-ts'],
      ['org-1', 'ledger-py'],
      ['org-2', 'other-org-svc'],
    ] as const) {
      await targetsRepo.create(
        { orgId, actorId: `u-${orgId}`, correlationId: 'c1' },
        {
          manifest: targetManifestSchema.parse({
            targetId,
            displayName: targetId,
            repoRef: `https://github.com/example/${targetId}.git`,
            runtime: {
              language: targetId === 'ledger-py' ? 'python' : 'node_ts',
              startCommand: 'npm start',
              testCommand: 'npm test',
            },
          }),
          ownerPrincipalId: `u-${orgId}`,
          nowIso: now,
        },
      );
    }

    const fleetGraphService = new FleetGraphService({ fixturesRoot, targetsRepo });
    const fleetCoordinationService = new FleetCoordinationService(fleetGraphService);

    const app = Fastify();
    await app.register(
      async (sub) => {
        sub.addHook('preHandler', async (request) => {
          const auth = request.headers.authorization;
          if (auth === 'Bearer token-org-1') {
            request.authContext = {
              actorId: 'u1',
              correlationId: 'corr-1',
              orgId: 'org-1',
              email: 'sec@org1.local',
              roles: ['org_admin'],
              sessionId: 's1',
            };
            return;
          }
          if (auth === 'Bearer token-org-2') {
            request.authContext = {
              actorId: 'u2',
              correlationId: 'corr-2',
              orgId: 'org-2',
              email: 'sec@org2.local',
              roles: ['org_admin'],
              sessionId: 's2',
            };
            return;
          }
          throw new UnauthorizedError('Missing or invalid token');
        });
        registerFleetCoordinationRoutes(sub, {
          fixturesRoot,
          targetsRepo,
          fleetGraphService,
          fleetCoordinationService,
        } as unknown as SecurityRoutesOptions);
      },
      { prefix: '/api/v1/security' },
    );

    // 1. Unauthenticated -> 401
    const unauth = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet/departments',
    });
    expect(unauth.statusCode).toBe(401);

    // 2. Org-1 departments: Fleet Command + 2 repo departments (each with 8 workers)
    const deptsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet/departments',
      headers: { authorization: 'Bearer token-org-1' },
    });
    expect(deptsRes.statusCode).toBe(200);
    const { departments } = deptsRes.json();
    expect(departments).toHaveLength(3);
    expect(departments[1].workers).toHaveLength(8);
    expect(departments[2].workers).toHaveLength(8);

    // 3. Org-2 only sees its own department
    const org2Depts = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet/departments',
      headers: { authorization: 'Bearer token-org-2' },
    });
    expect(org2Depts.statusCode).toBe(200);
    expect(org2Depts.json().departments.map((d: { name: string }) => d.name)).toEqual([
      'Fleet Command',
      'other-org-svc',
    ]);

    // 4. Org-1 dispatches incident for lodash.defaultsDeep
    const dispatchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/security/fleet/incidents/dispatch',
      headers: { authorization: 'Bearer token-org-1' },
      payload: {
        title: 'CVE-lodash Prototype Pollution',
        package: 'lodash',
        symbols: ['defaultsDeep'],
      },
    });
    expect(dispatchRes.statusCode).toBe(200);
    const { incident } = dispatchRes.json();
    expect(incident.affectedDepartments).toEqual(
      expect.arrayContaining(['dept:gateway-ts', 'dept:ledger-py']),
    );
    expect(incident.status).toBe('negotiating');

    // 5. Cross-tenant negotiation from org-2 fails with 404
    const crossTenant = await app.inject({
      method: 'POST',
      url: `/api/v1/security/fleet/incidents/${incident.id}/negotiate`,
      headers: { authorization: 'Bearer token-org-2' },
      payload: {
        fromDepartmentId: 'dept:other-org-svc',
        kind: 'ack',
        body: 'Cross-tenant attempt',
      },
    });
    expect(crossTenant.statusCode).toBe(404);

    // 6. Non-participating department in org-1 is rejected
    const outsider = await app.inject({
      method: 'POST',
      url: `/api/v1/security/fleet/incidents/${incident.id}/negotiate`,
      headers: { authorization: 'Bearer token-org-1' },
      payload: {
        fromDepartmentId: 'dept:unrelated-svc',
        kind: 'ack',
        body: 'Not affected',
      },
    });
    expect(outsider.statusCode).toBeGreaterThanOrEqual(400);
    expect(outsider.statusCode).toBeLessThan(500);

    // 7. Valid peer negotiation on the single shared channel
    const negRes = await app.inject({
      method: 'POST',
      url: `/api/v1/security/fleet/incidents/${incident.id}/negotiate`,
      headers: { authorization: 'Bearer token-org-1' },
      payload: {
        fromDepartmentId: 'dept:gateway-ts',
        kind: 'agreed',
        body: 'Sanitized payload before publishing to payment.transfer.requested',
        channelRef: 'kafka:payment.transfer.requested',
      },
    });
    expect(negRes.statusCode).toBe(200);
    expect(negRes.json().incident.status).toBe('agreed');
    expect(negRes.json().incident.negotiationThread).toHaveLength(2);
  });
});
