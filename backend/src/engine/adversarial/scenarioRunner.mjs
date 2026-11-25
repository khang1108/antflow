// Runs INSIDE the hardened sandbox (--network=none): boots the target's own start command,
// waits for its port, fires a declarative HTTP scenario at 127.0.0.1 only, and scores a
// read-only impact check (GET probes) before and after. Plain ESM with no dependencies so it
// can run in any Node image. The control plane copies it into the worktree's `.antflow/`.
// A request may carry `concurrency` (identical copies fired in parallel, for races), and the
// impact check may carry `responseProbes` (read-only assertions on responses the scenario got).
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

export const RESULT_MARKER = 'ANTFLOW_SCENARIO_RESULT:';
const HOST = '127.0.0.1';
const MAX_BODY_CHARS = 256 * 1024;
const PREVIEW_CHARS = 500;
const DIAGNOSTIC_CHARS = 1500;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Same rule the control plane enforces: an absolute path on the sandboxed app, nothing else. */
export function isSafeRelativePath(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 500 &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    !/[\\\s\u0000-\u001f]/.test(value)
  );
}

function parseJsonPath(path) {
  if (typeof path !== 'string') throw new Error('jsonPath must be a string');
  let rest = path.trim();
  if (rest.startsWith('$')) rest = rest.slice(1);
  const segments = [];
  while (rest.length > 0) {
    let match = /^\.([A-Za-z_][A-Za-z0-9_-]*)/.exec(rest);
    if (match) {
      segments.push(match[1]);
      rest = rest.slice(match[0].length);
      continue;
    }
    match = /^\[(\d+)\]/.exec(rest);
    if (match) {
      segments.push(Number(match[1]));
      rest = rest.slice(match[0].length);
      continue;
    }
    match = /^\[(?:'([^']*)'|"([^"]*)")\]/.exec(rest);
    if (match) {
      segments.push(match[1] ?? match[2]);
      rest = rest.slice(match[0].length);
      continue;
    }
    if (segments.length === 0 && /^[A-Za-z_]/.test(rest)) {
      match = /^([A-Za-z_][A-Za-z0-9_-]*)/.exec(rest);
      segments.push(match[1]);
      rest = rest.slice(match[0].length);
      continue;
    }
    throw new Error(`Unsupported jsonPath syntax near '${rest.slice(0, 20)}'`);
  }
  return segments;
}

/** Own-property reads only, so an impact check can never be satisfied through the prototype chain. */
export function readJsonPath(root, path) {
  let current = root;
  for (const segment of parseJsonPath(path)) {
    if (current === null || typeof current !== 'object') return undefined;
    if (typeof segment === 'string' && FORBIDDEN_KEYS.has(segment)) return undefined;
    if (!Object.hasOwn(current, segment)) return undefined;
    current = current[segment];
  }
  return current;
}

function isEmpty(value) {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

export function evaluateOp(op, actual, expected) {
  switch (op) {
    case 'eq':
      return isDeepStrictEqual(actual, expected);
    case 'neq':
      return !isDeepStrictEqual(actual, expected);
    case 'gt':
      return typeof actual === 'number' && typeof expected === 'number' && actual > expected;
    case 'gte':
      return typeof actual === 'number' && typeof expected === 'number' && actual >= expected;
    case 'lt':
      return typeof actual === 'number' && typeof expected === 'number' && actual < expected;
    case 'lte':
      return typeof actual === 'number' && typeof expected === 'number' && actual <= expected;
    case 'empty':
      return isEmpty(actual);
    case 'not_empty':
      return !isEmpty(actual);
    case 'contains':
      if (typeof actual === 'string') return typeof expected === 'string' && actual.includes(expected);
      if (Array.isArray(actual)) return actual.some((item) => isDeepStrictEqual(item, expected));
      if (actual !== null && typeof actual === 'object') {
        return typeof expected === 'string' && Object.hasOwn(actual, expected);
      }
      return false;
    default:
      return false;
  }
}

export function request(port, spec, timeoutMs) {
  return new Promise((resolve) => {
    if (!isSafeRelativePath(spec.path)) {
      resolve({ status: null, body: '', error: 'rejected_path' });
      return;
    }
    const query = spec.query ? `?${new URLSearchParams(spec.query).toString()}` : '';
    const headers = {};
    for (const [key, value] of Object.entries(spec.headers ?? {})) {
      if (key.toLowerCase() !== 'host') headers[key] = value;
    }
    let payload;
    if (spec.body !== undefined) {
      payload = typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body);
      if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) {
        headers['content-type'] = 'application/json';
      }
      headers['content-length'] = String(Buffer.byteLength(payload));
    }
    const req = http.request(
      { host: HOST, port, method: spec.method, path: `${spec.path}${query}`, headers, timeout: timeoutMs },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          if (body.length < MAX_BODY_CHARS) body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? null, body }));
        res.on('error', (error) => resolve({ status: res.statusCode ?? null, body, error: error.message }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('request_timeout')));
    req.on('error', (error) => resolve({ status: null, body: '', error: error.message }));
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

async function evaluateProbe(port, probe, timeoutMs) {
  if (probe.method !== 'GET') return false;
  const response = await request(port, { method: 'GET', path: probe.path }, timeoutMs);
  if (response.status === null) return false;
  let parsed;
  try {
    parsed = JSON.parse(response.body);
  } catch {
    parsed = undefined;
  }
  try {
    return evaluateOp(probe.op, readJsonPath(parsed, probe.jsonPath), probe.value);
  } catch {
    return false;
  }
}

function parseBody(body) {
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

/** Copies of request `requestIndex` that satisfy the probe, compared with `minMatches` (default 1). */
export function evaluateResponseProbe(probe, responses) {
  const copies = responses.filter((response) => response.index === probe.requestIndex && response.status !== null);
  let matches = 0;
  for (const response of copies) {
    if (probe.status !== undefined && response.status !== probe.status) continue;
    if (probe.jsonPath !== undefined) {
      try {
        if (!evaluateOp(probe.op, readJsonPath(parseBody(response.body), probe.jsonPath), probe.value)) continue;
      } catch {
        continue;
      }
    }
    matches += 1;
  }
  return matches >= (probe.minMatches ?? 1);
}

/**
 * true means the impact is observable (the app is in an exploited state). `responses` is null
 * before the scenario ran: response probes are then false by definition.
 */
export async function evaluateImpactCheck(port, spec, timeoutMs, responses = null) {
  const results = [];
  for (const probe of spec.probes) {
    results.push(await evaluateProbe(port, probe, timeoutMs));
  }
  for (const probe of spec.responseProbes ?? []) {
    results.push(responses === null ? false : evaluateResponseProbe(probe, responses));
  }
  return spec.combinator === 'any' ? results.some(Boolean) : results.every(Boolean);
}

const MAX_CONCURRENCY = 8;

/** Fires one scenario request (`concurrency` identical copies in parallel); one record per copy. */
export async function fireRequest(port, index, spec, timeoutMs) {
  const copies = Math.min(Math.max(Number.isInteger(spec.concurrency) ? spec.concurrency : 1, 1), MAX_CONCURRENCY);
  const results = await Promise.all(Array.from({ length: copies }, () => request(port, spec, timeoutMs)));
  return results.map((response, copy) => ({
    index,
    ...(copies > 1 ? { copy } : {}),
    status: response.status,
    body: response.body,
    ...(response.error ? { error: response.error } : {}),
  }));
}

function killTree(child) {
  if (!child.pid) return;
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // already gone
    }
  }
}

async function waitForReady(port, readyPath, timeoutMs, state) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (state.exited) return false;
    const response = await request(port, { method: 'GET', path: readyPath }, 1000);
    if (response.status !== null) return true;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

export async function runScenario(config) {
  const [command, ...args] = config.startCommand;
  const state = { exited: false, diagnostics: '' };
  const child = spawn(command, args, {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(config.port) },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const keep = (chunk) => {
    state.diagnostics = (state.diagnostics + chunk.toString('utf8')).slice(-DIAGNOSTIC_CHARS);
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  child.on('exit', () => {
    state.exited = true;
  });
  child.on('error', (error) => {
    state.exited = true;
    state.diagnostics = error.message;
  });

  try {
    const ready = await waitForReady(config.port, config.readyPath, config.bootTimeoutMs, state);
    if (!ready) return { ok: false, error: 'boot_failed', detail: state.diagnostics };

    const impactBefore = await evaluateImpactCheck(config.port, config.impactCheck, config.requestTimeoutMs, null);
    const received = [];
    for (const [index, spec] of config.requests.entries()) {
      received.push(...(await fireRequest(config.port, index, spec, config.requestTimeoutMs)));
    }
    const impactAfter = await evaluateImpactCheck(config.port, config.impactCheck, config.requestTimeoutMs, received);
    const responses = received.map(({ body, ...rest }) => ({ ...rest, bodyPreview: body.slice(0, PREVIEW_CHARS) }));
    return { ok: true, impactBefore, impactAfter, responses };
  } finally {
    killTree(child);
  }
}

async function main() {
  const configPath = process.argv[2];
  let result;
  try {
    result = await runScenario(JSON.parse(readFileSync(configPath, 'utf8')));
  } catch (error) {
    result = { ok: false, error: 'runner_error', detail: error instanceof Error ? error.message : String(error) };
  }
  process.stdout.write(`\n${RESULT_MARKER}${JSON.stringify(result)}\n`);
  process.exit(0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
