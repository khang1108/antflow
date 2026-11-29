import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import { TargetOnboardingService } from '../../../platform/targets/targetOnboarding.service';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

async function signUpAdmin(app: ReturnType<typeof buildApp>['app'], email: string, orgName: string) {
  const res = await app.inject({
    method: 'POST',
    url: 'http://localhost/api/v1/auth/sign-up',
    payload: { email, password: 'Password123!', displayName: 'Admin', orgName },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { token: string; session: { principal: { id: string; orgId: string } } };
}

describe('Targets & Intel routes — CI/CD config, tenant isolation, and secret-blindness', () => {
  it('onboards via CI/CD YAML + vaulted .env, enforces strict orgId isolation, and never leaks .env secrets over HTTP', async () => {
    const fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-targets-intel-'));
    tempDirs.push(fixturesRoot);

    const { app, container } = buildApp({ fixturesRoot });
    // Override gitExec on a custom onboarding service for deterministic offline clone in tests
    const customOnboarding = new TargetOnboardingService({
      targetsRepo: container.repositories.securityTargets,
      orgRepo: container.repositories.organizations,
      audits: container.repositories.audits,
      clock: container.security.clock,
      fixturesRoot,
      worktreesRoot: container.worktreesRoot,
      vaultCrypto: container.security.vaultCrypto,
      gateway: container.gateway,
      gitExecImpl: (args) => {
        if (args.includes('clone')) {
          const dest = args[args.length - 1]!;
          execFileSync('git', ['init', '-b', 'main', dest]);
          execFileSync('git', ['-C', dest, 'config', 'user.email', 'test@mopay.local']);
          execFileSync('git', ['-C', dest, 'config', 'user.name', 'Test']);
          mkdirSync(path.join(dest, 'src'), { recursive: true });
          writeFileSync(path.join(dest, 'package.json'), '{"name":"alpha-pay"}\n');
          writeFileSync(path.join(dest, 'package-lock.json'), '{"lockfileVersion":3}\n');
          writeFileSync(path.join(dest, 'src', 'index.ts'), 'export const port = 4100;\n');
          execFileSync('git', ['-C', dest, 'add', '.']);
          execFileSync('git', ['-C', dest, 'commit', '-m', 'init']);
        }
        return 'main\n';
      },
    });

    try {
      const org1 = await signUpAdmin(app, 'a1@org1.test', 'Org One');
      const org2 = await signUpAdmin(app, 'a2@org2.test', 'Org Two');

      // Legacy /targets/catalog and availableManifests are removed
      const initialList = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${org1.token}` },
      });
      expect(initialList.statusCode).toBe(200);
      expect(initialList.json()).not.toHaveProperty('availableManifests');
      expect(initialList.json().targets).toEqual([]);

      // Onboard via service (exercising exact DB/vault path) then inspect HTTP responses
      await customOnboarding.onboard(
        {
          orgId: org1.session.principal.orgId,
          actorId: org1.session.principal.id,
          correlationId: 'test-onboard',
        },
        {
          repoUrl: 'https://github.com/acme/alpha-pay.git',
          pipelineYaml: `
version: 1
service:
  name: Alpha Payments API
  language: node_ts
build:
  install: npm ci
run:
  command: npm run start
  port: 4100
  healthcheck: /healthz
test:
  command: npm test
gateway:
  upstreamUrl: https://alpha-pay.azurecontainerapps.io
skills:
  - owasp-deep
  - fintech-superapp-tt77
`,
          envText: 'API_SECRET=super_secret_sandbox_token_never_expose\nPORT=4100\n',
        },
      );

      const listOrg1 = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${org1.token}` },
      });
      expect(listOrg1.statusCode).toBe(200);
      expect(listOrg1.body).not.toContain('super_secret_sandbox_token_never_expose');
      expect(listOrg1.body).not.toContain('encryptedEnvText');
      expect(listOrg1.json().targets).toHaveLength(1);
      expect(listOrg1.json().targets[0]).toMatchObject({
        targetId: 'alpha-pay',
        displayName: 'Alpha Payments API',
        language: 'node_ts',
        envKeys: ['API_SECRET', 'PORT'],
        hasEnvVars: true,
        gatewayUpstreamUrl: 'https://alpha-pay.azurecontainerapps.io',
      });

      // GET /targets/:id/config returns YAML & envKeys, never secret values
      const cfgRes = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/alpha-pay/config',
        headers: { authorization: `Bearer ${org1.token}` },
      });
      expect(cfgRes.statusCode).toBe(200);
      expect(cfgRes.body).not.toContain('super_secret_sandbox_token_never_expose');
      expect(cfgRes.json()).toMatchObject({
        targetId: 'alpha-pay',
        envKeys: ['API_SECRET', 'PORT'],
        hasEnvVars: true,
        gatewayUpstreamUrl: 'https://alpha-pay.azurecontainerapps.io',
      });
      expect(cfgRes.json().pipelineYaml).toContain('Alpha Payments API');

      // Org 2 cannot see or configure Org 1's target
      const org2List = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets',
        headers: { authorization: `Bearer ${org2.token}` },
      });
      expect(org2List.json().targets).toEqual([]);

      const org2GetCfg = await app.inject({
        method: 'GET',
        url: '/api/v1/security/targets/alpha-pay/config',
        headers: { authorization: `Bearer ${org2.token}` },
      });
      expect(org2GetCfg.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
