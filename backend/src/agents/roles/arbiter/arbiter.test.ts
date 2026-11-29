import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError, ValidationError } from '../../../core/errors';
import type { ImpactCheckSpec, VariantRequest } from '../../../engine/contracts/incident';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor, SandboxRunOptions, SandboxRunResult } from '../../../engine/sandbox/dockerSandbox';
import { LocalProcessSandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import {
  assertSpecMatchesFrozenOracle,
  canonicalizeImpactCheck,
  evaluateWithFrozenOracle,
  freezeImpactOracle,
  hashImpactCheck,
  probeSandboxHttp,
  reviewImpactCheck,
  reviewVariantScenario,
  runScenario,
  scenarioFitsImpactCheck,
} from './arbiter';

const RESULT_MARKER = 'ANTFLOW_SCENARIO_RESULT:';
const NOW = '2026-11-22T10:00:00.000Z';

const spec = {
  combinator: 'all',
  probes: [{ method: 'GET', path: '/debug/state', jsonPath: '$.polluted', op: 'eq', value: true }],
};

// Same spec, every object key in a different order.
const specShuffled = {
  probes: [{ value: true, op: 'eq', jsonPath: '$.polluted', path: '/debug/state', method: 'GET' }],
  combinator: 'all',
};

describe('I-5 — Frozen Impact Oracle', () => {
  const tempDirs: string[] = [];
  const tempDir = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-arbiter-'));
    tempDirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) rmSync(dir, { recursive: true, force: true });
  });

  function frozen() {
    return freezeImpactOracle({ findingId: 'f1', spec, clean: false, exploited: true, nowIso: NOW });
  }

  it('hashes the canonical spec identically regardless of key order', () => {
    expect(canonicalizeImpactCheck(spec)).toBe(canonicalizeImpactCheck(specShuffled));
    expect(hashImpactCheck(spec)).toBe(hashImpactCheck(specShuffled));
    expect(hashImpactCheck(spec)).toMatch(/^[a-f0-9]{64}$/);
    // the default combinator is part of the canonical form, so omitting it cannot fork the hash
    const { combinator: _omitted, ...withoutCombinator } = spec;
    expect(hashImpactCheck(withoutCombinator)).toBe(hashImpactCheck(spec));
    expect(hashImpactCheck({ ...spec, combinator: 'any' })).not.toBe(hashImpactCheck(spec));
  });

  it('freezes only when the check is false on the clean app and true after the exploit', () => {
    const oracle = frozen();
    expect(oracle.scriptSha256).toBe(hashImpactCheck(spec));
    expect(oracle.cleanResult).toBe(false);
    expect(oracle.exploitedResult).toBe(true);

    for (const [clean, exploited] of [
      [true, true],
      [false, false],
      [true, false],
    ] as const) {
      expect(() =>
        freezeImpactOracle({ findingId: 'f1', spec, clean, exploited, nowIso: NOW }),
      ).toThrow(ValidationError);
    }
  });

  it('rejects non-GET probes and anything that is not a path on the sandboxed app', () => {
    expect(reviewImpactCheck(spec).ok).toBe(true);

    const probe = spec.probes[0]!;
    const bad: unknown[] = [
      { ...spec, probes: [{ ...probe, method: 'POST' }] },
      { ...spec, probes: [{ ...probe, method: 'DELETE' }] },
      { ...spec, probes: [{ ...probe, path: 'http://evil.example/state' }] },
      { ...spec, probes: [{ ...probe, path: 'https://evil.example/state' }] },
      { ...spec, probes: [{ ...probe, path: '//evil.example/state' }] },
      { ...spec, probes: [{ ...probe, path: '/a/../../etc/passwd' }] },
      { ...spec, probes: [{ ...probe, path: '/a\\b' }] },
      { ...spec, probes: [{ ...probe, jsonPath: '$..polluted' }] },
      { probes: [], combinator: 'all' },
    ];
    for (const candidate of bad) {
      expect(reviewImpactCheck(candidate).ok).toBe(false);
      expect(() => canonicalizeImpactCheck(candidate)).toThrow(ValidationError);
      expect(() =>
        freezeImpactOracle({ findingId: 'f1', spec: candidate, clean: false, exploited: true, nowIso: NOW }),
      ).toThrow(ValidationError);
    }
  });

  it('refuses a different check, and a tampered oracle, before anything runs', async () => {
    const oracle = frozen();
    expect(assertSpecMatchesFrozenOracle(oracle, specShuffled).probes).toHaveLength(1);

    const weaker = { ...spec, probes: [{ ...spec.probes[0]!, value: 'never' }] };
    expect(() => assertSpecMatchesFrozenOracle(oracle, weaker)).toThrow(ForbiddenError);

    const tampered = { ...oracle, script: canonicalizeImpactCheck(weaker) };
    expect(() => assertSpecMatchesFrozenOracle(tampered, weaker)).toThrow(ForbiddenError);

    let sandboxCalls = 0;
    const sandbox: SandboxExecutor = {
      async checkHealth() {
        return { status: 'ok' };
      },
      async run() {
        sandboxCalls += 1;
        throw new Error('must not run');
      },
    };
    await expect(
      evaluateWithFrozenOracle({
        oracle,
        spec: weaker,
        requests: [{ method: 'GET', path: '/x' }],
        runtime: { startCommand: 'node server.js' },
        sandbox,
        worktreePath: tempDir(),
      }),
    ).rejects.toThrow(ForbiddenError);
    expect(sandboxCalls).toBe(0);
  });

  it('copies the runner into .antflow for the run, parses its result and cleans up', async () => {
    const worktree = tempDir();
    let seen: SandboxRunOptions | undefined;
    let runnerExistedDuringRun = false;
    const sandbox: SandboxExecutor = {
      async checkHealth() {
        return { status: 'ok' };
      },
      async run(options): Promise<SandboxRunResult> {
        seen = options;
        runnerExistedDuringRun = existsSync(path.join(worktree, options.command[1]!));
        const payload = {
          ok: true,
          impactBefore: false,
          impactAfter: true,
          responses: [{ index: 0, status: 200, bodyPreview: 'ok' }],
        };
        return {
          exitCode: 0,
          stdout: `app noise\n${RESULT_MARKER}${JSON.stringify(payload)}\n`,
          stderr: '',
          timedOut: false,
          durationMs: 1,
          isolated: true,
        };
      },
    };

    const result = await runScenario(sandbox, worktree, {
      requests: [{ method: 'POST', path: '/prefs', body: { a: 1 } }],
      impactCheck: spec,
      runtime: { startCommand: 'node server.js', healthUrl: 'http://127.0.0.1:4010/health' },
    });

    expect(result).toMatchObject({ impactBefore: false, impactAfter: true });
    expect(seen?.command[0]).toBe('node');
    expect(seen?.hostWorkdir).toBe(worktree);
    expect(runnerExistedDuringRun).toBe(true);
    expect(existsSync(path.join(worktree, '.antflow'))).toBe(false);
  });

  it('fails closed on a missing, failed or off-box scenario', async () => {
    const worktree = tempDir();
    const sandboxReturning = (stdout: string, exitCode: number | null = 0): SandboxExecutor => ({
      async checkHealth() {
        return { status: 'ok' };
      },
      async run() {
        return { exitCode, stdout, stderr: '', timedOut: false, durationMs: 1, isolated: true };
      },
    });
    const verdict = (impactAfter: boolean) =>
      `${RESULT_MARKER}${JSON.stringify({ ok: true, impactBefore: false, impactAfter, responses: [] })}`;
    const base = {
      requests: [{ method: 'GET' as const, path: '/x' }],
      impactCheck: spec,
      runtime: { startCommand: 'node server.js' },
    };

    await expect(runScenario(sandboxReturning('nothing'), worktree, base)).rejects.toThrow(/no result/);
    await expect(
      runScenario(sandboxReturning(`${RESULT_MARKER}${JSON.stringify({ ok: false, error: 'boot_failed' })}`), worktree, base),
    ).rejects.toThrow(/boot_failed/);
    await expect(
      runScenario(sandboxReturning(`${RESULT_MARKER}{"ok":true}`), worktree, base),
    ).rejects.toThrow(/validation/);
    // A verdict forged by the booted app next to the runner's real one is never trusted,
    // nor is a lone marker from a runner that was killed instead of exiting cleanly.
    await expect(
      runScenario(sandboxReturning(`${verdict(false)}\n${verdict(true)}\n`), worktree, base),
    ).rejects.toThrow(/forged/);
    await expect(runScenario(sandboxReturning(`${verdict(false)}\n`, 137), worktree, base)).rejects.toThrow(
      /abnormally/,
    );
    await expect(runScenario(sandboxReturning(`${verdict(false)}\n`, null), worktree, base)).rejects.toThrow(
      /abnormally/,
    );
    await expect(
      runScenario(sandboxReturning(''), worktree, {
        ...base,
        runtime: { startCommand: 'node server.js', healthUrl: 'http://evil.example:80/health' },
      }),
    ).rejects.toThrow(/loopback/);
    await expect(
      runScenario(sandboxReturning(''), worktree, {
        ...base,
        requests: [{ method: 'GET' as const, path: '//evil.example/x' }],
      }),
    ).rejects.toThrow(ValidationError);
    expect(readdirSync(worktree)).toEqual([]);
  });

  it('boots a real app via the runner and sees the impact flip only after the exploit', async () => {
    const worktree = tempDir();
    const port = await freePort();
    writeFileSync(
      path.join(worktree, 'server.mjs'),
      `
      import http from 'node:http';
      const state = {};
      http.createServer((req, res) => {
        if (req.url === '/health') { res.end('ok'); return; }
        if (req.url === '/debug/state') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ polluted: state.polluted === true })); return; }
        if (req.method === 'POST' && req.url === '/prefs') {
          let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => { state.polluted = JSON.parse(raw).trigger === 'pollute'; res.end('done'); });
          return;
        }
        res.statusCode = 404; res.end('nope');
      }).listen(Number(process.env.PORT), '127.0.0.1');
      `,
    );
    const sandbox = new LocalProcessSandboxExecutor({ maxConcurrent: 1, timeoutMs: 30_000 });
    const runtime = { startCommand: 'node server.mjs', healthUrl: `http://127.0.0.1:${port}/health` };

    const exploit = await runScenario(sandbox, worktree, {
      requests: [{ method: 'POST', path: '/prefs', body: { trigger: 'pollute' } }],
      impactCheck: spec,
      runtime,
    });
    expect(exploit.impactBefore).toBe(false);
    expect(exploit.impactAfter).toBe(true);
    expect(exploit.responses[0]).toMatchObject({ status: 200, bodyPreview: 'done' });

    const oracle = freezeImpactOracle({
      findingId: 'f1',
      spec,
      clean: exploit.impactBefore,
      exploited: exploit.impactAfter,
      nowIso: NOW,
    });
    const benign = await evaluateWithFrozenOracle({
      oracle,
      spec: specShuffled,
      requests: [{ method: 'POST', path: '/prefs', body: { trigger: 'harmless' } }],
      runtime,
      sandbox,
      worktreePath: worktree,
    });
    expect(benign.exploited).toBe(false);
  });
});

describe('I-2 — parallel requests and response probes', () => {
  const tempDirs: string[] = [];
  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) rmSync(dir, { recursive: true, force: true });
  });

  // One app, two builds: PATCHED=1 reserves the balance synchronously and checks account ownership.
  async function app(patched: boolean) {
    const worktree = mkdtempSync(path.join(tmpdir(), 'antflow-i2-'));
    tempDirs.push(worktree);
    const port = await freePort();
    writeFileSync(
      path.join(worktree, 'server.mjs'),
      `
      import http from 'node:http';
      const PATCHED = ${patched ? 'true' : 'false'};
      let balance = 100;
      const accounts = { '1': { owner: 'alice', iban: 'VN-1' }, '2': { owner: 'bob', iban: 'VN-2' } };
      const json = (res, status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
      http.createServer((req, res) => {
        if (req.url === '/health') { res.end('ok'); return; }
        if (req.method === 'POST' && req.url === '/withdraw') {
          let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => {
            const amount = JSON.parse(raw).amount;
            if (balance < amount) { json(res, 409, { error: 'insufficient' }); return; }
            if (PATCHED) balance -= amount;
            // Simulated async ledger write: the unpatched build debits only after it.
            setTimeout(() => { if (!PATCHED) balance -= amount; json(res, 200, { ok: true }); }, 50);
          });
          return;
        }
        if (req.method === 'GET' && req.url?.startsWith('/accounts/')) {
          const account = accounts[req.url.slice('/accounts/'.length)];
          if (!account) { json(res, 404, {}); return; }
          if (PATCHED && account.owner !== req.headers['x-user']) { json(res, 403, { error: 'forbidden' }); return; }
          json(res, 200, account);
          return;
        }
        res.statusCode = 404; res.end('nope');
      }).listen(Number(process.env.PORT), '127.0.0.1');
      `,
    );
    return { worktree, runtime: { startCommand: 'node server.mjs', healthUrl: `http://127.0.0.1:${port}/health` } };
  }

  const sandbox = new LocalProcessSandboxExecutor({ maxConcurrent: 1, timeoutMs: 30_000 });
  const raceCheck: ImpactCheckSpec = { combinator: 'all', probes: [], responseProbes: [{ requestIndex: 0, status: 200, minMatches: 2 }] };
  const raceRequests: VariantRequest[] = [{ method: 'POST', path: '/withdraw', body: { amount: 100 }, concurrency: 2 }];
  const bolaCheck: ImpactCheckSpec = {
    combinator: 'all',
    probes: [],
    responseProbes: [{ requestIndex: 0, status: 200, jsonPath: '$.owner', op: 'eq', value: 'bob' }],
  };
  const bolaRequests: VariantRequest[] = [{ method: 'GET', path: '/accounts/2', headers: { 'x-user': 'alice' } }];

  it('concurrency: 2 fires both withdrawals in parallel and reproduces the double-200 race only when unpatched', async () => {
    const unpatched = await app(false);
    const raced = await runScenario(sandbox, unpatched.worktree, { requests: raceRequests, impactCheck: raceCheck, runtime: unpatched.runtime });
    expect(raced.impactBefore).toBe(false);
    expect(raced.impactAfter).toBe(true);
    expect(raced.responses.map((r) => [r.index, r.copy, r.status])).toEqual([
      [0, 0, 200],
      [0, 1, 200],
    ]);

    const patched = await app(true);
    const held = await runScenario(sandbox, patched.worktree, { requests: raceRequests, impactCheck: raceCheck, runtime: patched.runtime });
    expect(held.impactBefore).toBe(false);
    expect(held.impactAfter).toBe(false);
    expect(held.responses.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('response probes flip false -> true on an unpatched BOLA read and stay false when patched', async () => {
    const unpatched = await app(false);
    const leaked = await runScenario(sandbox, unpatched.worktree, { requests: bolaRequests, impactCheck: bolaCheck, runtime: unpatched.runtime });
    expect([leaked.impactBefore, leaked.impactAfter]).toEqual([false, true]);

    const patched = await app(true);
    const held = await runScenario(sandbox, patched.worktree, { requests: bolaRequests, impactCheck: bolaCheck, runtime: patched.runtime });
    expect([held.impactBefore, held.impactAfter]).toEqual([false, false]);
    expect(held.responses[0]).toMatchObject({ status: 403 });
  });

  it('fails closed on a scenario that cannot satisfy the response probes, before anything runs', async () => {
    expect(scenarioFitsImpactCheck(raceCheck, { requests: raceRequests })).toBe(true);
    expect(scenarioFitsImpactCheck(raceCheck, { requests: [{ method: 'POST', path: '/withdraw' }] })).toBe(false);
    expect(scenarioFitsImpactCheck(bolaCheck, { requests: [] })).toBe(false);
    expect(scenarioFitsImpactCheck({}, { requests: [] })).toBe(true);

    const worktree = mkdtempSync(path.join(tmpdir(), 'antflow-i2-'));
    tempDirs.push(worktree);
    const runtime = { startCommand: 'node server.mjs', healthUrl: 'http://127.0.0.1:1/health' };
    await expect(
      runScenario(sandbox, worktree, { requests: [{ method: 'POST', path: '/withdraw', body: { amount: 1 } }], impactCheck: raceCheck, runtime }),
    ).rejects.toThrow(ValidationError);
    await expect(runScenario(sandbox, worktree, { requests: raceRequests, impactCheck: { probes: [] }, runtime })).rejects.toThrow(
      ValidationError,
    );
    expect(readdirSync(worktree)).toEqual([]);
  });

  it('leaves the canonical hash of a probe-only oracle unchanged', () => {
    expect(canonicalizeImpactCheck(spec)).not.toContain('responseProbes');
    expect(hashImpactCheck(spec)).toBe(hashImpactCheck({ ...spec }));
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

describe('REQ-007 / REQ-008 / REQ-009 — Contracts v2, scenarioRunner v2, and probeSandboxHttp', () => {
  const tempDirs: string[] = [];
  const tempDir = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-arbiter-v2-'));
    tempDirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) rmSync(dir, { recursive: true, force: true });
  });

  it('REQ_007_accepts_extract_and_parallelGroup_on_variantRequest_and_enforces_bounds', () => {
    const valid = reviewVariantScenario({
      id: 'v2-extract-race',
      description: 'Extract auth token and run parallel group',
      requests: [
        {
          method: 'POST',
          path: '/login',
          extract: {
            token: { from: 'body', path: '$.accessToken' },
            loc: { from: 'header', path: 'location' },
            code: { from: 'status' },
          },
          parallelGroup: 'race-batch-1',
        },
      ],
    });
    expect(valid.ok).toBe(true);

    const tooManyKeys = Object.fromEntries(
      Array.from({ length: 11 }, (_, idx) => [`v_${idx}`, { from: 'status' as const }]),
    );
    const badScenarios: unknown[] = [
      {
        id: 'bad-var-dash',
        description: 'Invalid extract var name',
        requests: [{ method: 'GET', path: '/a', extract: { 'bad-var': { from: 'status' } } }],
      },
      {
        id: 'bad-var-digit',
        description: 'Leading digit extract var name',
        requests: [{ method: 'GET', path: '/a', extract: { '1bad': { from: 'status' } } }],
      },
      {
        id: 'bad-var-long',
        description: 'Overlong extract var name',
        requests: [{ method: 'GET', path: '/a', extract: { ['a'.repeat(42)]: { from: 'status' } } }],
      },
      {
        id: 'too-many-extract',
        description: 'More than 10 extract keys',
        requests: [{ method: 'GET', path: '/a', extract: tooManyKeys }],
      },
      {
        id: 'long-parallel-group',
        description: 'Overlong parallelGroup',
        requests: [{ method: 'GET', path: '/a', parallelGroup: 'g'.repeat(61) }],
      },
    ];
    for (const bad of badScenarios) {
      expect(reviewVariantScenario(bad).ok).toBe(false);
    }
  });

  it('REQ_007_accepts_header_and_maxDurationMs_on_responseProbe_and_enforces_bounds', () => {
    const headerOnly = reviewImpactCheck({
      combinator: 'all',
      probes: [],
      responseProbes: [{ requestIndex: 0, header: 'location', op: 'contains', value: 'https://evil.example' }],
    });
    expect(headerOnly.ok).toBe(true);

    const durationOnly = reviewImpactCheck({
      combinator: 'all',
      probes: [],
      responseProbes: [{ requestIndex: 0, maxDurationMs: 250 }],
    });
    expect(durationOnly.ok).toBe(true);

    const invalidProbes: unknown[] = [
      { combinator: 'all', probes: [], responseProbes: [{ requestIndex: 0, header: 'Location', op: 'contains', value: 'x' }] },
      { combinator: 'all', probes: [], responseProbes: [{ requestIndex: 0, header: 'h'.repeat(101), op: 'eq', value: 'x' }] },
      { combinator: 'all', probes: [], responseProbes: [{ requestIndex: 0, header: 'location' }] },
      { combinator: 'all', probes: [], responseProbes: [{ requestIndex: 0, maxDurationMs: 0 }] },
      { combinator: 'all', probes: [], responseProbes: [{ requestIndex: 0, maxDurationMs: 30_001 }] },
    ];
    for (const bad of invalidProbes) {
      expect(reviewImpactCheck(bad).ok).toBe(false);
    }
  });

  it('REQ_007_preserves_bit_identical_canonical_hash_for_existing_specs', () => {
    const expectedCanonical =
      '{"combinator":"all","probes":[{"jsonPath":"$.polluted","method":"GET","op":"eq","path":"/debug/state","value":true}]}';
    const expectedHash = createHash('sha256').update(expectedCanonical, 'utf-8').digest('hex');

    expect(canonicalizeImpactCheck(spec)).toBe(expectedCanonical);
    expect(hashImpactCheck(spec)).toBe(expectedHash);

    const legacyResponseProbeSpec = {
      combinator: 'all' as const,
      probes: [],
      responseProbes: [{ requestIndex: 0, status: 200, minMatches: 2 }],
    };
    expect(canonicalizeImpactCheck(legacyResponseProbeSpec)).not.toContain('header');
    expect(canonicalizeImpactCheck(legacyResponseProbeSpec)).not.toContain('maxDurationMs');
  });

  it('REQ_008_extracts_body_header_status_vars_interpolates_requests_and_rechecks_safe_path', async () => {
    const worktree = tempDir();
    const port = await freePort();
    writeFileSync(
      path.join(worktree, 'server.mjs'),
      `
      import http from 'node:http';
      let forbiddenHits = 0;
      http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (url.pathname === '/health') { res.end('ok'); return; }
        if (req.method === 'POST' && url.pathname === '/login') {
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.setHeader('x-session', 'sess-99');
          res.end(
            JSON.stringify({
              token: 'tok-42',
              evilPath: '/evil.example/steal',
              travPath: '../secret',
              spacePath: 'has space',
              queryPath: '1?admin=1',
              fragPath: '1#frag',
            }),
          );
          return;
        }
        if (req.method === 'POST' && url.pathname === '/echo') {
          let raw = '';
          req.on('data', (c) => (raw += c));
          req.on('end', () => {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({
              tok: url.searchParams.get('tok'),
              envLeak: url.searchParams.get('env'),
              sess: req.headers['x-sess'] ?? null,
              body: raw ? JSON.parse(raw) : null,
              forbiddenHits,
            }));
          });
          return;
        }
        if (url.pathname.includes('steal') || url.pathname.includes('secret')) {
          forbiddenHits += 1;
        }
        res.statusCode = 404;
        res.end('nope');
      }).listen(Number(process.env.PORT), '127.0.0.1');
      `,
    );
    const sandbox = new LocalProcessSandboxExecutor({ maxConcurrent: 1, timeoutMs: 30_000 });
    const runtime = { startCommand: 'node server.mjs', healthUrl: `http://127.0.0.1:${port}/health` };

    const interpolated = await runScenario(sandbox, worktree, {
      requests: [
        {
          method: 'POST',
          path: '/login',
          extract: {
            tok: { from: 'body', path: '$.token' },
            sess: { from: 'header', path: 'x-session' },
            code: { from: 'status' },
          },
        },
        {
          method: 'POST',
          path: '/echo',
          query: { tok: '{{tok}}', env: '{{PATH}}' },
          headers: { 'x-sess': '{{sess}}' },
          body: { statusSeen: '{{code}}' },
        },
      ],
      impactCheck: {
        combinator: 'all',
        probes: [],
        responseProbes: [
          { requestIndex: 1, status: 200, jsonPath: '$.tok', op: 'eq', value: 'tok-42' },
          { requestIndex: 1, status: 200, jsonPath: '$.sess', op: 'eq', value: 'sess-99' },
        ],
      },
      runtime,
    });

    expect(interpolated.impactBefore).toBe(false);
    expect(interpolated.impactAfter).toBe(true);
    expect(interpolated.healthAliveAfter).toBe(true);
    expect(interpolated.responses[1]?.bodyPreview).toContain('tok-42');
    expect(interpolated.responses[1]?.bodyPreview).toContain('sess-99');
    expect(interpolated.responses[1]?.bodyPreview).toContain('{{PATH}}');

    const pathInjected = await runScenario(sandbox, worktree, {
      requests: [
        {
          method: 'POST',
          path: '/login',
          extract: {
            evil: { from: 'body', path: '$.evilPath' },
            trav: { from: 'body', path: '$.travPath' },
            space: { from: 'body', path: '$.spacePath' },
          },
        },
        { method: 'GET', path: '/{{evil}}' },
        { method: 'GET', path: '/api/{{trav}}' },
        { method: 'GET', path: '/api/{{space}}' },
      ],
      impactCheck: {
        combinator: 'all',
        probes: [],
        responseProbes: [{ requestIndex: 0, status: 200 }],
      },
      runtime,
    });

    expect(pathInjected.responses[1]).toMatchObject({ status: null, error: 'rejected_path' });
    expect(pathInjected.responses[2]).toMatchObject({ status: null, error: 'rejected_path' });
    expect(pathInjected.responses[3]).toMatchObject({ status: null, error: 'rejected_path' });

    const queryAndHeaderInjected = await runScenario(sandbox, worktree, {
      requests: [
        {
          method: 'POST',
          path: '/login',
          extract: {
            qmark: { from: 'body', path: '$.queryPath' },
            frag: { from: 'body', path: '$.fragPath' },
          },
        },
        { method: 'GET', path: '/api/{{qmark}}/pay' },
        { method: 'GET', path: '/api/{{frag}}/pay' },
        { method: 'GET', path: '/redirect', headers: { 'x-crlf': 'bad\r\nheader' } },
      ],
      impactCheck: {
        combinator: 'all',
        probes: [],
        responseProbes: [{ requestIndex: 0, status: 200 }],
      },
      runtime,
    });
    expect(queryAndHeaderInjected.responses[1]).toMatchObject({ status: null, error: 'rejected_path' });
    expect(queryAndHeaderInjected.responses[2]).toMatchObject({ status: null, error: 'rejected_path' });
    expect(queryAndHeaderInjected.responses[3]).toMatchObject({ status: null, error: 'invalid_header' });
  });

  it('REQ_008_returns_lowercase_headers_durationMs_and_evaluates_header_and_maxDurationMs_probes', async () => {
    const worktree = tempDir();
    const port = await freePort();
    writeFileSync(
      path.join(worktree, 'server.mjs'),
      `
      import http from 'node:http';
      http.createServer((req, res) => {
        if (req.url === '/health') { res.end('ok'); return; }
        if (req.url === '/redirect') {
          res.statusCode = 302;
          res.setHeader('Location', 'https://evil.example/cb');
          res.setHeader('X-Custom-Tag', 'Redirected');
          res.end();
          return;
        }
        if (req.url === '/slow') {
          setTimeout(() => { res.statusCode = 200; res.end('slow'); }, 120);
          return;
        }
        res.statusCode = 404;
        res.end('nope');
      }).listen(Number(process.env.PORT), '127.0.0.1');
      `,
    );
    const sandbox = new LocalProcessSandboxExecutor({ maxConcurrent: 1, timeoutMs: 30_000 });
    const runtime = { startCommand: 'node server.mjs', healthUrl: `http://127.0.0.1:${port}/health` };

    const redirectResult = await runScenario(sandbox, worktree, {
      requests: [{ method: 'GET', path: '/redirect' }],
      impactCheck: {
        combinator: 'all',
        probes: [],
        responseProbes: [{ requestIndex: 0, header: 'location', op: 'contains', value: 'evil.example' }],
      },
      runtime,
    });

    expect(redirectResult.impactBefore).toBe(false);
    expect(redirectResult.impactAfter).toBe(true);
    expect(redirectResult.responses[0]?.headers?.['location']).toBe('https://evil.example/cb');
    expect(redirectResult.responses[0]?.headers?.['x-custom-tag']).toBe('Redirected');
    expect(typeof redirectResult.responses[0]?.durationMs).toBe('number');
    expect(redirectResult.responses[0]!.durationMs!).toBeGreaterThanOrEqual(0);

    const latencyOk = await runScenario(sandbox, worktree, {
      requests: [{ method: 'GET', path: '/redirect' }],
      impactCheck: {
        combinator: 'all',
        probes: [],
        responseProbes: [{ requestIndex: 0, maxDurationMs: 2000 }],
      },
      runtime,
    });
    expect(latencyOk.impactAfter).toBe(true);

    const latencyExceeded = await runScenario(sandbox, worktree, {
      requests: [{ method: 'GET', path: '/slow' }],
      impactCheck: {
        combinator: 'all',
        probes: [],
        responseProbes: [{ requestIndex: 0, maxDurationMs: 50 }],
      },
      runtime,
    });
    expect(latencyExceeded.impactAfter).toBe(false);
  });

  it('REQ_008_executes_parallelGroup_requests_concurrently_and_checks_healthAliveAfter', async () => {
    const worktree = tempDir();
    const port = await freePort();
    writeFileSync(
      path.join(worktree, 'server.mjs'),
      `
      import http from 'node:http';
      const waiters = [];
      http.createServer((req, res) => {
        if (req.url === '/health') { res.end('ok'); return; }
        if (req.url === '/crash') { res.end('bye', () => process.exit(1)); return; }
        if (req.url === '/barrier-a' || req.url === '/barrier-b') {
          waiters.push(res);
          if (waiters.length === 2) {
            for (const r of waiters.splice(0, 2)) { r.statusCode = 200; r.end('concurrent'); }
          } else {
            setTimeout(() => {
              const idx = waiters.indexOf(res);
              if (idx >= 0) { waiters.splice(idx, 1); res.statusCode = 504; res.end('sequential-timeout'); }
            }, 400);
          }
          return;
        }
        res.statusCode = 404;
        res.end('nope');
      }).listen(Number(process.env.PORT), '127.0.0.1');
      `,
    );
    const sandbox = new LocalProcessSandboxExecutor({ maxConcurrent: 1, timeoutMs: 30_000 });
    const runtime = { startCommand: 'node server.mjs', healthUrl: `http://127.0.0.1:${port}/health` };

    const parallel = await runScenario(sandbox, worktree, {
      requests: [
        { method: 'POST', path: '/barrier-a', parallelGroup: 'race-grp-1' },
        { method: 'POST', path: '/barrier-b', parallelGroup: 'race-grp-1' },
      ],
      impactCheck: {
        combinator: 'all',
        probes: [],
        responseProbes: [
          { requestIndex: 0, status: 200 },
          { requestIndex: 1, status: 200 },
        ],
      },
      runtime,
    });
    expect(parallel.impactAfter).toBe(true);
    expect(parallel.responses.map((r) => [r.index, r.status])).toEqual([
      [0, 200],
      [1, 200],
    ]);
    expect(parallel.healthAliveAfter).toBe(true);

    const crashed = await runScenario(sandbox, worktree, {
      requests: [{ method: 'GET', path: '/crash' }],
      impactCheck: {
        combinator: 'all',
        probes: [],
        responseProbes: [{ requestIndex: 0, status: 200 }],
      },
      runtime,
    });
    expect(crashed.healthAliveAfter).toBe(false);
  });

  it('REQ_009_probeSandboxHttp_runs_probe_mode_and_redacts_secrets_without_oracle', async () => {
    const worktree = tempDir();
    const port = await freePort();
    const secret = 'SANDBOX_SECRET_123456';
    writeFileSync(
      path.join(worktree, 'server.mjs'),
      `
      import http from 'node:http';
      http.createServer((req, res) => {
        if (req.url === '/health') { res.end('ok'); return; }
        if (req.url === '/probe') {
          res.statusCode = 200;
          res.setHeader('content-type', 'application/json');
          res.setHeader('x-secret-echo', '${secret}');
          res.end(JSON.stringify({ ok: true, leaked: '${secret}' }));
          return;
        }
        res.statusCode = 404;
        res.end('nope');
      }).listen(Number(process.env.PORT), '127.0.0.1');
      `,
    );
    const sandbox = new LocalProcessSandboxExecutor({ maxConcurrent: 1, timeoutMs: 30_000 });
    const redactor = createSecretRedactor([secret]);

    const probe = await probeSandboxHttp(
      sandbox,
      worktree,
      {
        requests: [{ method: 'GET', path: '/probe' }],
        runtime: { startCommand: 'node server.mjs', healthUrl: `http://127.0.0.1:${port}/health` },
      },
      { redactor },
    );

    expect(probe.ok).toBe(true);
    expect(probe.healthAliveAfter).toBe(true);
    expect(probe.responses).toHaveLength(1);
    expect(probe.responses[0]?.status).toBe(200);
    expect(probe.responses[0]?.headers?.['x-secret-echo']).toBe('[REDACTED]');
    expect(probe.responses[0]?.bodyPreview).toContain('[REDACTED]');
    expect(probe.responses[0]?.bodyPreview).not.toContain(secret);
    expect(typeof probe.responses[0]?.durationMs).toBe('number');
  });

  it('REQ_009_probeSandboxHttp_rejects_off_loopback_healthUrl_and_unsafe_paths', async () => {
    const worktree = tempDir();
    const sandbox: SandboxExecutor = {
      async checkHealth() {
        return { status: 'ok' };
      },
      async run() {
        throw new Error('must not boot sandbox');
      },
    };
    await expect(
      probeSandboxHttp(sandbox, worktree, {
        requests: [{ method: 'GET', path: '/probe' }],
        runtime: { startCommand: 'node server.mjs', healthUrl: 'http://evil.example/health' },
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      probeSandboxHttp(sandbox, worktree, {
        requests: [{ method: 'GET', path: '//evil.example/probe' }],
        runtime: { startCommand: 'node server.mjs', healthUrl: 'http://127.0.0.1:4010/health' },
      }),
    ).rejects.toThrow(ValidationError);
  });
});
