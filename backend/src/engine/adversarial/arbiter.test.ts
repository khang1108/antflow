import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ForbiddenError, ValidationError } from '../../core/errors';
import type { ImpactCheckSpec, VariantRequest } from '../contracts/incident';
import type { SandboxExecutor, SandboxRunOptions, SandboxRunResult } from '../runtime/dockerSandbox';
import { LocalProcessSandboxExecutor } from '../runtime/dockerSandbox';
import {
  assertSpecMatchesFrozenOracle,
  canonicalizeImpactCheck,
  evaluateWithFrozenOracle,
  freezeImpactOracle,
  hashImpactCheck,
  reviewImpactCheck,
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
