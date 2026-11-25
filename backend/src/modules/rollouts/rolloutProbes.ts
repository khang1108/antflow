import { isDeepStrictEqual } from 'node:util';
import type { ImpactCheckOp, ImpactCheckProbe, ImpactCheckSpec, VariantRequest, VariantScenario } from '../security-engine/contracts/incident';

/**
 * Control-plane side of the canary probes: replays the exploit and reads impact/invariant checks
 * against the candidate THROUGH the Shield Gateway, carrying a per-rollout probe token. The
 * gateway routes such requests to the candidate only, skips containment rules and keeps them out
 * of the canary metrics. Mirrors the semantics of arbiter/scenarioRunner.mjs.
 */

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PROBE_TIMEOUT_MS = 5000;
const MAX_BODY_CHARS = 256 * 1024;

function parseJsonPath(path: string): (string | number)[] {
  let rest = path.trim();
  if (rest.startsWith('$')) rest = rest.slice(1);
  const segments: (string | number)[] = [];
  while (rest.length > 0) {
    let m = /^\.([A-Za-z_][A-Za-z0-9_-]*)/.exec(rest);
    if (m) { segments.push(m[1] ?? ''); rest = rest.slice(m[0].length); continue; }
    m = /^\[(\d+)\]/.exec(rest);
    if (m) { segments.push(Number(m[1])); rest = rest.slice(m[0].length); continue; }
    m = /^\[(?:'([^']*)'|"([^"]*)")\]/.exec(rest);
    if (m) { segments.push(m[1] ?? m[2] ?? ''); rest = rest.slice(m[0].length); continue; }
    if (segments.length === 0) {
      m = /^([A-Za-z_][A-Za-z0-9_-]*)/.exec(rest);
      if (m) { segments.push(m[1] ?? ''); rest = rest.slice(m[0].length); continue; }
    }
    throw new Error(`Unsupported jsonPath syntax near '${rest.slice(0, 20)}'`);
  }
  return segments;
}

/** Own-property reads only, so a check can never be satisfied through the prototype chain. */
export function readJsonPath(root: unknown, path: string): unknown {
  let current: unknown = root;
  for (const segment of parseJsonPath(path)) {
    if (current === null || typeof current !== 'object') return undefined;
    if (typeof segment === 'string' && FORBIDDEN_KEYS.has(segment)) return undefined;
    if (!Object.hasOwn(current, segment)) return undefined;
    current = (current as Record<string | number, unknown>)[segment];
  }
  return current;
}

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

export function evaluateOp(op: ImpactCheckOp, actual: unknown, expected: unknown): boolean {
  switch (op) {
    case 'eq': return isDeepStrictEqual(actual, expected);
    case 'neq': return !isDeepStrictEqual(actual, expected);
    case 'gt': return typeof actual === 'number' && typeof expected === 'number' && actual > expected;
    case 'gte': return typeof actual === 'number' && typeof expected === 'number' && actual >= expected;
    case 'lt': return typeof actual === 'number' && typeof expected === 'number' && actual < expected;
    case 'lte': return typeof actual === 'number' && typeof expected === 'number' && actual <= expected;
    case 'empty': return isEmpty(actual);
    case 'not_empty': return !isEmpty(actual);
    case 'contains':
      if (typeof actual === 'string') return typeof expected === 'string' && actual.includes(expected);
      if (Array.isArray(actual)) return actual.some((item) => isDeepStrictEqual(item, expected));
      if (actual !== null && typeof actual === 'object') return typeof expected === 'string' && Object.hasOwn(actual, expected);
      return false;
    default: return false;
  }
}

export interface ProbeClient {
  /** GET healthPath on the candidate. */
  health(healthPath: string): Promise<boolean>;
  /** true when every invariant holds (vacuously true with none declared). */
  invariants(probes: readonly ImpactCheckProbe[]): Promise<boolean>;
  /**
   * Replays every scenario, then scores the frozen impact check after each one.
   * Returns true when NO scenario flipped the check (the fix blocks the exploit).
   */
  exploitBlocked(scenarios: readonly VariantScenario[], oracle: ImpactCheckSpec): Promise<boolean>;
}

export function createGatewayProbeClient(input: {
  /** `http://127.0.0.1:<gatewayPort>/t/<orgId>/<targetId>` */
  baseUrl: string;
  /** Fresh short-lived token per call (tokens expire after 60s). */
  token: () => string;
  fetchImpl?: typeof fetch;
}): ProbeClient {
  const fetchImpl = input.fetchImpl ?? fetch;

  async function send(req: Pick<VariantRequest, 'method' | 'path' | 'headers' | 'query' | 'body'>) {
    const query = req.query ? `?${new URLSearchParams(req.query).toString()}` : '';
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers ?? {})) {
      const lower = key.toLowerCase();
      // Scenario headers may not override routing/probe metadata.
      if (lower === 'host' || lower === 'x-antflow-probe' || lower === 'x-antflow-demo-actor' || lower === 'content-length') continue;
      headers[key] = value;
    }
    headers['x-antflow-probe'] = input.token();
    let body: string | undefined;
    if (req.body !== undefined) {
      body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
    }
    const res = await fetchImpl(`${input.baseUrl}${req.path}${query}`, {
      method: req.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    const text = (await res.text()).slice(0, MAX_BODY_CHARS);
    return { status: res.status, text };
  }

  async function check(probe: ImpactCheckProbe): Promise<boolean> {
    try {
      const res = await send({ method: 'GET', path: probe.path });
      let parsed: unknown;
      try { parsed = JSON.parse(res.text) as unknown; } catch { parsed = undefined; }
      return evaluateOp(probe.op, readJsonPath(parsed, probe.jsonPath), probe.value);
    } catch {
      return false;
    }
  }

  async function impact(spec: ImpactCheckSpec): Promise<boolean> {
    const results: boolean[] = [];
    for (const probe of spec.probes) results.push(await check(probe));
    return spec.combinator === 'any' ? results.some(Boolean) : results.every(Boolean);
  }

  return {
    async health(healthPath) {
      try {
        return (await send({ method: 'GET', path: healthPath })).status < 400;
      } catch {
        return false;
      }
    },
    async invariants(probes) {
      for (const probe of probes) if (!(await check(probe))) return false;
      return true;
    },
    async exploitBlocked(scenarios, oracle) {
      for (const scenario of scenarios) {
        for (const req of scenario.requests) {
          try { await send(req); } catch { /* An unreachable candidate is caught by the health signal. */ }
        }
        if (await impact(oracle)) return false;
      }
      return true;
    },
  };
}
