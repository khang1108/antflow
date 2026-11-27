import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';

describe('Security Targets Lifecycle Routes (/api/v1/security/targets/*)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  function makeFixturesRoot(): string {
    const root = mkdtempSync(path.join(tmpdir(), 'antflow-targets-routes-'));
    tempDirs.push(root);

    mkdirSync(path.join(root, 'gateway-ts', 'src'), { recursive: true });
    writeFileSync(
      path.join(root, 'gateway-ts', 'antflow.target.json'),
      JSON.stringify({
        targetId: 'gateway-ts',
        displayName: 'Gateway TS',
        repoRef: 'https://github.com/acme/gateway-ts.git',
        runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
      }),
    );
    writeFileSync(
      path.join(root, 'gateway-ts', 'src', 'app.ts'),
      `import express from 'express';\nconst app = express();\napp.post('/pay', async () => { await fetch('http://ledger:8000/ledger/debit'); });\n`,
    );

    mkdirSync(path.join(root, 'ledger-py'), { recursive: true });
    writeFileSync(
      path.join(root, 'ledger-py', 'antflow.target.json'),
      JSON.stringify({
        targetId: 'ledger-py',
        displayName: 'Ledger Python',
        repoRef: 'https://github.com/acme/ledger-py.git',
        runtime: { language: 'python', startCommand: 'uvicorn app:app', testCommand: 'pytest' },
      }),
    );
    writeFileSync(
      path.join(root, 'ledger-py', 'app.py'),
      `from fastapi import FastAPI\napp = FastAPI()\n@app.post("/ledger/debit")\ndef debit():\n    return {"ok": True}\n`,
    );

    return root;
  }

  async function signUpAdmin(
    app: ReturnType<typeof buildApp>['app'],
    email: string,
    orgName: string,
  ) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: { email, password: 'Password123!', displayName: 'Admin', orgName },
    });
    expect(res.statusCode).toBe(201);
    return res.json() as {
      token: string;
      session: { principal: { id: string; orgId: string } };
    };
  }

  async function createMemberToken(
    container: ReturnType<typeof buildApp>['container'],
    orgId: string,
  ): Promise<string> {
    const member = await container.repositories.organizations.ensurePrincipal({
      id: `mem_${orgId}`,
      orgId,
      email: `member@${orgId}.local`,
      displayName: 'Member',
      roles: ['member'],
      authSource: 'local',
    });
    const token = container.security.tokenGenerator.generateToken();
    const nowIso = new Date().toISOString();
    await container.repositories.auth.createSession({
      id: container.security.tokenGenerator.generateId('sess'),
      principalId: member.id,
      orgId,
      tokenHash: container.security.tokenGenerator.hashToken(token),
      authSource: 'local_session',
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      revokedAt: null,
      lastSeenAt: nowIso,
      createdAt: nowIso,
      userAgent: null,
      ipAddress: null,
    });
    return token;
  }

  it('enforces route precedence, role guards, orgId isolation, catalog/manifest_init onboard, resync, and deboard', async () => {
    const fixturesRoot = makeFixturesRoot();
    const { app, container } = buildApp({ fixturesRoot });
    try {
      const admin1 = await signUpAdmin(app, 'a1@org1.local', 'Org One');
      const admin2 = await signUpAdmin(app, 'a2@org2.local', 'Org Two');
      const memberToken = await createMemberToken(container, admin1.session.principal.orgId);

      // 1. Unauthenticated -> 401
      const unauth = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/catalog',
      });
      expect(unauth.statusCode).toBe(401);

      // 2. Catalog lists unregistered fixtures
      const cat1 = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/catalog',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(cat1.statusCode).toBe(200);
      expect(cat1.json().catalog.map((c: { targetId: string }) => c.targetId)).toEqual([
        'gateway-ts',
        'ledger-py',
      ]);
      expect(cat1.json().catalog.every((c: { registered: boolean }) => c.registered === false)).toBe(
        true,
      );

      // 3. Member cannot call POST /targets/onboard -> 403
      const forbiddenOnboard = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/onboard',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: { mode: 'catalog', targetId: 'gateway-ts' },
      });
      expect(forbiddenOnboard.statusCode).toBe(403);

      // 4. Onboard catalog target + second target for cross-service link
      const onboard1 = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/onboard',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { mode: 'catalog', targetId: 'gateway-ts' },
      });
      expect(onboard1.statusCode).toBe(201);
      expect(onboard1.json().target).toMatchObject({
        targetId: 'gateway-ts',
        language: 'node_ts',
        source: 'fixture',
      });
      expect(onboard1.json().onboarding).toMatchObject({
        targetId: 'gateway-ts',
        departmentId: 'dept:gateway-ts',
        departmentName: 'Gateway TS',
        workerCount: 8,
      });

      // Legacy POST /targets also requires org_admin and remains backwards-compatible
      const legacyForbidden = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: { targetId: 'ledger-py' },
      });
      expect(legacyForbidden.statusCode).toBe(403);

      const legacyOnboard = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { targetId: 'ledger-py' },
      });
      expect(legacyOnboard.statusCode).toBe(201);
      expect(legacyOnboard.json().target.targetId).toBe('ledger-py');
      expect(legacyOnboard.json().onboarding.crossServiceLinksCount).toBe(1);
      expect(legacyOnboard.json().onboarding.connectedServices).toEqual(['gateway-ts']);

      // 5. Custom manifest_init creates managed repo and rebuilds fleet graph + departments
      const manifestOnboard = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/onboard',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: {
          mode: 'manifest_init',
          targetId: 'risk-engine',
          displayName: 'Risk Engine',
          repoRef: 'https://github.com/acme/risk-engine.git',
          githubRepo: 'acme/risk-engine',
          runtime: {
            language: 'other',
            startCommand: './bin/risk-engine',
            testCommand: 'go test ./...',
          },
        },
      });
      expect(manifestOnboard.statusCode).toBe(201);
      expect(manifestOnboard.json().target).toMatchObject({
        targetId: 'risk-engine',
        language: 'other',
        source: 'custom_manifest',
      });

      // 5b. Org 2 must NOT see Org 1's custom_manifest in /targets/catalog or /targets availableManifests, nor onboard it
      const org2Catalog = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/catalog',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(org2Catalog.statusCode).toBe(200);
      expect(
        (org2Catalog.json().catalog as Array<{ targetId: string }>).map((c) => c.targetId),
      ).toEqual(['gateway-ts', 'ledger-py']);

      const org2List = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(org2List.statusCode).toBe(200);
      expect(
        (org2List.json().availableManifests as Array<{ targetId: string }>).map((m) => m.targetId),
      ).toEqual(['gateway-ts', 'ledger-py']);

      const org2Hijack = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/onboard',
        headers: { authorization: `Bearer ${admin2.token}` },
        payload: { mode: 'catalog', targetId: 'risk-engine' },
      });
      expect(org2Hijack.statusCode).toBe(404);

      // 6. GET /targets flattens source, language, defaultSkillPacks, graphStats & unique fleetCrossServiceLinksCount
      const listRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().fleetCrossServiceLinksCount).toBe(1);
      const targets = listRes.json().targets as Array<Record<string, unknown>>;
      expect(targets).toHaveLength(3);
      const gw = targets.find((t) => t.targetId === 'gateway-ts');
      expect(gw).toMatchObject({
        source: 'fixture',
        language: 'node_ts',
        graphStats: expect.objectContaining({
          crossServiceLinksCount: 1,
        }),
      });

      // 7. GET /fleet/departments includes displayName, language, and language:'other' target
      const deptsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/fleet/departments',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(deptsRes.statusCode).toBe(200);
      const depts = deptsRes.json().departments as Array<{
        id: string;
        name: string;
        displayName?: string;
        language?: string;
        workers: unknown[];
      }>;
      expect(depts.find((d) => d.id === 'dept:risk-engine')).toMatchObject({
        id: 'dept:risk-engine',
        name: 'risk-engine',
        displayName: 'Risk Engine',
        language: 'other',
      });

      // 8. git_clone SSRF validation via HTTP route
      const badClone = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/onboard',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: {
          mode: 'git_clone',
          repoUrl: 'https://127.0.0.1/acme/evil.git',
        },
      });
      expect(badClone.statusCode).toBe(403);

      // 9. Resync returns { target, onboarding } and enforces orgId isolation
      const crossResync = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/risk-engine/resync',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(crossResync.statusCode).toBe(404);

      const resync = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/risk-engine/resync',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { pullRemote: false },
      });
      expect(resync.statusCode).toBe(200);
      expect(resync.json().target.githubRepo).toBe('acme/risk-engine');
      expect(resync.json().target.baseBranch).toBe('main');
      expect(resync.json().onboarding.targetId).toBe('risk-engine');

      // 10. Deboard check & delete with role guard + orgId isolation + 409 blocker
      const forbiddenCheck = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/risk-engine/deboard-check',
        headers: { authorization: `Bearer ${memberToken}` },
      });
      expect(forbiddenCheck.statusCode).toBe(403);

      const crossCheck = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/risk-engine/deboard-check',
        headers: { authorization: `Bearer ${admin2.token}` },
      });
      expect(crossCheck.statusCode).toBe(404);

      // Insert running audit to verify 409 on DELETE
      await container.dbClient.raw.exec(
        `INSERT INTO audit_runs (id, org_id, target_id, audit_scope, status, requested_by, started_at)
         VALUES ('run_blk', '${admin1.session.principal.orgId}', 'risk-engine', 'full_service', 'running', '${admin1.session.principal.id}', '2026-11-26T00:00:00.000Z')`,
      );
      const blockedDel = await app.inject({
        method: 'DELETE',
        url: '/api/v1/security/targets/risk-engine',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(blockedDel.statusCode).toBe(409);

      await container.dbClient.raw.exec(
        `UPDATE audit_runs SET status = 'completed' WHERE id = 'run_blk'`,
      );

      const readyCheck = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/risk-engine/deboard-check',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(readyCheck.statusCode).toBe(200);
      expect(readyCheck.json()).toEqual({
        targetId: 'risk-engine',
        removable: true,
        source: 'custom_manifest',
        blockers: {
          activeRollouts: 0,
          activeContainments: 0,
          runningAudits: 0,
          inFlightIncidents: 0,
        },
        impact: {
          activePoliciesToRevoke: 0,
          historicalIncidentsPreserved: 0,
          willDeleteManagedWorkspace: true,
        },
      });

      const delRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/security/targets/risk-engine',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(delRes.statusCode).toBe(200);
      expect(delRes.json()).toEqual({
        deletedTargetId: 'risk-engine',
        policiesRevoked: 0,
        workspaceRemoved: true,
      });

      const listAfter = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(listAfter.json().targets.map((t: { targetId: string }) => t.targetId)).toEqual([
        'gateway-ts',
        'ledger-py',
      ]);
    } finally {
      await app.close();
    }
  });
});
