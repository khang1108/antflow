import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import { TargetOnboardingService } from '../../../platform/targets/targetOnboarding.service';
import { FleetGraphService } from '../../../platform/fleet/fleetGraph.service';
import { FleetCoordinationService } from '../../../platform/fleet/fleetCoordination.service';

describe('Security Targets Lifecycle Routes (/api/v1/security/targets/*)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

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

  it('enforces RBAC, SSRF guards, HTTP onboard/config/resync/deboard lifecycle, and Shield Gateway wiring', async () => {
    const targetsRoot = mkdtempSync(path.join(tmpdir(), 'antflow-targets-routes-'));
    tempDirs.push(targetsRoot);

    const { app, container } = buildApp({ targetsRoot });
    const fleetGraphService = new FleetGraphService({
      targetsRoot,
      targetsRepo: container.repositories.securityTargets,
      vaultCrypto: container.security.vaultCrypto,
    });
    const fleetCoordinationService = new FleetCoordinationService(
      fleetGraphService,
      container.repositories.securityTargets,
    );
    const offlineOnboarding = new TargetOnboardingService({
      targetsRepo: container.repositories.securityTargets,
      orgRepo: container.repositories.organizations,
      audits: container.repositories.audits,
      clock: container.security.clock,
      targetsRoot,
      worktreesRoot: container.worktreesRoot,
      vaultCrypto: container.security.vaultCrypto,
      gateway: container.gateway,
      fleetGraphService,
      fleetCoordinationService,
      gitExecImpl: (args) => {
        if (args.includes('clone')) {
          const dest = args[args.length - 1]!;
          execFileSync('git', ['init', '-b', 'main', dest]);
          execFileSync('git', ['-C', dest, 'config', 'user.email', 'dev@mopay.local']);
          execFileSync('git', ['-C', dest, 'config', 'user.name', 'Dev']);
          mkdirSync(path.join(dest, 'src'), { recursive: true });
          writeFileSync(path.join(dest, 'package.json'), '{"name":"mopay-gateway"}\n');
          writeFileSync(
            path.join(dest, 'src', 'app.ts'),
            `import express from 'express';\nconst app = express();\napp.post('/pay', (_req, res) => res.json({ ok: true }));\n`,
          );
          execFileSync('git', ['-C', dest, 'add', '.']);
          execFileSync('git', ['-C', dest, 'commit', '-m', 'init']);
        }
        return 'main\n';
      },
    });

    try {
      const admin1 = await signUpAdmin(app, 'a1@org1.local', 'Org One');
      const memberToken = await createMemberToken(container, admin1.session.principal.orgId);

      // 1. Unauthenticated -> 401
      const unauth = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets',
      });
      expect(unauth.statusCode).toBe(401);

      // 2. Non-admin member cannot onboard -> 403
      const memberOnboard = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/onboard',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: { repoUrl: 'https://github.com/mopay-org/mopay-gateway.git' },
      });
      expect(memberOnboard.statusCode).toBe(403);

      // 3. SSRF repoUrl rejected via HTTP -> 403
      const ssrfOnboard = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/onboard',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { repoUrl: 'https://127.0.0.1/internal.git' },
      });
      expect(ssrfOnboard.statusCode).toBe(403);

      // 4. Onboard target via offline git mock, then exercise PUT /targets/:id/config, resync, deboard-check, DELETE over HTTP
      await offlineOnboarding.onboard(
        {
          orgId: admin1.session.principal.orgId,
          actorId: admin1.session.principal.id,
          correlationId: 'seed-http-target',
        },
        {
          repoUrl: 'https://github.com/mopay-org/mopay-gateway.git',
          pipelineYaml: `
version: 1
service:
  name: MoPay Gateway
  language: node_ts
run:
  command: npm start
  port: 3001
  healthcheck: /healthz
test:
  command: npm test
`,
          envText: 'PORT=3001\nSHARED_KEY=secret_value_abc123456\n',
        },
      );

      // Member cannot PUT /targets/:id/config -> 403
      const memberPut = await app.inject({
        method: 'PUT',
        url: '/api/v1/security/targets/mopay-gateway/config',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: {
          pipelineYaml: 'version: 1\nservice:\n  name: X\n  language: node_ts\nrun:\n  command: x\ntest:\n  command: y\n',
        },
      });
      expect(memberPut.statusCode).toBe(403);

      // Admin updates pipeline YAML + attaches Azure Gateway upstream URL via PUT /targets/:id/config
      const adminPut = await app.inject({
        method: 'PUT',
        url: '/api/v1/security/targets/mopay-gateway/config',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: {
          pipelineYaml: `
version: 1
service:
  name: MoPay Payment Gateway
  language: node_ts
build:
  install: npm ci
  command: npm run build
run:
  command: npm run start
  port: 3001
  healthcheck: /healthz
test:
  command: npm test
gateway:
  upstreamUrl: https://mopay-gateway.southeastasia.azurecontainerapps.io
`,
          systemEnvText: 'LEDGER_URL=http://ledger:3002\nINTERNAL_HMAC=overlay_secret_9f8e7d6c5b\n',
        },
      });
      expect(adminPut.statusCode).toBe(200);
      expect(adminPut.body).not.toContain('secret_value_abc123456');
      // §14.2 D2: the system overlay is vaulted; only its keys come back.
      expect(adminPut.body).not.toContain('overlay_secret_9f8e7d6c5b');
      expect(adminPut.json().target).toMatchObject({
        hasSystemEnvVars: true,
        systemEnvKeys: ['LEDGER_URL', 'INTERNAL_HMAC'],
      });

      // §14.3: a target with no links is a system of one; no vaulted value leaks through /systems.
      const systemsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/systems',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(systemsRes.statusCode).toBe(200);
      expect(systemsRes.body).not.toContain('overlay_secret_9f8e7d6c5b');
      expect(systemsRes.body).not.toContain('secret_value_abc123456');
      const systemsBody = systemsRes.json() as { systems: Array<{ systemId: string; members: Array<{ targetId: string; exposure: string }> }> };
      expect(systemsBody.systems).toHaveLength(1);
      expect(systemsBody.systems[0]!.members).toEqual([
        expect.objectContaining({ targetId: 'mopay-gateway', exposure: 'public' }),
      ]);

      // Overrides: org_admin only, and never a target that is not onboarded.
      const memberOverride = await app.inject({
        method: 'PUT',
        url: '/api/v1/security/systems/overrides',
        headers: { authorization: `Bearer ${memberToken}` },
        payload: { groups: [{ targetIds: ['mopay-gateway'] }] },
      });
      expect(memberOverride.statusCode).toBe(403);
      const unknownOverride = await app.inject({
        method: 'PUT',
        url: '/api/v1/security/systems/overrides',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { groups: [{ targetIds: ['mopay-gateway', 'not-onboarded'] }] },
      });
      expect(unknownOverride.statusCode).toBe(400);
      expect(adminPut.json().target).toMatchObject({
        targetId: 'mopay-gateway',
        displayName: 'MoPay Payment Gateway',
        hasEnvVars: true,
        envKeys: ['PORT', 'SHARED_KEY'],
        gatewayUpstreamUrl: 'https://mopay-gateway.southeastasia.azurecontainerapps.io',
      });
      expect(
        container.gateway.status(admin1.session.principal.orgId, 'mopay-gateway')?.stable,
      ).toBe('https://mopay-gateway.southeastasia.azurecontainerapps.io/');

      // Resync without pulling remote
      const resyncRes = await app.inject({
        method: 'POST',
        url: '/api/v1/security/targets/mopay-gateway/resync',
        headers: { authorization: `Bearer ${admin1.token}` },
        payload: { pullRemote: false },
      });
      expect(resyncRes.statusCode).toBe(200);

      // Deboard check + DELETE
      const checkRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/mopay-gateway/deboard-check',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(checkRes.statusCode).toBe(200);
      expect(checkRes.json()).toMatchObject({
        targetId: 'mopay-gateway',
        removable: true,
        source: 'git_clone',
      });

      const delRes = await app.inject({
        method: 'DELETE',
        url: '/api/v1/security/targets/mopay-gateway',
        headers: { authorization: `Bearer ${admin1.token}` },
      });
      expect(delRes.statusCode).toBe(200);
      expect(delRes.json()).toEqual({
        deletedTargetId: 'mopay-gateway',
        policiesRevoked: 0,
        workspaceRemoved: true,
      });
      expect(container.gateway.status(admin1.session.principal.orgId, 'mopay-gateway')).toBeNull();
    } finally {
      await app.close();
    }
  });
});
