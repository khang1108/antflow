import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { FleetGraphService } from '../../engine/code-graph/fleetGraph.service';
import { FleetCoordinationService } from '../../fleet/fleetCoordination.service';
import { fleetCoordinationRoutes } from './fleetCoordination.routes';

describe('Fleet Coordination Routes (/api/v1/security/fleet/*)', () => {
  const tempDirs: string[] = [];

  function makeRepo(files: Record<string, string>): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-coord-'));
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

  it('provisions 8-worker departments per repo, dispatches cross-service incidents, and records peer negotiation', async () => {
    const tsDir = makeRepo({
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
    });

    const pyDir = makeRepo({
      'worker.py': `
async def handle(consumer):
    await consumer.subscribe("payment.transfer.requested")
`,
    });

    const graphService = new FleetGraphService({
      fixturesRoot: tmpdir(),
      listOrgTargets: () => [
        { targetId: 'gateway-ts', workspaceRoot: tsDir },
        { targetId: 'ledger-py', workspaceRoot: pyDir },
      ],
    });
    const coordService = new FleetCoordinationService(graphService);

    const app = Fastify();
    await app.register(fleetCoordinationRoutes, {
      prefix: '/api/v1/security',
      fixturesRoot: tmpdir(),
      fleetCoordinationService: coordService,
      authenticate: async (request) => {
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

    // 1. Departments: Fleet Command + 2 repo departments (each with 8 workers)
    const deptsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/security/fleet/departments',
    });
    expect(deptsRes.statusCode).toBe(200);
    const { departments } = deptsRes.json();
    expect(departments).toHaveLength(3);
    expect(departments[1].workers).toHaveLength(8);
    expect(departments[2].workers).toHaveLength(8);

    // 2. Dispatch incident for lodash.defaultsDeep
    const dispatchRes = await app.inject({
      method: 'POST',
      url: '/api/v1/security/fleet/incidents/dispatch',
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

    // 3. Peer negotiation on the single shared channel
    const negRes = await app.inject({
      method: 'POST',
      url: `/api/v1/security/fleet/incidents/${incident.id}/negotiate`,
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
