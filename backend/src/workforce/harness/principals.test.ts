import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { principalRecipeSchema, type PrincipalRecipe } from '../../contracts/principalRecipe';
import { LocalProcessSandboxExecutor } from '../../engine/sandbox/dockerSandbox';
import { deriveControlScenario } from '../roles/arbiter/controlDerivation';
import { runScenario } from '../roles/arbiter/arbiter';
import { createPrincipalAwareRedactor, PrincipalRegistry } from './principals';

const ENV = { JWT_SECRET: 'jwt-signing-secret-123', API_KEY: 'static-api-key-456', HMAC_KEY: 'hmac-key-789' };
const now = () => new Date('2026-11-30T00:00:00.000Z');
const recipe = (input: unknown): PrincipalRecipe => principalRecipeSchema.parse(input);

const loginRecipe = (name: string, user: string) =>
  recipe({
    name,
    description: `${user} via the app's own login`,
    steps: [
      { type: 'http', request: { method: 'POST', path: '/signup', body: { user } }, extract: { ignored: { from: 'body', path: '$.ok' } } },
      { type: 'http', request: { method: 'POST', path: '/login', body: { user } }, extract: { token: { from: 'body', path: '$.token' } } },
    ],
    headers: { Authorization: 'Bearer {{token}}' },
  });

describe('LLM-acquired principals (recipes)', () => {
  it('only reads the target env, and host-computed steps cannot use values the app returns', () => {
    const registry = new PrincipalRegistry(new Map(), ENV, now);
    expect(() =>
      registry.register(recipe({ name: 'a', description: 'x', steps: [{ type: 'env_header', var: 'k', envVar: 'HOME' }], headers: { 'X-Api-Key': '{{k}}' } })),
    ).toThrow(/HOME is not set in the target env file/);
    expect(() =>
      registry.register(
        recipe({
          name: 'b',
          description: 'x',
          steps: [
            { type: 'http', request: { method: 'POST', path: '/login' }, extract: { uid: { from: 'body', path: '$.id' } } },
            { type: 'jwt_mint', var: 't', secretEnv: 'JWT_SECRET', claims: { sub: '{{uid}}' } },
          ],
          headers: { Authorization: 'Bearer {{t}}' },
        }),
      ),
    ).toThrow(/exists only inside the sandbox/);
    expect(registry.size).toBe(0);
  });

  it('never lets a credential value reach agent-facing output: minted, static and signed values mask back to the placeholder', () => {
    const registry = new PrincipalRegistry(new Map(), ENV, now);
    registry.register(
      recipe({
        name: 'admin',
        description: 'minted admin token',
        steps: [
          { type: 'jwt_mint', var: 'jwt', secretEnv: 'JWT_SECRET', claims: { sub: 'u1', role: 'admin' } },
          { type: 'env_header', var: 'key', envVar: 'API_KEY' },
          { type: 'hmac_sign', var: 'sig', keyEnv: 'HMAC_KEY', message: '{{$method}}{{$path}}{{$body}}' },
        ],
        headers: { Authorization: 'Bearer {{jwt}}', 'X-Api-Key': '{{key}}', 'X-Signature': '{{sig}}' },
      }),
    );
    const { requests, setup } = registry.resolveRequests([
      { method: 'POST', path: '/admin/refund', headers: { Authorization: '{{principal:admin}}' }, body: { amount: 5 } },
    ]);
    expect(setup).toEqual([]);
    const headers = requests[0]!.headers!;
    const [h, p, sig] = headers.Authorization!.replace('Bearer ', '').split('.');
    expect(createHmac('sha256', ENV.JWT_SECRET).update(`${h}.${p}`).digest('base64url')).toBe(sig);
    expect(headers['X-Signature']).toBe(createHmac('sha256', ENV.HMAC_KEY).update('POST/admin/refund{"amount":5}').digest('hex'));

    const leaked = JSON.stringify({ echoed: headers, raw: Object.values(ENV) });
    const masked = JSON.stringify(registry.mask(leaked));
    const redacted = createPrincipalAwareRedactor([], registry).redact(leaked);
    for (const secret of [...Object.values(ENV), ...Object.values(headers)]) {
      expect(masked).not.toContain(secret);
      expect(redacted).not.toContain(secret);
    }
  });

  it('anonymous control strips a principal header whatever its name, before credentials exist', () => {
    const control = deriveControlScenario(
      { id: 'anon', description: 'drop credentials', derivation: 'anonymous_principal' },
      { id: 'x', description: 'x', requests: [{ method: 'GET', path: '/a', headers: { 'X-Merchant-Session': '{{principal:m}}', Accept: 'json' } }] },
    );
    expect(control.requests[0]!.headers).toEqual({ Accept: 'json' });
  });
});

describe('recipe replay inside the sandbox', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('acquires app-issued tokens on the same boot, before the clean measurement, and never returns them', async () => {
    const worktree = mkdtempSync(path.join(tmpdir(), 'antflow-recipe-'));
    dirs.push(worktree);
    const port = await freePort();
    // Tokens are random per boot: a token from any other instance would be rejected.
    writeFileSync(
      path.join(worktree, 'server.mjs'),
      `
      import http from 'node:http';
      import { randomUUID } from 'node:crypto';
      const users = new Set(); const tokens = new Map();
      const docs = { alice: { owner: 'alice' }, bob: { owner: 'bob' } };
      const json = (res, status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
      http.createServer((req, res) => {
        let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
          const url = new URL(req.url, 'http://x'); const body = raw ? JSON.parse(raw) : {};
          if (url.pathname === '/health') return json(res, 200, {});
          if (url.pathname === '/signup') { if (users.has(body.user)) return json(res, 409, { ok: false }); users.add(body.user); return json(res, 201, { ok: true }); }
          if (url.pathname === '/login') { if (!users.has(body.user)) return json(res, 401, {}); const t = randomUUID(); tokens.set(t, body.user); return json(res, 200, { token: t }); }
          const who = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
          if (!who) return json(res, 401, {});
          const m = /^\\/docs\\/(\\w+)$/.exec(url.pathname);
          if (m) return json(res, 200, { ...docs[m[1]], token: req.headers.authorization });
          json(res, 404, {});
        });
      }).listen(Number(process.env.PORT), '127.0.0.1');
      `,
    );
    const registry = new PrincipalRegistry(new Map(), {}, now);
    registry.register(loginRecipe('alice', 'alice'));
    const scenario = registry.resolveScenario({
      id: 'bola',
      description: 'alice reads bob',
      requests: [{ method: 'GET', path: '/docs/bob', headers: { Authorization: '{{principal:alice}}' } }],
    });
    const sandbox = new LocalProcessSandboxExecutor({ maxConcurrent: 1, timeoutMs: 30_000 });
    const result = await runScenario(sandbox, worktree, {
      requests: scenario.requests,
      ...(scenario.setup ? { setup: scenario.setup } : {}),
      impactCheck: { combinator: 'all', probes: [], responseProbes: [{ requestIndex: 0, jsonPath: '$.owner', op: 'eq', value: 'bob' }] },
      runtime: { startCommand: 'node server.mjs', healthUrl: `http://127.0.0.1:${port}/health` },
    });
    expect(result.setup).toEqual([
      { status: 201, extracted: ['__pr0_ignored'] },
      { status: 200, extracted: ['__pr0_token'] },
    ]);
    expect(result.impactBefore).toBe(false);
    expect(result.impactAfter).toBe(true);
    expect(result.responses[0]!.bodyPreview).toContain('[principal-credential]');
    expect(result.responses[0]!.bodyPreview).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  });
});

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => (address && typeof address === 'object' ? resolve(address.port) : reject(new Error('no port'))));
    });
    server.on('error', reject);
  });
}
