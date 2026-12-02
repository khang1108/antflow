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
// Loopback unless attach mode names a system member alias (design §14.4): the runner then sits
// on the system's `--internal` Docker network, which has no route out, so the alias is the only
// thing it can reach besides the other members.
let targetHost = '127.0.0.1';
const MEMBER_HOST_PATTERN = /^[a-z0-9]([a-z0-9-]{0,62})$/;
/**
 * Design §14.6: on a system instance a request may name another member (`service`); the harness
 * passes the members' alias → port map. Without it, a request that names a service is refused.
 */
let memberPorts = new Map();
const MAX_BODY_CHARS = 256 * 1024;
const PREVIEW_CHARS = 500;
const DIAGNOSTIC_CHARS = 1500;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Same rule the control plane enforces: an absolute path on the sandboxed app, nothing else. */
export function isSafeRelativePath(value) {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 500 ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    /^https?:/i.test(value) ||
    /[\\\s\u0000-\u001f]/.test(value)
  ) {
    return false;
  }
  const pathname = value.split(/[?#]/)[0];
  return !pathname.split('/').includes('..');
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

function normalizeHeaders(rawHeaders) {
  const out = {};
  for (const [key, value] of Object.entries(rawHeaders ?? {})) {
    if (value === undefined) continue;
    out[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
  }
  return out;
}

const EXTRACT_VAR_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
const VAR_TEMPLATE_REGEX = /\{\{([A-Za-z_][A-Za-z0-9_]{0,40})\}\}/g;
const UNSAFE_PATH_VAR_REGEX = /[?#\\\s\u0000-\u001f]|\.\./;
const INVALID_HEADER_VALUE_REGEX = /[\r\n\0\u0001-\u0008\u000b-\u001f\u007f]/;

function interpolateString(text, vars) {
  if (typeof text !== 'string' || !text.includes('{{')) return text;
  return text.replace(VAR_TEMPLATE_REGEX, (match, name) => (vars.has(name) ? String(vars.get(name)) : match));
}

function interpolatePathWithSafety(pathText, vars) {
  if (typeof pathText !== 'string' || !pathText.includes('{{')) {
    return { path: pathText, unsafeVar: false };
  }
  let unsafeVar = false;
  const path = pathText.replace(VAR_TEMPLATE_REGEX, (match, name) => {
    if (!vars.has(name)) return match;
    const val = String(vars.get(name));
    if (UNSAFE_PATH_VAR_REGEX.test(val)) {
      unsafeVar = true;
    }
    return val;
  });
  return { path, unsafeVar };
}

function interpolateValue(value, vars) {
  if (typeof value === 'string') return interpolateString(value, vars);
  if (Array.isArray(value)) return value.map((item) => interpolateValue(item, vars));
  if (value !== null && typeof value === 'object') {
    const out = {};
    for (const [key, entry] of Object.entries(value)) {
      Object.defineProperty(out, key, {
        value: interpolateValue(entry, vars),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}

function interpolateRecord(record, vars) {
  if (!record) return undefined;
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    out[key] = interpolateString(String(value), vars);
  }
  return out;
}

function interpolateRequest(spec, vars) {
  if (vars.size === 0) return spec;
  const { path, unsafeVar } = interpolatePathWithSafety(spec.path, vars);
  return {
    ...spec,
    path,
    ...(unsafeVar ? { _rejectedPath: true } : {}),
    ...(spec.query !== undefined ? { query: interpolateRecord(spec.query, vars) } : {}),
    ...(spec.headers !== undefined ? { headers: interpolateRecord(spec.headers, vars) } : {}),
    ...(spec.body !== undefined ? { body: interpolateValue(spec.body, vars) } : {}),
  };
}

function extractVariables(spec, responses, vars) {
  if (!spec.extract || typeof spec.extract !== 'object') return;
  const response = responses.find((entry) => entry.status !== null) ?? responses[0];
  if (!response) return;

  let parsedBody;
  let bodyParsed = false;
  const getParsedBody = () => {
    if (!bodyParsed) {
      bodyParsed = true;
      parsedBody = parseBody(response.body);
    }
    return parsedBody;
  };

  for (const [varName, rule] of Object.entries(spec.extract)) {
    if (!EXTRACT_VAR_NAME_REGEX.test(varName) || !rule || typeof rule !== 'object') continue;
    if (rule.from === 'status') {
      if (response.status !== null) vars.set(varName, String(response.status));
      continue;
    }
    if (rule.from === 'header') {
      const headerName = typeof rule.path === 'string' ? rule.path.toLowerCase() : '';
      const val = headerName ? response.headers?.[headerName] : undefined;
      if (val !== undefined) vars.set(varName, String(val));
      continue;
    }
    if (rule.from === 'body') {
      const root = getParsedBody();
      if (root === undefined) continue;
      let extracted = root;
      if (typeof rule.path === 'string' && rule.path.length > 0) {
        try {
          extracted = readJsonPath(root, rule.path);
        } catch {
          extracted = undefined;
        }
      }
      if (extracted !== undefined && extracted !== null) {
        vars.set(
          varName,
          typeof extracted === 'string' || typeof extracted === 'number' || typeof extracted === 'boolean'
            ? String(extracted)
            : JSON.stringify(extracted),
        );
      }
    }
  }
}

export function request(defaultPort, spec, timeoutMs) {
  return new Promise((resolve) => {
    let host = targetHost;
    let port = defaultPort;
    if (spec.service !== undefined) {
      const memberPort = memberPorts.get(spec.service);
      if (memberPort === undefined) {
        resolve({ status: null, headers: {}, durationMs: 0, body: '', error: 'unknown_service' });
        return;
      }
      host = spec.service;
      port = memberPort;
    }
    if (spec._rejectedPath || !isSafeRelativePath(spec.path)) {
      resolve({ status: null, headers: {}, durationMs: 0, body: '', error: 'rejected_path' });
      return;
    }
    const startedAt = performance.now();
    const elapsedMs = () => Math.max(0, Math.round(performance.now() - startedAt));
    const query = spec.query ? `?${new URLSearchParams(spec.query).toString()}` : '';
    const headers = {};
    for (const [key, value] of Object.entries(spec.headers ?? {})) {
      const valStr = String(value);
      if (INVALID_HEADER_VALUE_REGEX.test(key) || INVALID_HEADER_VALUE_REGEX.test(valStr)) {
        resolve({ status: null, headers: {}, durationMs: elapsedMs(), body: '', error: 'invalid_header' });
        return;
      }
      if (key.toLowerCase() !== 'host') headers[key] = valStr;
    }
    let payload;
    if (spec.body !== undefined) {
      payload = typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body);
      if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) {
        headers['content-type'] = 'application/json';
      }
      headers['content-length'] = String(Buffer.byteLength(payload));
    }
    try {
      const req = http.request(
        { host, port, method: spec.method, path: `${spec.path}${query}`, headers, timeout: timeoutMs },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            if (body.length < MAX_BODY_CHARS) body += chunk;
          });
          res.on('end', () =>
            resolve({
              status: res.statusCode ?? null,
              headers: normalizeHeaders(res.headers),
              durationMs: elapsedMs(),
              body,
            }),
          );
          res.on('error', (error) =>
            resolve({
              status: res.statusCode ?? null,
              headers: normalizeHeaders(res.headers),
              durationMs: elapsedMs(),
              body,
              error: error.message,
            }),
          );
        },
      );
      req.on('timeout', () => req.destroy(new Error('request_timeout')));
      req.on('error', (error) =>
        resolve({ status: null, headers: {}, durationMs: elapsedMs(), body: '', error: error.message }),
      );
      if (payload !== undefined) req.write(payload);
      req.end();
    } catch (error) {
      resolve({
        status: null,
        headers: {},
        durationMs: elapsedMs(),
        body: '',
        error: error instanceof Error ? error.message : String(error),
      });
    }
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
    if (probe.maxDurationMs !== undefined) {
      if (typeof response.durationMs !== 'number' || response.durationMs > probe.maxDurationMs) continue;
    }
    if (probe.header !== undefined) {
      const headerValue = response.headers?.[probe.header.toLowerCase()];
      if (!evaluateOp(probe.op, headerValue, probe.value)) continue;
    }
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

/** Fires one scenario request (`concurrency` identical copies, in parallel unless `sequential`); one record per copy. */
export async function fireRequest(port, index, spec, timeoutMs) {
  const copies = Math.min(Math.max(Number.isInteger(spec.concurrency) ? spec.concurrency : 1, 1), MAX_CONCURRENCY);
  let results;
  if (spec.sequential === true) {
    results = [];
    for (let copy = 0; copy < copies; copy += 1) results.push(await request(port, spec, timeoutMs));
  } else {
    results = await Promise.all(Array.from({ length: copies }, () => request(port, spec, timeoutMs)));
  }
  return results.map((response, copy) => ({
    index,
    ...(spec.service !== undefined ? { service: spec.service } : {}),
    ...(copies > 1 ? { copy } : {}),
    status: response.status,
    headers: response.headers ?? {},
    durationMs: response.durationMs ?? 0,
    body: response.body,
    ...(response.error ? { error: response.error } : {}),
  }));
}

async function runWithConcurrencyLimit(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runWorker = async () => {
    while (cursor < items.length) {
      const slot = cursor;
      cursor += 1;
      results[slot] = await worker(items[slot]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => runWorker()));
  return results;
}

async function checkHealthAliveAfter(port, readyPath, timeoutMs, state) {
  if (state.exited) return false;
  await new Promise((resolve) => setTimeout(resolve, 25));
  if (state.exited) return false;
  const response = await request(port, { method: 'GET', path: readyPath }, Math.min(timeoutMs, 1500));
  return !state.exited && response.status !== null && response.status < 500;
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
  // Attach mode (design §3.2 exploration instance): the app already runs in another sandbox whose
  // loopback this runner shares; nothing is started or killed here, and it is probe-only.
  if (config.attach === true) {
    if (config.mode !== 'probe') return { ok: false, error: 'runner_error', detail: 'attach mode is probe-only' };
    if (config.host !== undefined) {
      if (typeof config.host !== 'string' || !MEMBER_HOST_PATTERN.test(config.host)) {
        return { ok: false, error: 'runner_error', detail: 'invalid member host' };
      }
      targetHost = config.host;
    }
    if (config.members !== undefined) {
      if (config.host === undefined || config.members === null || typeof config.members !== 'object') {
        return { ok: false, error: 'runner_error', detail: 'members need a member host' };
      }
      const entries = Object.entries(config.members);
      if (entries.length > 16 || !entries.every(([h, p]) => MEMBER_HOST_PATTERN.test(h) && Number.isInteger(p) && p > 0 && p < 65536)) {
        return { ok: false, error: 'runner_error', detail: 'invalid members' };
      }
      memberPorts = new Map(entries);
    }
    return runAgainstApp(config, { exited: false, diagnostics: 'app not reachable on the shared loopback' });
  }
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
    return await runAgainstApp(config, state);
  } finally {
    killTree(child);
  }
}

async function runAgainstApp(config, state) {
  const ready = await waitForReady(config.port, config.readyPath, config.bootTimeoutMs, state);
  if (!ready) return { ok: false, error: 'boot_failed', detail: state.diagnostics };

  const isProbeMode = config.mode === 'probe';
  const vars = new Map();

  // Credential acquisition (principal recipes): replayed on this boot before anything is measured,
  // so a token minted by the app itself is valid on this instance. Setup responses are never
  // returned; only their status and which variables they set.
  const setup = [];
  for (const rawSpec of Array.isArray(config.setup) ? config.setup : []) {
    const copies = await fireRequest(config.port, -1, { ...interpolateRequest(rawSpec, vars), concurrency: 1 }, config.requestTimeoutMs);
    const before = new Set(vars.keys());
    extractVariables(rawSpec, copies, vars);
    setup.push({
      status: copies[0]?.status ?? null,
      extracted: Object.keys(rawSpec.extract ?? {}).filter((name) => vars.has(name) && !before.has(name)),
    });
  }
  const credentialValues = [...vars.values()].filter((value) => value.length >= 6).sort((a, b) => b.length - a.length);

  const impactBefore = isProbeMode
    ? false
    : await evaluateImpactCheck(config.port, config.impactCheck, config.requestTimeoutMs, null);

  const received = [];
  for (let i = 0; i < config.requests.length; ) {
    const first = config.requests[i];
    const group =
      typeof first.parallelGroup === 'string' && first.parallelGroup.length > 0 ? first.parallelGroup : null;
    const batch = [];
    let j = i;
    while (j < config.requests.length) {
      const current = config.requests[j];
      if (j > i && (!group || current.parallelGroup !== group)) break;
      batch.push({ index: j, rawSpec: current, spec: interpolateRequest(current, vars) });
      j += 1;
      if (!group) break;
    }

    const batchResults =
      batch.length === 1
        ? [await fireRequest(config.port, batch[0].index, batch[0].spec, config.requestTimeoutMs)]
        : await runWithConcurrencyLimit(batch, MAX_CONCURRENCY, (item) =>
            fireRequest(config.port, item.index, item.spec, config.requestTimeoutMs),
          );

    for (let k = 0; k < batch.length; k += 1) {
      const itemResponses = batchResults[k] ?? [];
      received.push(...itemResponses);
      extractVariables(batch[k].rawSpec, itemResponses, vars);
    }
    i = j;
  }

  const impactAfter = isProbeMode
    ? false
    : await evaluateImpactCheck(config.port, config.impactCheck, config.requestTimeoutMs, received);
  const healthAliveAfter = await checkHealthAliveAfter(
    config.port,
    config.readyPath,
    config.requestTimeoutMs,
    state,
  );
  const responses = maskCredentials(
    received.map(({ body, ...rest }) => ({ ...rest, bodyPreview: body.slice(0, PREVIEW_CHARS) })),
    credentialValues,
  );
  const setupReport = setup.length > 0 ? { setup } : {};
  if (isProbeMode) {
    return { ok: true, mode: 'probe', responses, healthAliveAfter, ...setupReport };
  }
  return { ok: true, impactBefore, impactAfter, responses, healthAliveAfter, ...setupReport };
}

/** Values a setup step extracted are credentials: they never leave the sandbox in a response. */
export function maskCredentials(value, secrets) {
  if (secrets.length === 0) return value;
  if (typeof value === 'string') {
    let out = value;
    for (const secret of secrets) out = out.split(secret).join('[principal-credential]');
    return out;
  }
  if (Array.isArray(value)) return value.map((item) => maskCredentials(item, secrets));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, maskCredentials(entry, secrets)]));
  }
  return value;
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
