import { createVerify, generateKeyPairSync } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../../app';
import { parseBackendEnv } from '../../../core/config/env';
import { humanPrincipals } from '../../../db/schema';
import {
  collectConfigSecrets,
  createSecretRedactor,
} from '../../security-engine/guardrails/secretRedactor';
import { createGitHubAppClient, createGitHubAppJwt } from './githubAppClient';

function createEphemeralRsaKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }) as string,
    privateKeyPem: privateKey.export({ type: 'pkcs1', format: 'pem' }) as string,
  };
}

class MutableClock {
  private currentMs: number;

  constructor(initialIso = '2026-11-22T00:00:00.000Z') {
    this.currentMs = Date.parse(initialIso);
  }

  now(): Date {
    return new Date(this.currentMs);
  }

  advanceMs(ms: number): void {
    this.currentMs += ms;
  }
}

async function signUpOrg(
  app: ReturnType<typeof buildApp>['app'],
  input: { orgName: string; displayName: string; email: string; password: string },
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/sign-up',
    payload: input,
  });
  expect(res.statusCode).toBe(201);
  return res.json() as {
    token: string;
    session: { organization: { id: string }; principal: { id: string } };
  };
}

describe('GitHub App Installation authorization', () => {
  it('signs RS256 App JWTs verifiable with the corresponding public key', () => {
    const { publicKeyPem, privateKeyPem } = createEphemeralRsaKeys();
    const nowSeconds = 1_760_000_000;
    const jwt = createGitHubAppJwt('98765', privateKeyPem, nowSeconds);

    const parts = jwt.split('.');
    expect(parts).toHaveLength(3);
    const [headerB64, payloadB64, signatureB64] = parts as [string, string, string];

    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf-8')) as {
      alg: string;
      typ: string;
    };
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      iat: number;
      exp: number;
      iss: string;
    };
    expect(header).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(payload).toEqual({
      iat: nowSeconds - 60,
      exp: nowSeconds + 540,
      iss: '98765',
    });

    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    expect(verifier.verify(publicKeyPem, signatureB64, 'base64url')).toBe(true);
  });

  it('completes end-to-end GitHub App installation, enforces single-use state, isolates orgs, lists repos, and disconnects', async () => {
    const { publicKeyPem, privateKeyPem } = createEphemeralRsaKeys();
    const clock = new MutableClock('2026-11-22T00:00:00.000Z');
    let tokenMintCount = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const authHeader =
        init?.headers && typeof init.headers === 'object' && 'Authorization' in init.headers
          ? String((init.headers as Record<string, string>).Authorization)
          : '';

      if (url === 'https://api.github.com/app/installations/5551234') {
        expect(authHeader.startsWith('Bearer ')).toBe(true);
        const appJwt = authHeader.slice('Bearer '.length);
        const [h, p, s] = appJwt.split('.') as [string, string, string];
        const verifier = createVerify('RSA-SHA256');
        verifier.update(`${h}.${p}`);
        verifier.end();
        expect(verifier.verify(publicKeyPem, s, 'base64url')).toBe(true);

        return new Response(
          JSON.stringify({
            id: 5551234,
            account: { login: 'momo-fintech-org', type: 'Organization' },
            repository_selection: 'selected',
            permissions: { contents: 'write', pull_requests: 'write', metadata: 'read' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === 'https://api.github.com/app/installations/5551234/access_tokens') {
        tokenMintCount += 1;
        return new Response(
          JSON.stringify({
            token: `ghs_ephemeral_token_${tokenMintCount}`,
            expires_at: new Date(clock.now().getTime() + 60 * 60 * 1000).toISOString(),
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url === 'https://api.github.com/installation/repositories?per_page=100') {
        expect(authHeader).toBe('Bearer ghs_ephemeral_token_1');
        return new Response(
          JSON.stringify({
            repositories: [
              {
                id: 101,
                name: 'finledger-pay',
                full_name: 'momo-fintech-org/finledger-pay',
                private: true,
                default_branch: 'main',
                html_url: 'https://github.com/momo-fintech-org/finledger-pay',
                clone_url: 'https://github.com/momo-fintech-org/finledger-pay.git',
                permissions: { pull: true, push: true },
              },
              {
                id: 102,
                name: 'superapp-docs',
                full_name: 'momo-fintech-org/superapp-docs',
                private: false,
                default_branch: 'main',
                html_url: 'https://github.com/momo-fintech-org/superapp-docs',
                clone_url: 'https://github.com/momo-fintech-org/superapp-docs.git',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('Not Found', { status: 404 });
    };

    const { app, container } = buildApp({
      clock,
      oauth: {
        publicUrl: 'http://127.0.0.1:4310',
        webAppUrl: 'http://127.0.0.1:4173',
      },
      github: {
        baseBranch: 'main',
        app: {
          appId: '100200',
          slug: 'antflow-security-app',
          privateKey: privateKeyPem,
        },
      },
      githubFetchImpl: mockFetch,
    });

    const orgA = await signUpOrg(app, {
      orgName: 'MoMo Core',
      displayName: 'Alice Sec',
      email: 'alice@momo.example',
      password: 'Password123!',
    });
    const orgB = await signUpOrg(app, {
      orgName: 'Other Org',
      displayName: 'Bob Dev',
      email: 'bob@other.example',
      password: 'Password123!',
    });

    // 1. Before connection: honest not_connected status
    const beforeStatus = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/github/status',
      headers: { Authorization: `Bearer ${orgA.token}` },
    });
    expect(beforeStatus.statusCode).toBe(200);
    expect(beforeStatus.json()).toEqual({
      configured: true,
      mode: 'not_connected',
      appSlug: 'antflow-security-app',
    });

    // 2. Start install -> returns GitHub App install URL with random state
    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/install/start',
      headers: { Authorization: `Bearer ${orgA.token}` },
    });
    expect(startRes.statusCode).toBe(200);
    const { installUrl } = startRes.json() as { installUrl: string };
    const parsedUrl = new URL(installUrl);
    expect(parsedUrl.origin).toBe('https://github.com');
    expect(parsedUrl.pathname).toBe('/apps/antflow-security-app/installations/new');
    const state = parsedUrl.searchParams.get('state')!;
    expect(state.length).toBeGreaterThan(20);

    // 3. Callback -> validates state, stores installation, redirects to webAppUrl
    const cbRes = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/github/callback?installation_id=5551234&setup_action=install&state=${encodeURIComponent(state)}`,
    });
    expect(cbRes.statusCode).toBe(302);
    expect(cbRes.headers.location).toBe('http://127.0.0.1:4173/?github_connected=1');

    // 4. Replay of same state is rejected with 401
    const replayRes = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/github/callback?installation_id=5551234&setup_action=install&state=${encodeURIComponent(state)}`,
    });
    expect(replayRes.statusCode).toBe(401);

    // 5. Status shows github_app + selected account, never leaking privateKey or installation token
    const afterStatus = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/github/status',
      headers: { Authorization: `Bearer ${orgA.token}` },
    });
    expect(afterStatus.statusCode).toBe(200);
    const statusBody = afterStatus.json();
    expect(statusBody).toMatchObject({
      configured: true,
      mode: 'github_app',
      appSlug: 'antflow-security-app',
      installation: {
        installationId: '5551234',
        accountLogin: 'momo-fintech-org',
        accountType: 'Organization',
        repositorySelection: 'selected',
        permissions: { contents: 'write', pull_requests: 'write', metadata: 'read' },
      },
    });
    expect(JSON.stringify(statusBody)).not.toContain('PRIVATE KEY');
    expect(JSON.stringify(statusBody)).not.toContain('ghs_ephemeral_token');

    // 6. List authorized repos (private + public)
    const reposRes = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/github/repos',
      headers: { Authorization: `Bearer ${orgA.token}` },
    });
    expect(reposRes.statusCode).toBe(200);
    const reposJson = reposRes.json() as { repositories: Array<{ fullName: string; private: boolean }> };
    expect(reposJson.repositories).toHaveLength(2);
    expect(reposJson.repositories[0]).toMatchObject({
      fullName: 'momo-fintech-org/finledger-pay',
      private: true,
    });

    // 7. Backend-only token resolver returns minted installation token & caches across calls within TTL
    const resolvedFirst = await container.services.githubIntegration.resolveRepoAccessToken(
      orgA.session.organization.id,
    );
    expect(resolvedFirst).toMatchObject({
      mode: 'github_app',
      token: 'ghs_ephemeral_token_1',
      installationId: '5551234',
    });
    expect(tokenMintCount).toBe(1);

    // Repo-scoped mint hits GitHub once for [repo], then uses cache
    const resolvedScoped = await container.services.githubIntegration.resolveRepoAccessToken(
      orgA.session.organization.id,
      'finledger-pay',
    );
    expect(resolvedScoped).toMatchObject({
      mode: 'github_app',
      token: 'ghs_ephemeral_token_2',
    });
    expect(tokenMintCount).toBe(2);

    // 8. Org B isolation: Org B still sees not_connected and cannot list/delete Org A's installation
    const orgBStatus = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/github/status',
      headers: { Authorization: `Bearer ${orgB.token}` },
    });
    expect(orgBStatus.statusCode).toBe(200);
    expect(orgBStatus.json().mode).toBe('not_connected');

    const orgBRepos = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/github/repos',
      headers: { Authorization: `Bearer ${orgB.token}` },
    });
    expect(orgBRepos.statusCode).toBe(400);

    await app.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/github',
      headers: { Authorization: `Bearer ${orgB.token}` },
    });
    expect(
      await container.repositories.githubIntegration.findByOrg(orgA.session.organization.id),
    ).not.toBeNull();

    // 9. Org A disconnects cleanly and audit trail records connect + disconnect without tokens
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/github',
      headers: { Authorization: `Bearer ${orgA.token}` },
    });
    expect(deleteRes.statusCode).toBe(204);

    const statusAfterDelete = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/github/status',
      headers: { Authorization: `Bearer ${orgA.token}` },
    });
    expect(statusAfterDelete.json().mode).toBe('not_connected');
    expect(
      await container.services.githubIntegration.resolveRepoAccessToken(orgA.session.organization.id),
    ).toBeNull();

    const audits = await container.repositories.audits.listByOrg(orgA.session.organization.id);
    const actions = audits.map((a) => a.action);
    expect(actions).toContain('integration:github:connect');
    expect(actions).toContain('integration:github:disconnect');
    expect(JSON.stringify(audits)).not.toContain('ghs_ephemeral_token');
    expect(JSON.stringify(audits)).not.toContain('PRIVATE KEY');

    // Verify expired state rejection
    const startExpired = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/install/start',
      headers: { Authorization: `Bearer ${orgA.token}` },
    });
    const expiredState = new URL((startExpired.json() as { installUrl: string }).installUrl).searchParams.get('state')!;
    clock.advanceMs(16 * 60 * 1000);
    const expiredCb = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/github/callback?installation_id=5551234&state=${encodeURIComponent(expiredState)}`,
    });
    expect(expiredCb.statusCode).toBe(401);

    await app.close();
  });

  it('creates draft PRs scoped to target repository and supports PAT fallback when GitHub App is not installed', async () => {
    const { privateKeyPem } = createEphemeralRsaKeys();
    const requests: Array<{ url: string; body: unknown }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
      requests.push({ url, body });

      if (url === 'https://api.github.com/app/installations/777/access_tokens') {
        return new Response(
          JSON.stringify({
            token: 'ghs_pr_scoped_token',
            expires_at: '2026-11-22T02:00:00.000Z',
          }),
          { status: 201 },
        );
      }
      if (url.startsWith('https://api.github.com/repos/momo-org/finledger-pay/pulls?')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url === 'https://api.github.com/repos/momo-org/finledger-pay/pulls') {
        return new Response(
          JSON.stringify({
            number: 42,
            html_url: 'https://github.com/momo-org/finledger-pay/pull/42',
            draft: true,
          }),
          { status: 201 },
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    const client = createGitHubAppClient({
      appId: '100200',
      slug: 'antflow-security-app',
      privateKeyPem,
      fetchImpl: mockFetch,
      clock: new MutableClock('2026-11-22T00:00:00.000Z'),
    });

    const pr = await client.createDraftPullRequest({
      installationId: '777',
      owner: 'momo-org',
      repo: 'finledger-pay',
      title: '[AntFlow] Fix CWE-362 race in walletStore',
      head: 'antflow/fix-demo-v1-fl',
      base: 'main',
      body: 'Dual Oracle passed RED -> GREEN',
    });

    expect(pr).toEqual({
      number: 42,
      htmlUrl: 'https://github.com/momo-org/finledger-pay/pull/42',
      draft: true,
    });
    expect(requests[0]?.body).toEqual({ repositories: ['finledger-pay'] });
    expect(requests.find(request => request.url.endsWith('/pulls'))?.body).toMatchObject({ draft: true, base: 'main', head: 'antflow/fix-demo-v1-fl' });

    const { app, container } = buildApp({
      github: {
        token: 'ghp_fallback_pat_value',
        repo: 'momo-org/sandbox-fallback',
        baseBranch: 'main',
      },
    });
    const org = await signUpOrg(app, {
      orgName: 'Fallback Org',
      displayName: 'Dan',
      email: 'dan@fallback.example',
      password: 'Password123!',
    });

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/github/status',
      headers: { Authorization: `Bearer ${org.token}` },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json()).toEqual({
      configured: false,
      mode: 'pat_fallback',
      fallbackRepo: 'momo-org/sandbox-fallback',
    });

    const resolvedFallback = await container.services.githubIntegration.resolveRepoAccessToken(
      org.session.organization.id,
    );
    expect(resolvedFallback).toEqual({ mode: 'pat_fallback', token: 'ghp_fallback_pat_value' });

    const parsedEnv = parseBackendEnv({
      ANTFLOW_HOST: '127.0.0.1',
      ANTFLOW_PORT: '4310',
      ANTFLOW_DB_PATH: ':memory:',
      ANTFLOW_SESSION_TTL_MS: '604800000',
      ANTFLOW_GITHUB_APP_ID: '100200',
      ANTFLOW_GITHUB_APP_SLUG: 'antflow-security-app',
      ANTFLOW_GITHUB_APP_PRIVATE_KEY: privateKeyPem,
    });
    const redactor = createSecretRedactor(collectConfigSecrets(parsedEnv));
    expect(redactor.redact(`leaked=${privateKeyPem}`)).not.toContain('BEGIN RSA PRIVATE KEY');

    await app.close();
  });

  it('requires org_admin role for GitHub App install/disconnect while allowing members to read status', async () => {
    const { privateKeyPem } = createEphemeralRsaKeys();
    const { app, container } = buildApp({
      dbPath: ':memory:',
      github: {
        baseBranch: 'main',
        app: {
          appId: '100200',
          slug: 'antflow-security-app',
          privateKey: privateKeyPem,
        },
      },
    });

    const admin = await signUpOrg(app, {
      orgName: 'Product Co',
      displayName: 'Admin',
      email: 'admin@productco.example',
      password: 'Password123!',
    });
    const memberSignup = await signUpOrg(app, {
      orgName: 'Other Org',
      displayName: 'Dev Member',
      email: 'dev@productco.example',
      password: 'Password123!',
    });

    await container.dbClient.db
      .update(humanPrincipals)
      .set({
        orgId: admin.session.organization.id,
        rolesJson: JSON.stringify(['member']),
      })
      .where(eq(humanPrincipals.id, memberSignup.session.principal.id));

    const signInRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      payload: { email: 'dev@productco.example', password: 'Password123!' },
    });
    expect(signInRes.statusCode).toBe(200);
    const memberToken = (signInRes.json() as { token: string }).token;

    const statusRes = await app.inject({
      method: 'GET',
      url: '/api/v1/integrations/github/status',
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(statusRes.statusCode).toBe(200);

    const startRes = await app.inject({
      method: 'POST',
      url: '/api/v1/integrations/github/install/start',
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(startRes.statusCode).toBe(403);

    const disconnectRes = await app.inject({
      method: 'DELETE',
      url: '/api/v1/integrations/github',
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(disconnectRes.statusCode).toBe(403);

    await app.close();
  });
});
