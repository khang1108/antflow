import { createHash } from 'node:crypto';
import type { VariantRequest, VariantScenario } from '../../../../../engine/contracts/incident';
import { stableStringify } from '../../arbiter';

type PollutionStyle = 'proto' | 'ctor';

/** A request body decomposed into where the pollution key sits and what it writes. */
interface PollutionPayload {
  /** Benign keys leading to the pollution key, e.g. ["notifications"]. */
  prefix: string[];
  style: PollutionStyle;
  polluted: Record<string, unknown>;
}

interface MutationOptions {
  swapKey: boolean;
  nestDeep: boolean;
  unicode: boolean;
  channel: 'body' | 'query' | 'header';
}

const NEST_WRAPPER = ['notifications', 'channels', 'quiet'];
const HEADER_NAME = 'x-user-preferences';

const BASE_OPTIONS: MutationOptions = { swapKey: false, nestDeep: false, unicode: false, channel: 'body' };

/** Single mutations plus the body-channel combinations; each is applied to every pollution request. */
const MUTATIONS: ReadonlyArray<{ name: string; options: MutationOptions }> = [
  { name: 'swap', options: { ...BASE_OPTIONS, swapKey: true } },
  { name: 'deep', options: { ...BASE_OPTIONS, nestDeep: true } },
  { name: 'unicode', options: { ...BASE_OPTIONS, unicode: true } },
  { name: 'query', options: { ...BASE_OPTIONS, channel: 'query' } },
  { name: 'header', options: { ...BASE_OPTIONS, channel: 'header' } },
  { name: 'swap-deep', options: { ...BASE_OPTIONS, swapKey: true, nestDeep: true } },
  { name: 'swap-unicode', options: { ...BASE_OPTIONS, swapKey: true, unicode: true } },
  { name: 'deep-unicode', options: { ...BASE_OPTIONS, nestDeep: true, unicode: true } },
  { name: 'swap-query', options: { ...BASE_OPTIONS, swapKey: true, channel: 'query' } },
  { name: 'deep-header', options: { ...BASE_OPTIONS, nestDeep: true, channel: 'header' } },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function ownKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value);
}

/** Walks `node` looking for a `__proto__` or `constructor.prototype` key; first hit in key order wins. */
function findPollution(node: Record<string, unknown>, prefix: string[]): PollutionPayload | null {
  for (const key of ownKeys(node)) {
    const child = node[key];
    if (!isRecord(child)) continue;
    if (key === '__proto__') return { prefix, style: 'proto', polluted: child };
    if (key === 'constructor') {
      const proto = child['prototype'];
      if (isRecord(proto)) return { prefix, style: 'ctor', polluted: proto };
    }
    const nested = findPollution(child, [...prefix, key]);
    if (nested) return nested;
  }
  return null;
}

function parseBody(body: unknown): PollutionPayload | null {
  if (typeof body === 'string') {
    try {
      const parsed: unknown = JSON.parse(body);
      return isRecord(parsed) ? findPollution(parsed, []) : null;
    } catch {
      return null;
    }
  }
  return isRecord(body) ? findPollution(body, []) : null;
}

/** Null-prototype objects keep `__proto__` as an ordinary own key, so it serializes. */
function buildBodyObject(payload: PollutionPayload, style: PollutionStyle, prefix: string[]): Record<string, unknown> {
  let inner: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  if (style === 'proto') {
    inner['__proto__'] = payload.polluted;
  } else {
    const prototypeHolder: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    prototypeHolder['prototype'] = payload.polluted;
    inner['constructor'] = prototypeHolder;
  }
  for (const key of [...prefix].reverse()) {
    const wrapper: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    wrapper[key] = inner;
    inner = wrapper;
  }
  return inner;
}

function escapeUnicode(json: string, style: PollutionStyle): string {
  const escape = (word: string): string =>
    [...word].map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`).join('');
  const keys = style === 'proto' ? ['__proto__'] : ['constructor', 'prototype'];
  return keys.reduce((acc, key) => acc.split(`"${key}"`).join(`"${escape(key)}"`), json);
}

function flatten(node: unknown, path: string[], out: Record<string, string>): void {
  if (isRecord(node)) {
    for (const key of ownKeys(node)) flatten(node[key], [...path, key], out);
    return;
  }
  const [head, ...rest] = path;
  if (head === undefined) return;
  out[`${head}${rest.map((segment) => `[${segment}]`).join('')}`] = String(node);
}

function withoutContentType(headers: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers ?? {}).filter(([name]) => name.toLowerCase() !== 'content-type'),
  );
}

function mutateRequest(request: VariantRequest, options: MutationOptions): VariantRequest {
  const payload = parseBody(request.body);
  if (!payload) return request;

  const style: PollutionStyle = options.swapKey ? (payload.style === 'proto' ? 'ctor' : 'proto') : payload.style;
  const prefix = options.nestDeep ? [...NEST_WRAPPER, ...payload.prefix] : payload.prefix;
  const bodyObject = buildBodyObject(payload, style, prefix);

  if (options.channel === 'query') {
    const flat: Record<string, string> = {};
    flatten(bodyObject, [], flat);
    const { body: _body, ...rest } = request;
    return { ...rest, headers: withoutContentType(request.headers), query: { ...request.query, ...flat } };
  }

  const json = JSON.stringify(bodyObject);
  if (options.channel === 'header') {
    const { body: _body, ...rest } = request;
    return {
      ...rest,
      headers: { ...withoutContentType(request.headers), [HEADER_NAME]: json },
    };
  }
  return { ...request, body: options.unicode ? escapeUnicode(json, style) : json };
}

/** SHA-256 over the canonical requests (id and description are labels, not behaviour). */
export function hashScenarioRequests(scenario: VariantScenario): string {
  return createHash('sha256').update(stableStringify(scenario.requests), 'utf-8').digest('hex');
}

/**
 * Deterministic prototype-pollution mutations of a known exploit: `__proto__` <-> `constructor.prototype`,
 * deeper nesting, JSON unicode escapes, and query / header delivery. No LLM. Output is deduplicated by
 * request hash and never contains the input itself, so the order and content are stable run to run.
 */
export function mutatePrototypePollution(exploit: VariantScenario): VariantScenario[] {
  const seen = new Set<string>([hashScenarioRequests(exploit)]);
  const variants: VariantScenario[] = [];
  for (const { name, options } of MUTATIONS) {
    const candidate: VariantScenario = {
      id: `${exploit.id}~${name}`.slice(0, 120),
      description: `Mutation '${name}' of ${exploit.id}`.slice(0, 500),
      requests: exploit.requests.map((request) => mutateRequest(request, options)),
    };
    const hash = hashScenarioRequests(candidate);
    if (seen.has(hash)) continue;
    seen.add(hash);
    variants.push(candidate);
  }
  return variants;
}
