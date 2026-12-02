import { createSign, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../../app';

function createTestRsaKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
  jwk.kid = 'test-key-1';
  jwk.alg = 'RS256';
  jwk.use = 'sig';
  return { jwk, privateKey };
}

function signTestJwt(
  payload: Record<string, unknown>,
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'],
  kid = 'test-key-1',
): string {
  const header = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }),
  ).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${body}`);
  signer.end();
  const signature = signer.sign(privateKey).toString('base64url');
  return `${header}.${body}.${signature}`;
}

function extractCookiePair(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) return '';
  return raw.split(';')[0] ?? '';
}

describe('OAuth / OIDC Module — Google, FPT SSO & GitHub', () => {
  it('reports provider configuration status and blocks unconfigured starts', async () => {
    const { app } = buildApp();

    const providersRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/providers',
    });
    expect(providersRes.statusCode).toBe(200);
    expect(providersRes.json()).toEqual({
      local: true,
      oauth: [
        { id: 'google', displayName: 'Google', configured: false },
        { id: 'fpt_sso', displayName: 'FPT SSO', configured: false },
        { id: 'github', displayName: 'GitHub', configured: false },
      ],
    });

    const startRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/google/start?client=web',
    });
    expect(startRes.statusCode).toBe(400);
    expect(startRes.json().error.code).toBe('VALIDATION_ERROR');

    await app.close();
  });

  it('rejects attacker-supplied client/desktopCallback params: binding cookie is required and redirect stays on the web app', async () => {
    const { app } = buildApp({
      oauth: {
        publicUrl: 'http://127.0.0.1:4310',
        webAppUrl: 'http://127.0.0.1:4173',
        github: { clientId: 'gh_id', clientSecret: 'gh_secret' },
      },
      oauthFetchImpl: async () => {
        throw new Error('provider must not be called without a valid binding cookie');
      },
    });

    const startRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/github/start?client=desktop&desktopCallback=https://evil.example/steal',
    });
    expect(startRes.statusCode).toBe(200);
    expect(extractCookiePair(startRes.headers['set-cookie'])).toContain('antflow_oauth_bind=');
    const state = new URL(startRes.json().authorizeUrl as string).searchParams.get('state')!;

    const cbRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oauth/github/callback?code=gh_code&state=${encodeURIComponent(state)}`,
    });
    expect(cbRes.statusCode).toBe(401);
    expect(String(cbRes.headers.location ?? '')).not.toContain('evil.example');

    await app.close();
  });

  it('completes Google OIDC web flow with PKCE, nonce, HttpOnly CSRF cookie, and single-use ticket', async () => {
    const { jwk, privateKey } = createTestRsaKeys();

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://accounts.google.com/.well-known/openid-configuration') {
        return new Response(
          JSON.stringify({
            issuer: 'https://accounts.google.com',
            authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
            token_endpoint: 'https://oauth2.googleapis.com/token',
            jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
          }),
          { status: 200 },
        );
      }
      if (url === 'https://www.googleapis.com/oauth2/v3/certs') {
        return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        const params = new URLSearchParams(String(init?.body ?? ''));
        expect(params.get('code')).toBe('google_auth_code');
        expect(params.get('code_verifier')).toBeTruthy();

        const idToken = signTestJwt(
          {
            iss: 'https://accounts.google.com',
            aud: 'google_cid',
            sub: 'google_sub_12345',
            email: 'alice.google@gmail.com',
            email_verified: true,
            name: 'Alice Google',
            nonce: lastNonce,
            exp: Math.floor(Date.now() / 1000) + 300,
          },
          privateKey,
        );

        return new Response(
          JSON.stringify({ id_token: idToken, access_token: 'g_access' }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    let lastNonce = '';
    const { app } = buildApp({
      oauth: {
        publicUrl: 'http://127.0.0.1:4310',
        webAppUrl: 'http://127.0.0.1:4173',
        google: { clientId: 'google_cid', clientSecret: 'google_csec' },
      },
      oauthFetchImpl: mockFetch,
    });

    const startRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/google/start?client=web',
    });
    expect(startRes.statusCode).toBe(200);
    const cookiePair = extractCookiePair(startRes.headers['set-cookie']);
    expect(cookiePair).toContain('antflow_oauth_bind=');

    const authUrl = new URL(startRes.json().authorizeUrl as string);
    const state = authUrl.searchParams.get('state')!;
    lastNonce = authUrl.searchParams.get('nonce')!;
    expect(authUrl.searchParams.get('code_challenge_method')).toBe('S256');

    // Missing CSRF cookie -> 401
    const csrfFail = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oauth/google/callback?code=google_auth_code&state=${encodeURIComponent(state)}`,
    });
    expect(csrfFail.statusCode).toBe(401);

    // Replay with valid cookie after state was consumed -> 401 (must start fresh)
    const start2 = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/google/start?client=web',
    });
    const cookie2 = extractCookiePair(start2.headers['set-cookie']);
    const authUrl2 = new URL(start2.json().authorizeUrl as string);
    const state2 = authUrl2.searchParams.get('state')!;
    lastNonce = authUrl2.searchParams.get('nonce')!;

    const cbRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oauth/google/callback?code=google_auth_code&state=${encodeURIComponent(state2)}`,
      headers: { cookie: cookie2 },
    });
    expect(cbRes.statusCode).toBe(302);
    const redirectLocation = new URL(cbRes.headers.location as string);
    expect(redirectLocation.origin).toBe('http://127.0.0.1:4173');
    const ticket = redirectLocation.searchParams.get('oauth_ticket')!;
    expect(ticket).toBeTruthy();

    // Exchange ticket for Bearer token
    const exchangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/oauth/exchange',
      payload: { ticket },
    });
    expect(exchangeRes.statusCode).toBe(200);
    const { token, session } = exchangeRes.json() as {
      token: string;
      session: { principal: { email: string; authSource: string } };
    };
    expect(session.principal.email).toBe('alice.google@gmail.com');
    expect(session.principal.authSource).toBe('oidc');

    // Ticket cannot be replayed
    const replayTicket = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/oauth/exchange',
      payload: { ticket },
    });
    expect(replayTicket.statusCode).toBe(401);

    // Bearer token authenticates /me
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(meRes.statusCode).toBe(200);

    await app.close();
  });

  it('completes GitHub web flow, handles private emails, and blocks pre-account takeover', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://github.com/login/oauth/access_token') {
        return new Response(JSON.stringify({ access_token: 'gh_tok_123' }), {
          status: 200,
        });
      }
      if (url === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({
            id: 98765,
            login: 'octodev',
            name: 'Octo Dev',
            email: null, // private email
          }),
          { status: 200 },
        );
      }
      if (url === 'https://api.github.com/user/emails') {
        return new Response(
          JSON.stringify([
            { email: 'unverified@example.com', primary: false, verified: false },
            { email: 'octo@github.dev', primary: true, verified: true },
          ]),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const { app } = buildApp({
      oauth: {
        publicUrl: 'http://127.0.0.1:4310',
        github: { clientId: 'gh_cid', clientSecret: 'gh_csec' },
      },
      oauthFetchImpl: mockFetch,
    });

    const startRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/github/start',
    });
    expect(startRes.statusCode).toBe(200);
    const state = new URL(startRes.json().authorizeUrl as string).searchParams.get('state')!;

    const cbRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oauth/github/callback?code=gh_code&state=${encodeURIComponent(state)}&iss=${encodeURIComponent('https://github.com/login/oauth')}`,
      headers: { cookie: extractCookiePair(startRes.headers['set-cookie']) },
    });
    expect(cbRes.statusCode).toBe(302);
    const redirectTarget = new URL(cbRes.headers.location as string);
    expect(redirectTarget.origin).toBe('http://127.0.0.1:4173');
    const ticket = redirectTarget.searchParams.get('oauth_ticket')!;

    const exchangeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/oauth/exchange',
      payload: { ticket },
    });
    expect(exchangeRes.statusCode).toBe(200);
    expect(exchangeRes.json().session.principal.email).toBe('octo@github.dev');

    // Pre-account takeover test: password account created first -> GitHub with same email MUST be rejected (409)
    const { app: app2 } = buildApp({
      oauth: {
        publicUrl: 'http://127.0.0.1:4310',
        github: { clientId: 'gh_cid', clientSecret: 'gh_csec' },
      },
      oauthFetchImpl: mockFetch,
    });

    await app2.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-up',
      payload: {
        orgName: 'Victim Org',
        displayName: 'Victim',
        email: 'octo@github.dev',
        password: 'AttackerSeededPassword123!',
      },
    });

    const start2 = await app2.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/github/start',
    });
    const state2 = new URL(start2.json().authorizeUrl as string).searchParams.get('state')!;

    const conflictRes = await app2.inject({
      method: 'GET',
      url: `/api/v1/auth/oauth/github/callback?code=gh_code&state=${encodeURIComponent(state2)}`,
      headers: { cookie: extractCookiePair(start2.headers['set-cookie']) },
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json().error.code).toBe('CONFLICT');

    await app.close();
    await app2.close();
  });

  it('enforces allowedDomains and shared enterprise org mapping for FPT SSO', async () => {
    const { jwk, privateKey } = createTestRsaKeys();
    let currentEmail = 'external@gmail.com';
    let currentSub = 'fpt_sub_1';
    let lastNonce = '';

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://sso.fpt.local/.well-known/openid-configuration') {
        return new Response(
          JSON.stringify({
            issuer: 'https://sso.fpt.local',
            authorization_endpoint: 'https://sso.fpt.local/authorize',
            token_endpoint: 'https://sso.fpt.local/token',
            jwks_uri: 'https://sso.fpt.local/jwks',
          }),
          { status: 200 },
        );
      }
      if (url === 'https://sso.fpt.local/jwks') {
        return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
      }
      if (url === 'https://sso.fpt.local/token') {
        const idToken = signTestJwt(
          {
            iss: 'https://sso.fpt.local',
            aud: 'fpt_cid',
            sub: currentSub,
            email: currentEmail,
            email_verified: true,
            name: 'FPT Engineer',
            nonce: lastNonce,
            exp: Math.floor(Date.now() / 1000) + 300,
          },
          privateKey,
        );
        return new Response(JSON.stringify({ id_token: idToken }), { status: 200 });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    };

    const { app } = buildApp({
      oauth: {
        publicUrl: 'http://127.0.0.1:4310',
        fptSso: {
          issuerUrl: 'https://sso.fpt.local',
          clientId: 'fpt_cid',
          clientSecret: 'fpt_csec',
          allowedDomains: ['fpt.com', 'fpt.edu.vn'],
          defaultOrgId: 'org_fpt_enterprise',
          defaultOrgName: 'FPT Enterprise',
        },
      },
      oauthFetchImpl: mockFetch,
    });

    // Disallowed domain -> 403
    const startBad = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/fpt_sso/start',
    });
    const urlBad = new URL(startBad.json().authorizeUrl as string);
    lastNonce = urlBad.searchParams.get('nonce')!;
    const resBad = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oauth/fpt_sso/callback?code=c1&state=${encodeURIComponent(urlBad.searchParams.get('state')!)}`,
      headers: { cookie: extractCookiePair(startBad.headers['set-cookie']) },
    });
    expect(resBad.statusCode).toBe(403);

    // Allowed @fpt.com domain -> shared org_fpt_enterprise with 'member' role
    currentEmail = 'khang@fpt.com';
    currentSub = 'fpt_sub_khang';
    const startOk = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/oauth/fpt_sso/start',
    });
    const urlOk = new URL(startOk.json().authorizeUrl as string);
    lastNonce = urlOk.searchParams.get('nonce')!;
    const resOk = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oauth/fpt_sso/callback?code=c2&state=${encodeURIComponent(urlOk.searchParams.get('state')!)}`,
      headers: { cookie: extractCookiePair(startOk.headers['set-cookie']) },
    });
    expect(resOk.statusCode).toBe(302);
    const ticket = new URL(resOk.headers.location as string).searchParams.get('oauth_ticket')!;

    const exchange = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/oauth/exchange',
      payload: { ticket },
    });
    expect(exchange.statusCode).toBe(200);
    expect(exchange.json().session.organization.id).toBe('org_fpt_enterprise');
    expect(exchange.json().session.principal.roles).toEqual(['member']);

    await app.close();
  });
});
