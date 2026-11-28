import type { SecurityCodeGraph } from '../engine/code-graph';
import { normalizePath } from '../gateway/ruleEngine';
import type { AnomalyCluster, WindowEvent } from './anomalyHeuristics';
import { parseRequestExcerpt } from './requestExcerpt';

/**
 * Graph-Guided 2xx Behavioral Runtime Engine (Flow C, v7.0 Zero-Leakage).
 *
 * Pure and deterministic: zero I/O, zero LLM tokens, zero domain-vocabulary regexes.
 * Combines structural CPG route hints (`RouteBehavioralHints`) with rolling baseline
 * traffic shapes to detect stealthy `2xx` exploits (race bursts, mass-assignment /
 * operator injection / negative boundary drift, BOLA/IDOR sweeps, and spoofed internal
 * headers / workflow sequence bypasses) on any arbitrary repository.
 */

export type BehavioralAnomalyKind =
  | 'concurrency_race_burst'
  | 'schema_payload_drift'
  | 'bola_enumeration'
  | 'trust_sequence_drift';

export interface RouteDtoFieldHint {
  name: string;
  expectedType?: 'string' | 'number' | 'boolean' | 'object' | 'array';
  positiveOnly?: boolean;
}

export interface RouteBehavioralHint {
  /** Canonical route shape (e.g. `/orders/:id/redeem`). */
  path: string;
  method?: string | null;
  writesState?: boolean;
  transactional?: boolean;
  parameterized?: boolean;
  guarded?: boolean;
  dtoFields?: readonly RouteDtoFieldHint[];
  prerequisitePaths?: readonly string[];
}

export interface RouteBehavioralHints {
  routes: readonly RouteBehavioralHint[];
}

export interface BehavioralDetectionInput {
  targetId: string;
  events: readonly WindowEvent[];
  baselineEvents?: readonly WindowEvent[];
  graphHints?: RouteBehavioralHints;
}

export const BEHAVIORAL_THRESHOLDS = {
  /** Strictly < 100ms per v7.0 §4; never flags synthetic 100ms sequential test ticks. */
  raceBurstMaxGapMs: 80,
  raceBurstMinRequests: 2,
  schemaBaselineMinRequests: 2,
  schemaStrictKeysetMinPrincipals: 4,
  bolaMinDistinctTargets: 6,
  bolaMinTargetDiversity: 0.5,
  bolaMaskedMixedMin2xx: 2,
  bolaMaskedMixedMin404: 2,
  sequenceMinBaselinePrincipals: 3,
} as const;

const SAMPLE_LIMIT = 20;
const MAX_DRIFT_FIELDS = 20;
const MAX_JSON_DEPTH = 10;
const MAX_JSON_KEYS = 200;

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const DYNAMIC_PATH_SEGMENT_RE =
  /^(?:\d+|<num>|<token>|<email>|<card>|<phone>|<jwt>|[0-9a-f]{8}-[0-9a-f-]{27,}|(?=.*\d)[0-9a-f]{16,}|[a-z]{1,12}[_-](?:\d[\w-]*|(?=.*\d)[a-z0-9]{4,}))$/i;

const ROUTE_TEMPLATE_SEGMENT_RE = /^(?::[A-Za-z_][\w]*|\{[^/}]+\}|<[^/>]+>|\*)$/;
const MASKED_PATH_SEGMENT_RE = /(?:^|\/)(?:<num>|<token>|<email>)(?=\/|$)/;

const UNICODE_PROTO_ESCAPE_RE = /\\u0*5f\\u0*5fproto(?:\\u0*5f\\u0*5f|__)?|\\u0*63onstructor/i;

const DANGEROUS_OPERATOR_KEYS = new Set([
  '$ne',
  '$eq',
  '$where',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$regex',
  '$options',
  '$in',
  '$nin',
  '$or',
  '$and',
  '$not',
  '$nor',
  '$expr',
  '$exists',
  '$elemMatch',
  '$jsonSchema',
  '$function',
  '$accumulator',
  '$set',
  '$unset',
  '$inc',
]);

const PRIVILEGE_META_KEY_RE =
  /^(?:is_?admin|admin|role|roles|permissions?|scopes?|tier|is_?premium|verified|is_?verified|internal|bypass|privilege|org_?id|tenant_?id|owner_?id)$/i;

const ESCALATION_BOOL_KEY_RE =
  /^(?:is_?admin|admin|is_?premium|verified|is_?verified|bypass)$/i;
const ESCALATION_ROLE_KEY_RE = /^(?:role|tier|privilege)$/i;
const ESCALATION_ROLE_VALUE_RE = /^(?:admin|super_?admin|root|owner|system|internal|staff)$/i;
const ESCALATION_LIST_KEY_RE = /^(?:roles|permissions|scopes)$/i;

const SPOOFED_TRUST_KEY_RE =
  /^(?:x-internal(?:-[\w-]+)?|x-forwarded-(?:user|role|roles|groups|scopes|admin|principal|tenant|org)|x-gateway-(?:verified|auth|internal|trusted)|x-trusted(?:-[\w-]+)?|x-service-(?:auth|token|key|id|internal)|x-bypass(?:-[\w-]+)?|_internal|internal_?only|trusted_?proxy|skip_?verification|skip_?auth|bypass_?auth|is_?internal_?service)$/i;

const SPOOFED_TRUST_HEADER_TEXT_RE =
  /\b(?:x-internal-[\w-]+|x-forwarded-(?:user|role|roles|groups|scopes|admin|principal)|x-gateway-(?:verified|auth|internal|trusted)|x-trusted-[\w-]+|x-service-(?:auth|token|key|internal)|x-bypass-[\w-]+)\b/i;

const TARGET_ID_PARAM_KEY_RE = /^(?:id|[a-z0-9_]*?(?:_id|Id)|uuid|key|slug|code|ref)$/i;

interface NormalizedExcerpt {
  principal: string | null;
  contentType: string | null;
  query: string;
  body: string;
  headers: Record<string, string>;
}

/** `/accounts/12/cards/<num>` or `/orders/ord_101` -> `/accounts/:id/cards/:id` or `/orders/:id`. */
export function canonicalRouteShape(rawPath: string): string {
  return normalizePath(rawPath)
    .split('/')
    .map((segment) => (DYNAMIC_PATH_SEGMENT_RE.test(segment) ? ':id' : segment))
    .join('/');
}

function canonicalizeRoutePattern(routePath: string): { path: string; parameterized: boolean } {
  const normalized = normalizePath(routePath);
  let hadTemplate = false;
  const replaced = normalized
    .split('/')
    .map((segment) => {
      if (ROUTE_TEMPLATE_SEGMENT_RE.test(segment)) {
        hadTemplate = true;
        return ':id';
      }
      return segment;
    })
    .join('/');
  const path = canonicalRouteShape(replaced);
  return {
    path,
    parameterized: hadTemplate || path.split('/').includes(':id'),
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeExpectedType(raw: unknown): RouteDtoFieldHint['expectedType'] | undefined {
  if (typeof raw !== 'string') return undefined;
  const lower = raw.trim().toLowerCase();
  if (lower === 'string') return 'string';
  if (lower === 'number' || lower === 'integer' || lower === 'int' || lower === 'float' || lower === 'decimal') {
    return 'number';
  }
  if (lower === 'boolean' || lower === 'bool') return 'boolean';
  if (lower === 'object' || lower === 'record' || lower === 'dict') return 'object';
  if (lower === 'array' || lower === 'list') return 'array';
  return undefined;
}

function parseDtoFieldItem(raw: unknown): RouteDtoFieldHint | null {
  if (typeof raw === 'string') {
    const name = raw.trim();
    return name ? { name } : null;
  }
  if (!isPlainRecord(raw)) return null;
  const nameRaw = typeof raw.name === 'string' ? raw.name : typeof raw.field === 'string' ? raw.field : '';
  const name = nameRaw.trim();
  if (!name) return null;
  const expectedType = normalizeExpectedType(raw.expectedType ?? raw.type);
  const positiveOnly =
    typeof raw.positiveOnly === 'boolean'
      ? raw.positiveOnly
      : typeof raw.min === 'number' && raw.min > 0
        ? true
        : typeof raw.gt === 'number' && raw.gt >= 0
          ? true
          : undefined;
  return {
    name,
    ...(expectedType ? { expectedType } : {}),
    ...(positiveOnly !== undefined ? { positiveOnly } : {}),
  };
}

function parseDtoFieldsFromMetadata(meta: Record<string, unknown> | undefined): RouteDtoFieldHint[] {
  if (!meta) return [];
  const candidate = meta.dtoFields ?? meta.inputSchemaFields ?? meta.schemaFields;
  if (Array.isArray(candidate)) {
    const out: RouteDtoFieldHint[] = [];
    const seen = new Set<string>();
    for (const item of candidate) {
      const parsed = parseDtoFieldItem(item);
      if (parsed && !seen.has(parsed.name)) {
        seen.add(parsed.name);
        out.push(parsed);
      }
    }
    return out;
  }
  if (isPlainRecord(candidate)) {
    const out: RouteDtoFieldHint[] = [];
    for (const [key, value] of Object.entries(candidate)) {
      const name = key.trim();
      if (!name) continue;
      if (typeof value === 'string') {
        const expectedType = normalizeExpectedType(value);
        out.push({ name, ...(expectedType ? { expectedType } : {}) });
      } else if (isPlainRecord(value)) {
        const parsed = parseDtoFieldItem({ ...value, name });
        if (parsed) out.push(parsed);
      } else {
        out.push({ name });
      }
    }
    return out;
  }
  return [];
}

function normalizePrerequisitePath(raw: string): string {
  const parsed = parseEntrypointLabel(raw);
  if (parsed) return parsed.path;
  return canonicalizeRoutePattern(raw).path;
}

function parsePrerequisitePathsFromMetadata(meta: Record<string, unknown> | undefined): string[] {
  if (!meta) return [];
  const raw = meta.prerequisitePaths ?? meta.prerequisites;
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      out.add(normalizePrerequisitePath(item.trim()));
    }
  }
  return [...out];
}

function parseEntrypointLabel(label: string): { method: string | null; path: string } | null {
  const trimmed = label.trim();
  const withMethod = /^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD|ALL|USE)\s+(\/\S*)$/i.exec(trimmed);
  if (withMethod) {
    const upper = withMethod[1]!.toUpperCase();
    return {
      method: upper === 'ALL' || upper === 'USE' ? null : upper,
      path: canonicalizeRoutePattern(withMethod[2]!).path,
    };
  }
  if (trimmed.startsWith('/')) {
    return { method: null, path: canonicalizeRoutePattern(trimmed).path };
  }
  return null;
}

/**
 * Derives per-route structural hints from `SecurityCodeGraph` (`nodes`, `edges`,
 * `artifact.attackPaths`, `artifact.sharedStateContention`) without touching `engine/code-graph`.
 */
export function deriveRouteBehavioralHints(graph: SecurityCodeGraph): RouteBehavioralHints {
  interface MutableHint {
    path: string;
    method: string | null;
    writesState: boolean;
    lockHints: boolean[];
    explicitTransactional?: boolean;
    parameterized: boolean;
    guarded: boolean;
    dtoFields: Map<string, RouteDtoFieldHint>;
    prerequisitePaths: Set<string>;
  }

  const hintByKey = new Map<string, MutableHint>();
  const keyByLabel = new Map<string, string>();
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const callAdj = new Map<string, string[]>();
  const directWrites = new Map<string, boolean[]>();
  const guardedNodeIds = new Set<string>();

  for (const edge of graph.edges) {
    if (edge.relation === 'calls') {
      const list = callAdj.get(edge.source) ?? [];
      list.push(edge.target);
      callAdj.set(edge.source, list);
    } else if (edge.relation === 'writes_state') {
      const caller = nodeMap.get(edge.source);
      const list = directWrites.get(edge.source) ?? [];
      list.push(Boolean(caller?.metadata?.hasAtomicLockHint));
      directWrites.set(edge.source, list);
    } else if (edge.relation === 'guarded_by') {
      guardedNodeIds.add(edge.source);
    }
  }

  function upsertHint(method: string | null, path: string): { key: string; hint: MutableHint } {
    const normalizedMethod =
      method && method.toUpperCase() !== 'ALL' && method.toUpperCase() !== 'USE'
        ? method.toUpperCase()
        : null;
    const key = `${normalizedMethod ?? '*'}:${path}`;
    let existing = hintByKey.get(key);
    if (!existing) {
      existing = {
        path,
        method: normalizedMethod,
        writesState: false,
        lockHints: [],
        parameterized: path.split('/').includes(':id'),
        guarded: false,
        dtoFields: new Map(),
        prerequisitePaths: new Set(),
      };
      hintByKey.set(key, existing);
    }
    return { key, hint: existing };
  }

  function findMatchingHints(entrypointLabel: string): MutableHint[] {
    const byLabelKey = keyByLabel.get(entrypointLabel);
    if (byLabelKey) {
      const exact = hintByKey.get(byLabelKey);
      if (exact) return [exact];
    }
    const parsed = parseEntrypointLabel(entrypointLabel);
    if (!parsed) return [];
    const exactMatches: MutableHint[] = [];
    for (const candidate of hintByKey.values()) {
      const methodMatches =
        parsed.method === null || candidate.method === null || candidate.method === parsed.method;
      if (methodMatches && candidate.path === parsed.path) {
        exactMatches.push(candidate);
      }
    }
    if (exactMatches.length > 0) return exactMatches;

    const suffixMatches: MutableHint[] = [];
    for (const candidate of hintByKey.values()) {
      const pathMatches =
        (candidate.path !== '/' && parsed.path.endsWith(candidate.path)) ||
        (parsed.path !== '/' && candidate.path.endsWith(parsed.path));
      const methodMatches =
        parsed.method === null || candidate.method === null || candidate.method === parsed.method;
      if (pathMatches && methodMatches) suffixMatches.push(candidate);
    }
    return suffixMatches;
  }

  for (const node of graph.nodes) {
    if (node.kind !== 'entry_http') continue;
    const rawMeta = node.metadata as Record<string, unknown> | undefined;
    const rawRoutePath =
      typeof node.metadata?.routePath === 'string' && node.metadata.routePath.trim()
        ? node.metadata.routePath
        : parseEntrypointLabel(node.label)?.path;
    if (!rawRoutePath) continue;

    const canonical = canonicalizeRoutePattern(rawRoutePath);
    const rawMethod =
      typeof node.metadata?.httpMethod === 'string' && node.metadata.httpMethod.trim()
        ? node.metadata.httpMethod
        : parseEntrypointLabel(node.label)?.method ?? null;

    const { key, hint } = upsertHint(rawMethod, canonical.path);
    keyByLabel.set(node.label, key);
    if (canonical.parameterized) hint.parameterized = true;
    if (guardedNodeIds.has(node.id)) hint.guarded = true;
    if (rawMeta && typeof rawMeta.writesState === 'boolean' && rawMeta.writesState) {
      hint.writesState = true;
    }
    const txFlag =
      typeof rawMeta?.transactional === 'boolean'
        ? rawMeta.transactional
        : typeof rawMeta?.txScoped === 'boolean'
          ? rawMeta.txScoped
          : undefined;
    if (txFlag !== undefined) {
      hint.explicitTransactional =
        hint.explicitTransactional === undefined ? txFlag : hint.explicitTransactional && txFlag;
    }
    const effectsList = Array.isArray(rawMeta?.effects)
      ? rawMeta.effects
      : Array.isArray(rawMeta?.ioEffects)
        ? rawMeta.ioEffects
        : null;
    if (effectsList) {
      for (const eff of effectsList) {
        if (eff === 'DB_WRITE') hint.writesState = true;
        if (eff === 'TX_SCOPE') hint.lockHints.push(true);
      }
    }

    for (const field of parseDtoFieldsFromMetadata(rawMeta)) {
      const prev = hint.dtoFields.get(field.name);
      hint.dtoFields.set(field.name, {
        name: field.name,
        expectedType: field.expectedType ?? prev?.expectedType,
        positiveOnly: field.positiveOnly ?? prev?.positiveOnly,
      });
    }
    for (const prereq of parsePrerequisitePathsFromMetadata(rawMeta)) {
      hint.prerequisitePaths.add(prereq);
    }

    // BFS along calls up to depth 5 to detect direct single-route state writes and lock hints.
    const queue: Array<{ id: string; depth: number; pathLocked: boolean }> = [
      { id: node.id, depth: 0, pathLocked: Boolean(node.metadata?.hasAtomicLockHint) },
    ];
    const visited = new Set<string>([node.id]);
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (guardedNodeIds.has(current.id)) hint.guarded = true;
      const writes = directWrites.get(current.id);
      if (writes && writes.length > 0) {
        hint.writesState = true;
        for (const wLocked of writes) {
          hint.lockHints.push(current.pathLocked || wLocked);
        }
      }
      if (current.depth >= 5) continue;
      for (const nextId of callAdj.get(current.id) ?? []) {
        if (visited.has(nextId)) continue;
        visited.add(nextId);
        const nextNode = nodeMap.get(nextId);
        queue.push({
          id: nextId,
          depth: current.depth + 1,
          pathLocked: current.pathLocked || Boolean(nextNode?.metadata?.hasAtomicLockHint),
        });
      }
    }
  }

  for (const attackPath of graph.artifact.attackPaths) {
    let targets = findMatchingHints(attackPath.entrypoint);
    if (targets.length === 0) {
      const parsed = parseEntrypointLabel(attackPath.entrypoint);
      if (parsed) targets = [upsertHint(parsed.method, parsed.path).hint];
    }
    for (const hint of targets) {
      if (attackPath.guards.length > 0) hint.guarded = true;
      if (
        attackPath.sinkCategory === 'SINK_LEDGER_WRITE' ||
        attackPath.sinkCategory === 'SINK_DB_QUERY' ||
        attackPath.sharedStateWith.length > 0
      ) {
        hint.writesState = true;
      }
    }
  }

  for (const contention of graph.artifact.sharedStateContention) {
    for (const writer of contention.writers) {
      let targets = findMatchingHints(writer.entrypoint);
      if (targets.length === 0) {
        const parsed = parseEntrypointLabel(writer.entrypoint);
        if (parsed) targets = [upsertHint(parsed.method, parsed.path).hint];
      }
      for (const hint of targets) {
        hint.writesState = true;
        hint.lockHints.push(writer.hasAtomicLockHint);
      }
    }
  }

  const routes: RouteBehavioralHint[] = [...hintByKey.values()].map((h) => {
    const transactional =
      h.explicitTransactional !== undefined
        ? h.explicitTransactional
        : h.writesState
          ? h.lockHints.length > 0 && h.lockHints.every(Boolean)
          : false;
    return {
      path: h.path,
      method: h.method,
      writesState: h.writesState,
      transactional,
      parameterized: h.parameterized,
      guarded: h.guarded,
      ...(h.dtoFields.size > 0 ? { dtoFields: [...h.dtoFields.values()] } : {}),
      ...(h.prerequisitePaths.size > 0 ? { prerequisitePaths: [...h.prerequisitePaths] } : {}),
    };
  });

  return { routes };
}

function readExcerpt(raw: string | null | undefined): NormalizedExcerpt | null {
  if (!raw) return null;
  const strict = parseRequestExcerpt(raw);
  if (strict) {
    return {
      principal: strict.principal,
      contentType: strict.contentType,
      query: strict.query,
      body: strict.body,
      headers: {},
    };
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainRecord(parsed)) return null;
    const headers: Record<string, string> = {};
    if (isPlainRecord(parsed.headers)) {
      for (const [k, v] of Object.entries(parsed.headers)) {
        if (typeof v === 'string') headers[k] = v;
      }
    }
    if ('principal' in parsed || 'body' in parsed || 'query' in parsed || 'contentType' in parsed || 'headers' in parsed) {
      return {
        principal: typeof parsed.principal === 'string' ? parsed.principal : null,
        contentType: typeof parsed.contentType === 'string' ? parsed.contentType : null,
        query: typeof parsed.query === 'string' ? parsed.query : '',
        body: typeof parsed.body === 'string' ? parsed.body : '',
        headers,
      };
    }
    return {
      principal: null,
      contentType: 'application/json',
      query: '',
      body: raw,
      headers: {},
    };
  } catch {
    return null;
  }
}

function safeDecodeComponent(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

/**
 * Parses a potentially PII-masked JSON body excerpt. `maskRequestText` replaces 9+ digit unquoted
 * numeric runs with `<phone>`/`<card>`, so we restore numeric placeholders when standard parse fails.
 */
function parseRedactedJsonBody(body: string): unknown {
  const trimmed = body.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined;
  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    const repaired = trimmed
      .replace(/([:,\[])\s*-<(?:phone|card)>/g, '$1-999999999')
      .replace(/([:,\[])\s*<(?:phone|card|num)>/g, '$1999999999')
      .replace(/([:,\[])\s*<(?:email|jwt|token)>/g, '$1"<masked>"')
      .replace(/([:,\[])\s*\[REDACTED[^\]]*\]/g, '$1"[REDACTED]"');
    try {
      return JSON.parse(repaired) as unknown;
    } catch {
      return undefined;
    }
  }
}

interface ParsedQueryEntry {
  rawKey: string;
  segments: string[];
  rawValue: string;
}

function parseQueryEntries(query: string): ParsedQueryEntry[] {
  const clean = query.startsWith('?') ? query.slice(1) : query;
  if (!clean.trim()) return [];
  const entries: ParsedQueryEntry[] = [];
  for (const part of clean.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    const rawKey = safeDecodeComponent(eqIdx >= 0 ? part.slice(0, eqIdx) : part).trim();
    const rawValue = safeDecodeComponent(eqIdx >= 0 ? part.slice(eqIdx + 1) : '').trim();
    if (!rawKey) continue;
    const segments: string[] = [];
    const bracketRe = /([^\[\]]+)/g;
    let match: RegExpExecArray | null;
    while ((match = bracketRe.exec(rawKey)) !== null) {
      if (match[1]) segments.push(match[1]);
    }
    entries.push({ rawKey, segments: segments.length > 0 ? segments : [rawKey], rawValue });
  }
  return entries;
}

function matchHintForEvent(
  method: string,
  rawPath: string,
  hints: RouteBehavioralHints | undefined,
): { shape: string; hint: RouteBehavioralHint | undefined } {
  const baseShape = canonicalRouteShape(rawPath);
  if (!hints || hints.routes.length === 0) {
    return { shape: baseShape, hint: undefined };
  }
  const upperMethod = method.toUpperCase();
  const isMethodCompatible = (hintMethod: string | null | undefined): boolean =>
    !hintMethod || hintMethod.toUpperCase() === upperMethod;

  // 1. Exact (method, shape) match, then wildcard-method exact shape match.
  const exactMethod = hints.routes.find(
    (r) => r.path === baseShape && r.method && r.method.toUpperCase() === upperMethod,
  );
  if (exactMethod) return { shape: baseShape, hint: exactMethod };

  const exactAnyMethod = hints.routes.find((r) => r.path === baseShape && !r.method);
  if (exactAnyMethod) return { shape: baseShape, hint: exactAnyMethod };

  // 2. Suffix match for mounted sub-routers (e.g. `/api/orders/:id` ending with `/orders/:id`).
  const suffixMatch = hints.routes.find(
    (r) => r.path !== '/' && baseShape.endsWith(r.path) && isMethodCompatible(r.method),
  );
  if (suffixMatch) return { shape: baseShape, hint: suffixMatch };

  // 3. Segment-level match against parameterized hints for alphabetic slug IDs (e.g. `/users/alice` -> `/users/:id`).
  const rawSegments = normalizePath(rawPath).split('/');
  let bestParamHint: RouteBehavioralHint | undefined;
  let bestStaticCount = -1;
  for (const candidate of hints.routes) {
    if (!candidate.parameterized && !candidate.path.includes(':id')) continue;
    if (!isMethodCompatible(candidate.method)) continue;
    const hintSegments = candidate.path.split('/');
    if (hintSegments.length !== rawSegments.length) continue;
    let matches = true;
    let staticCount = 0;
    for (let i = 0; i < hintSegments.length; i += 1) {
      if (hintSegments[i] === ':id') {
        if (!rawSegments[i]) {
          matches = false;
          break;
        }
      } else if (hintSegments[i] === rawSegments[i]) {
        staticCount += 1;
      } else {
        matches = false;
        break;
      }
    }
    if (matches && staticCount > bestStaticCount) {
      bestStaticCount = staticCount;
      bestParamHint = candidate;
    }
  }
  if (bestParamHint) {
    return { shape: bestParamHint.path, hint: bestParamHint };
  }

  // 4. Fallback: if only a different-method hint exists on the exact path, keep baseShape without borrowing wrong method's DTO/write flags.
  return { shape: baseShape, hint: undefined };
}

function buildBehavioralCluster(
  targetId: string,
  kind: BehavioralAnomalyKind,
  path: string,
  events: readonly WindowEvent[],
  evidence: Omit<AnomalyCluster['evidence'], 'statusCounts'>,
): AnomalyCluster {
  const sorted = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const statusCounts: Record<string, number> = {};
  for (const event of sorted) {
    statusCounts[String(event.status)] = (statusCounts[String(event.status)] ?? 0) + 1;
  }
  const methods = new Set(sorted.map((event) => event.method.toUpperCase()));
  return {
    key: `${targetId}:${kind}:${path}`,
    targetId,
    kind,
    path,
    method: methods.size === 1 ? [...methods][0]! : null,
    eventCount: sorted.length,
    firstSeenAt: sorted[0]?.occurredAt ?? '',
    lastSeenAt: sorted.at(-1)?.occurredAt ?? '',
    evidence: { statusCounts, ...evidence },
    sampleEventIds: sorted.slice(-SAMPLE_LIMIT).map((event) => event.id),
  };
}

function isTwoXx(status: number): boolean {
  return status >= 200 && status < 300;
}

function isMutatingEvent(method: string, hint: RouteBehavioralHint | undefined): boolean {
  return MUTATING_METHODS.has(method.toUpperCase()) || hint?.writesState === true;
}

interface EnrichedEvent {
  event: WindowEvent;
  excerpt: NormalizedExcerpt | null;
  principal: string | null;
  normalizedPath: string;
  shape: string;
  hint: RouteBehavioralHint | undefined;
  timestampMs: number;
}

function enrichEvents(
  rawEvents: readonly WindowEvent[],
  hints: RouteBehavioralHints | undefined,
): EnrichedEvent[] {
  const out: EnrichedEvent[] = [];
  for (const event of rawEvents) {
    if (event.blockedByRuleId !== null) continue;
    const excerpt = readExcerpt(event.requestExcerpt);
    const { shape, hint } = matchHintForEvent(event.method, event.path, hints);
    out.push({
      event,
      excerpt,
      principal: excerpt?.principal ?? null,
      normalizedPath: normalizePath(event.path),
      shape,
      hint,
      timestampMs: Date.parse(event.occurredAt),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. concurrency_race_burst
// ---------------------------------------------------------------------------

function detectConcurrencyRaceBurst(
  targetId: string,
  windowEvents: readonly EnrichedEvent[],
): AnomalyCluster[] {
  const byShape = new Map<string, EnrichedEvent[]>();
  for (const item of windowEvents) {
    if (!isTwoXx(item.event.status)) continue;
    if (!isMutatingEvent(item.event.method, item.hint)) continue;
    const list = byShape.get(item.shape) ?? [];
    list.push(item);
    byShape.set(item.shape, list);
  }

  const clusters: AnomalyCluster[] = [];
  for (const [shape, items] of byShape) {
    if (items.length < BEHAVIORAL_THRESHOLDS.raceBurstMinRequests) continue;
    const hint = items.find((i) => i.hint !== undefined)?.hint;

    const groups = new Map<string, EnrichedEvent[]>();
    let sawCrossPrincipalContention = false;

    for (const item of items) {
      if (item.principal) {
        const key = `principal:${item.principal}`;
        const list = groups.get(key) ?? [];
        list.push(item);
        groups.set(key, list);
      }
      const isConcreteParameterized =
        (shape.includes(':id') || hint?.parameterized === true) &&
        item.normalizedPath !== shape &&
        !MASKED_PATH_SEGMENT_RE.test(item.normalizedPath);
      if (isConcreteParameterized) {
        const key = `resource:${item.event.method.toUpperCase()}:${item.normalizedPath}`;
        const list = groups.get(key) ?? [];
        list.push(item);
        groups.set(key, list);
      }
    }

    const burstById = new Map<string, EnrichedEvent>();
    let minInterArrivalMs = Number.POSITIVE_INFINITY;

    for (const [groupKey, groupItems] of groups) {
      if (groupItems.length < BEHAVIORAL_THRESHOLDS.raceBurstMinRequests) continue;
      const sorted = [...groupItems].sort(
        (a, b) => a.timestampMs - b.timestampMs || a.event.id.localeCompare(b.event.id),
      );
      const groupPrincipals = new Set<string>();
      let groupTriggered = false;

      for (let i = 1; i < sorted.length; i += 1) {
        const prev = sorted[i - 1]!;
        const curr = sorted[i]!;
        if (!Number.isFinite(prev.timestampMs) || !Number.isFinite(curr.timestampMs)) continue;
        const deltaMs = curr.timestampMs - prev.timestampMs;
        if (deltaMs >= 0 && deltaMs <= BEHAVIORAL_THRESHOLDS.raceBurstMaxGapMs) {
          burstById.set(prev.event.id, prev);
          burstById.set(curr.event.id, curr);
          if (prev.principal) groupPrincipals.add(prev.principal);
          if (curr.principal) groupPrincipals.add(curr.principal);
          if (deltaMs < minInterArrivalMs) minInterArrivalMs = deltaMs;
          groupTriggered = true;
        }
      }
      if (groupTriggered && groupKey.startsWith('resource:') && groupPrincipals.size > 1) {
        sawCrossPrincipalContention = true;
      }
    }

    if (burstById.size < BEHAVIORAL_THRESHOLDS.raceBurstMinRequests) continue;

    const burstItems = [...burstById.values()];
    const distinctPrincipals = new Set(
      burstItems.flatMap((item) => (item.principal ? [item.principal] : [])),
    );
    const unprotectedWriteInGraph = hint
      ? Boolean(hint.writesState) && !hint.transactional
      : undefined;

    const signals = ['sub_100ms_mutating_2xx_burst'];
    if (unprotectedWriteInGraph) signals.push('unprotected_graph_write');
    if (sawCrossPrincipalContention) signals.push('shared_resource_contention');

    clusters.push(
      buildBehavioralCluster(
        targetId,
        'concurrency_race_burst',
        shape,
        burstItems.map((i) => i.event),
        {
          behavioralSignals: signals,
          raceBurstCount: burstItems.length,
          minInterArrivalMs: Number.isFinite(minInterArrivalMs) ? minInterArrivalMs : 0,
          principals: distinctPrincipals.size,
          ...(unprotectedWriteInGraph !== undefined ? { unprotectedWriteInGraph } : {}),
        },
      ),
    );
  }

  return clusters;
}

// ---------------------------------------------------------------------------
// 2. schema_payload_drift
// ---------------------------------------------------------------------------

type JsonValueKind = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null';

function classifyJsonValue(value: unknown): JsonValueKind {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  return 'object';
}

function isScalarKind(kind: JsonValueKind): boolean {
  return kind === 'string' || kind === 'number' || kind === 'boolean';
}

interface ParsedPayloadObservation {
  enriched: EnrichedEvent;
  topObject: Record<string, unknown> | null;
  topKeys: string[];
  queryKeys: string[];
  keySetSignature: string | null;
  valueKinds: Map<string, JsonValueKind>;
  numericValues: Map<string, number[]>;
  protoOrOperatorKeys: Set<string>;
  unambiguousPrivilegeKeys: Set<string>;
  queryBracketObjectKeys: Set<string>;
}

function inspectJsonTree(
  value: unknown,
  prefix: string,
  depth: number,
  budget: { remaining: number },
  out: {
    protoOrOperatorKeys: Set<string>;
    unambiguousPrivilegeKeys: Set<string>;
    numericValues: Map<string, number[]>;
  },
): void {
  if (depth > MAX_JSON_DEPTH || budget.remaining <= 0) return;
  if (Array.isArray(value)) {
    for (const elem of value.slice(0, 25)) {
      inspectJsonTree(elem, prefix ? `${prefix}[]` : '[]', depth + 1, budget, out);
    }
    return;
  }
  if (!isPlainRecord(value)) return;

  for (const key of Object.getOwnPropertyNames(value)) {
    if (budget.remaining <= 0) break;
    budget.remaining -= 1;
    const child = value[key];
    const fieldPath = prefix ? `${prefix}.${key}` : key;

    if (key === '__proto__' || key === 'prototype') {
      out.protoOrOperatorKeys.add(key);
    } else if (key === 'constructor' && (isPlainRecord(child) || Array.isArray(child))) {
      out.protoOrOperatorKeys.add('constructor');
    } else if (key.startsWith('$') && DANGEROUS_OPERATOR_KEYS.has(key)) {
      out.protoOrOperatorKeys.add(key);
    }

    if (!SPOOFED_TRUST_KEY_RE.test(key)) {
      if (ESCALATION_BOOL_KEY_RE.test(key) && child === true) {
        out.unambiguousPrivilegeKeys.add(key);
      } else if (
        ESCALATION_ROLE_KEY_RE.test(key) &&
        typeof child === 'string' &&
        ESCALATION_ROLE_VALUE_RE.test(child.trim())
      ) {
        out.unambiguousPrivilegeKeys.add(key);
      } else if (ESCALATION_LIST_KEY_RE.test(key) && Array.isArray(child) && child.length > 0) {
        out.unambiguousPrivilegeKeys.add(key);
      }
    }

    if (typeof child === 'number') {
      const leafList = out.numericValues.get(key) ?? [];
      leafList.push(child);
      out.numericValues.set(key, leafList);
      if (fieldPath !== key) {
        const pathList = out.numericValues.get(fieldPath) ?? [];
        pathList.push(child);
        out.numericValues.set(fieldPath, pathList);
      }
    }

    if (isPlainRecord(child) || Array.isArray(child)) {
      inspectJsonTree(child, fieldPath, depth + 1, budget, out);
    }
  }
}

function buildPayloadObservation(enriched: EnrichedEvent): ParsedPayloadObservation {
  const protoOrOperatorKeys = new Set<string>();
  const unambiguousPrivilegeKeys = new Set<string>();
  const numericValues = new Map<string, number[]>();
  const valueKinds = new Map<string, JsonValueKind>();
  const queryBracketObjectKeys = new Set<string>();
  const queryKeySet = new Set<string>();

  const rawBody = enriched.excerpt?.body ?? '';
  const rawQuery = enriched.excerpt?.query ?? '';

  if (UNICODE_PROTO_ESCAPE_RE.test(rawBody) || UNICODE_PROTO_ESCAPE_RE.test(rawQuery)) {
    protoOrOperatorKeys.add(
      /63onstructor/i.test(rawBody) || /63onstructor/i.test(rawQuery) ? 'constructor' : '__proto__',
    );
  }
  if (/^\s*\{[\s\S]*"(?:__proto__|prototype)"\s*:/i.test(rawBody)) {
    if (/"__proto__"\s*:/i.test(rawBody)) protoOrOperatorKeys.add('__proto__');
    if (/"prototype"\s*:/i.test(rawBody)) protoOrOperatorKeys.add('prototype');
  }
  const nanFieldMatch = /"([A-Za-z_][\w]{0,63})"\s*:\s*(?:NaN|-?Infinity)\b/.exec(rawBody);
  if (nanFieldMatch?.[1]) {
    numericValues.set(nanFieldMatch[1], [Number.NaN]);
  }

  for (const entry of parseQueryEntries(rawQuery)) {
    for (let idx = 0; idx < entry.segments.length; idx += 1) {
      const seg = entry.segments[idx]!;
      if (seg === '__proto__' || seg === 'prototype') {
        protoOrOperatorKeys.add(seg);
      } else if (seg === 'constructor' && entry.segments.length > idx + 1) {
        protoOrOperatorKeys.add('constructor');
      } else if (seg.startsWith('$') && DANGEROUS_OPERATOR_KEYS.has(seg)) {
        protoOrOperatorKeys.add(seg);
      }
    }
    if (entry.segments.length > 1) {
      queryBracketObjectKeys.add(entry.segments[0]!);
    }
    const topSeg = entry.segments[0]!;
    if (topSeg.length <= 80) queryKeySet.add(topSeg);
    if (!SPOOFED_TRUST_KEY_RE.test(topSeg)) {
      if (ESCALATION_BOOL_KEY_RE.test(topSeg) && /^(?:true|1)$/i.test(entry.rawValue)) {
        unambiguousPrivilegeKeys.add(topSeg);
      } else if (ESCALATION_ROLE_KEY_RE.test(topSeg) && ESCALATION_ROLE_VALUE_RE.test(entry.rawValue)) {
        unambiguousPrivilegeKeys.add(topSeg);
      }
    }
    if (entry.segments.length === 1 && /^-?\d+(?:\.\d+)?$/.test(entry.rawValue)) {
      const num = Number(entry.rawValue);
      if (Number.isFinite(num)) {
        const list = numericValues.get(topSeg) ?? [];
        list.push(num);
        numericValues.set(topSeg, list);
      }
    }
  }

  const parsedJson = parseRedactedJsonBody(rawBody);
  const topObject = isPlainRecord(parsedJson) ? parsedJson : null;
  const topKeys = topObject
    ? Object.getOwnPropertyNames(topObject).filter((k) => k.length > 0 && k.length <= 80)
    : [];

  if (topObject) {
    for (const key of topKeys) {
      valueKinds.set(key, classifyJsonValue(topObject[key]));
    }
    inspectJsonTree(
      topObject,
      '',
      0,
      { remaining: MAX_JSON_KEYS },
      { protoOrOperatorKeys, unambiguousPrivilegeKeys, numericValues },
    );
  } else if (Array.isArray(parsedJson)) {
    inspectJsonTree(
      parsedJson,
      '',
      0,
      { remaining: MAX_JSON_KEYS },
      { protoOrOperatorKeys, unambiguousPrivilegeKeys, numericValues },
    );
  }

  for (const bracketKey of queryBracketObjectKeys) {
    if (!valueKinds.has(bracketKey)) {
      valueKinds.set(bracketKey, 'object');
    }
  }

  const sortedCleanKeys = topKeys.filter((k) => !SPOOFED_TRUST_KEY_RE.test(k)).sort();
  const keySetSignature = sortedCleanKeys.length > 0 ? sortedCleanKeys.join('\u0000') : null;

  return {
    enriched,
    topObject,
    topKeys,
    queryKeys: [...queryKeySet],
    keySetSignature,
    valueKinds,
    numericValues,
    protoOrOperatorKeys,
    unambiguousPrivilegeKeys,
    queryBracketObjectKeys,
  };
}

interface RouteSchemaStats {
  cleanReferenceObs: ParsedPayloadObservation[];
  priorCleanObs: ParsedPayloadObservation[];
  scalarObsCountByKey: Map<string, number>;
  priorNonScalarByKey: Set<string>;
  positiveCountByKey: Map<string, number>;
  priorPositiveCountByKey: Map<string, number>;
  priorNegativeByKey: Set<string>;
  strictKeySet: Set<string> | null;
}

function buildRouteSchemaStats(
  priorObs: readonly ParsedPayloadObservation[],
  windowObs: readonly ParsedPayloadObservation[],
): RouteSchemaStats {
  const isCleanCandidate = (o: ParsedPayloadObservation): boolean => o.protoOrOperatorKeys.size === 0;
  const priorCleanObs = priorObs.filter(isCleanCandidate);
  const cleanReferenceObs = [...priorCleanObs, ...windowObs.filter(isCleanCandidate)];

  const scalarObsCountByKey = new Map<string, number>();
  const objectObsCountByKey = new Map<string, number>();
  const priorNonScalarByKey = new Set<string>();
  const positiveCountByKey = new Map<string, number>();
  const priorPositiveCountByKey = new Map<string, number>();
  const priorNegativeByKey = new Set<string>();

  for (const obs of priorCleanObs) {
    for (const [key, kind] of obs.valueKinds) {
      if (kind === 'object' || kind === 'array') priorNonScalarByKey.add(key);
    }
    for (const [key, nums] of obs.numericValues) {
      for (const n of nums) {
        if (Number.isFinite(n) && n > 0) {
          priorPositiveCountByKey.set(key, (priorPositiveCountByKey.get(key) ?? 0) + 1);
        } else if (Number.isFinite(n) && n < 0) {
          priorNegativeByKey.add(key);
        }
      }
    }
  }

  for (const obs of cleanReferenceObs) {
    for (const [key, kind] of obs.valueKinds) {
      if (isScalarKind(kind)) {
        scalarObsCountByKey.set(key, (scalarObsCountByKey.get(key) ?? 0) + 1);
      } else if (kind === 'object' || kind === 'array') {
        objectObsCountByKey.set(key, (objectObsCountByKey.get(key) ?? 0) + 1);
      }
    }
    for (const [key, nums] of obs.numericValues) {
      for (const n of nums) {
        if (Number.isFinite(n) && n > 0) {
          positiveCountByKey.set(key, (positiveCountByKey.get(key) ?? 0) + 1);
        }
      }
    }
  }

  for (const [key, objCount] of objectObsCountByKey) {
    const scalarCount = scalarObsCountByKey.get(key) ?? 0;
    if (objCount >= scalarCount) {
      scalarObsCountByKey.delete(key);
    }
  }

  // Strict key-set: >= 4 distinct principals sharing an identical non-empty key-set as the majority shape.
  const principalsBySig = new Map<string, Set<string>>();
  const allBodyPrincipals = new Set<string>();
  for (const obs of cleanReferenceObs) {
    if (!obs.keySetSignature || !obs.enriched.principal) continue;
    allBodyPrincipals.add(obs.enriched.principal);
    const set = principalsBySig.get(obs.keySetSignature) ?? new Set<string>();
    set.add(obs.enriched.principal);
    principalsBySig.set(obs.keySetSignature, set);
  }

  let strictKeySet: Set<string> | null = null;
  let bestCount = 0;
  for (const [sig, principals] of principalsBySig) {
    if (
      principals.size >= BEHAVIORAL_THRESHOLDS.schemaStrictKeysetMinPrincipals &&
      principals.size > allBodyPrincipals.size / 2 &&
      principals.size > bestCount
    ) {
      bestCount = principals.size;
      strictKeySet = new Set(sig.split('\u0000'));
    }
  }

  return {
    cleanReferenceObs,
    priorCleanObs,
    scalarObsCountByKey,
    priorNonScalarByKey,
    positiveCountByKey,
    priorPositiveCountByKey,
    priorNegativeByKey,
    strictKeySet,
  };
}

function detectSchemaPayloadDrift(
  targetId: string,
  baselineEvents: readonly EnrichedEvent[],
  windowEvents: readonly EnrichedEvent[],
): AnomalyCluster[] {
  const priorByRouteMethod = new Map<string, ParsedPayloadObservation[]>();
  const priorByShape = new Map<string, ParsedPayloadObservation[]>();
  const targetBaselineHasPrivKey = new Map<string, Set<string>>();

  for (const item of baselineEvents) {
    if (!isTwoXx(item.event.status)) continue;
    const obs = buildPayloadObservation(item);
    const rmKey = `${item.event.method.toUpperCase()} ${item.shape}`;
    priorByRouteMethod.set(rmKey, [...(priorByRouteMethod.get(rmKey) ?? []), obs]);
    priorByShape.set(item.shape, [...(priorByShape.get(item.shape) ?? []), obs]);
    if (item.principal) {
      for (const k of obs.topKeys) {
        if (PRIVILEGE_META_KEY_RE.test(k)) {
          const pSet = targetBaselineHasPrivKey.get(k.toLowerCase()) ?? new Set<string>();
          pSet.add(item.principal);
          targetBaselineHasPrivKey.set(k.toLowerCase(), pSet);
        }
      }
    }
  }

  const windowByShape = new Map<string, ParsedPayloadObservation[]>();
  const windowByRouteMethod = new Map<string, ParsedPayloadObservation[]>();
  for (const item of windowEvents) {
    if (!isTwoXx(item.event.status)) continue;
    const obs = buildPayloadObservation(item);
    windowByShape.set(item.shape, [...(windowByShape.get(item.shape) ?? []), obs]);
    const rmKey = `${item.event.method.toUpperCase()} ${item.shape}`;
    windowByRouteMethod.set(rmKey, [...(windowByRouteMethod.get(rmKey) ?? []), obs]);
  }

  const statsCache = new Map<string, RouteSchemaStats>();
  const getStats = (method: string, shape: string): RouteSchemaStats => {
    const rmKey = `${method.toUpperCase()} ${shape}`;
    let stats = statsCache.get(rmKey);
    if (!stats) {
      const priorList = priorByRouteMethod.get(rmKey) ?? priorByShape.get(shape) ?? [];
      const winList = windowByRouteMethod.get(rmKey) ?? [];
      stats = buildRouteSchemaStats(priorList, winList);
      statsCache.set(rmKey, stats);
    }
    return stats;
  };

  const clusters: AnomalyCluster[] = [];

  for (const [shape, shapeObs] of windowByShape) {
    const flaggedEvents: WindowEvent[] = [];
    const signals = new Set<string>();
    const driftFields = new Set<string>();
    const principals = new Set<string>();

    for (const obs of shapeObs) {
      const eventSignals: string[] = [];
      const eventDriftFields: string[] = [];
      const hint = obs.enriched.hint;
      const dtoMap = new Map<string, RouteDtoFieldHint>(
        (hint?.dtoFields ?? []).map((f) => [f.name, f]),
      );
      const stats = getStats(obs.enriched.event.method, shape);
      const mutating = isMutatingEvent(obs.enriched.event.method, hint);

      // (a) Dangerous prototype / query-operator injection keys (0 baseline required).
      if (obs.protoOrOperatorKeys.size > 0) {
        eventSignals.push('prototype_or_operator_injection');
        for (const k of obs.protoOrOperatorKeys) eventDriftFields.push(k);
      }

      // (b) Mass-assignment / undeclared DTO or privilege keys.
      for (const key of obs.topKeys) {
        if (SPOOFED_TRUST_KEY_RE.test(key)) continue;
        if (obs.protoOrOperatorKeys.has(key)) continue;

        if (dtoMap.size > 0 && !dtoMap.has(key)) {
          eventSignals.push('undeclared_dto_field');
          eventDriftFields.push(key);
          continue;
        }

        if (PRIVILEGE_META_KEY_RE.test(key) && !dtoMap.has(key)) {
          const cleanWithoutKey = stats.cleanReferenceObs.filter(
            (ref) => ref.enriched.event.id !== obs.enriched.event.id && !ref.topKeys.includes(key),
          );
          if (cleanWithoutKey.length >= BEHAVIORAL_THRESHOLDS.schemaBaselineMinRequests) {
            eventSignals.push('undeclared_privilege_key');
            eventDriftFields.push(key);
            continue;
          }
        }

        if (dtoMap.size === 0 && stats.strictKeySet && !stats.strictKeySet.has(key)) {
          eventSignals.push('undeclared_extra_key');
          eventDriftFields.push(key);
        }
      }

      if (mutating) {
        for (const qKey of obs.queryKeys) {
          if (SPOOFED_TRUST_KEY_RE.test(qKey) || obs.protoOrOperatorKeys.has(qKey) || dtoMap.has(qKey)) {
            continue;
          }
          if (PRIVILEGE_META_KEY_RE.test(qKey)) {
            const cleanWithoutQueryKey = stats.cleanReferenceObs.filter(
              (ref) => ref.enriched.event.id !== obs.enriched.event.id && !ref.queryKeys.includes(qKey),
            );
            if (cleanWithoutQueryKey.length >= BEHAVIORAL_THRESHOLDS.schemaBaselineMinRequests) {
              eventSignals.push('undeclared_privilege_key');
              eventDriftFields.push(qKey);
            }
          }
        }
      }

      // Unbaselined mutating privilege escalation keys (e.g. `isAdmin: true`, `role: "admin"`).
      if (mutating && obs.unambiguousPrivilegeKeys.size > 0) {
        for (const privKey of obs.unambiguousPrivilegeKeys) {
          if (dtoMap.has(privKey)) continue;
          const baselinePrincipalsWithKey =
            targetBaselineHasPrivKey.get(privKey.toLowerCase())?.size ?? 0;
          const otherWindowPrincipalsWithKey = new Set(
            shapeObs
              .filter(
                (other) =>
                  other.enriched.principal !== null &&
                  other.enriched.principal !== obs.enriched.principal &&
                  other.topKeys.includes(privKey),
              )
              .map((other) => other.enriched.principal!),
          ).size;
          if (baselinePrincipalsWithKey < 2 && otherWindowPrincipalsWithKey < 2) {
            eventSignals.push('unbaselined_privilege_escalation');
            eventDriftFields.push(privKey);
          }
        }
      }

      // (c) Scalar -> Object/Array type confusion (or explicit DTO expectedType mismatch).
      for (const [key, kind] of obs.valueKinds) {
        const dtoHint = dtoMap.get(key);
        if (dtoHint?.expectedType) {
          const expected = dtoHint.expectedType;
          const isScalarExpected =
            expected === 'string' || expected === 'number' || expected === 'boolean';
          if (isScalarExpected && (kind === 'object' || kind === 'array')) {
            eventSignals.push('scalar_type_confusion');
            eventDriftFields.push(key);
            continue;
          }
          if (
            obs.topObject &&
            Object.prototype.hasOwnProperty.call(obs.topObject, key) &&
            kind !== 'null' &&
            kind !== expected &&
            !(expected === 'string' && obs.topObject[key] === '[REDACTED]')
          ) {
            eventSignals.push('dto_type_mismatch');
            eventDriftFields.push(key);
            continue;
          }
        } else if (kind === 'object' || kind === 'array') {
          const scalarCount = stats.scalarObsCountByKey.get(key) ?? 0;
          if (
            scalarCount >= BEHAVIORAL_THRESHOLDS.schemaBaselineMinRequests &&
            !stats.priorNonScalarByKey.has(key)
          ) {
            eventSignals.push('scalar_type_confusion');
            eventDriftFields.push(key);
          }
        }
      }

      // (d) Negative / NaN / zero numeric boundary abuse.
      for (const [key, nums] of obs.numericValues) {
        const leafName = key.includes('.') ? key.split('.').at(-1)! : key.replace(/\[\]$/, '');
        const dtoHint = dtoMap.get(key) ?? dtoMap.get(leafName);
        const positiveObs =
          Math.max(stats.positiveCountByKey.get(key) ?? 0, stats.positiveCountByKey.get(leafName) ?? 0);
        const priorPositiveObs = Math.max(
          stats.priorPositiveCountByKey.get(key) ?? 0,
          stats.priorPositiveCountByKey.get(leafName) ?? 0,
        );
        const sawPriorNegative =
          stats.priorNegativeByKey.has(key) || stats.priorNegativeByKey.has(leafName);

        for (const num of nums) {
          if (!Number.isFinite(num)) {
            eventSignals.push('numeric_boundary_abuse');
            eventDriftFields.push(leafName);
            break;
          }
          if (dtoHint?.positiveOnly && num <= 0) {
            eventSignals.push('numeric_boundary_abuse');
            eventDriftFields.push(leafName);
            break;
          }
          if (
            num < 0 &&
            !sawPriorNegative &&
            (positiveObs >= BEHAVIORAL_THRESHOLDS.schemaBaselineMinRequests ||
              (mutating && (priorPositiveObs >= 1 || positiveObs >= 1)))
          ) {
            // Note: `positiveObs` counts strictly `> 0` observations, so the current `num < 0` never counts toward `positiveObs`!
            eventSignals.push('numeric_boundary_abuse');
            eventDriftFields.push(leafName);
            break;
          }
        }
      }

      if (eventSignals.length > 0) {
        flaggedEvents.push(obs.enriched.event);
        for (const s of eventSignals) signals.add(s);
        for (const f of eventDriftFields) {
          if (driftFields.size < MAX_DRIFT_FIELDS) {
            driftFields.add(f.slice(0, 80));
          }
        }
        if (obs.enriched.principal) principals.add(obs.enriched.principal);
      }
    }

    if (flaggedEvents.length > 0) {
      clusters.push(
        buildBehavioralCluster(targetId, 'schema_payload_drift', shape, flaggedEvents, {
          behavioralSignals: [...signals],
          driftFields: [...driftFields],
          ...(principals.size > 0 ? { principals: principals.size } : {}),
        }),
      );
    }
  }

  return clusters;
}

// ---------------------------------------------------------------------------
// 3. bola_enumeration
// ---------------------------------------------------------------------------

function extractExplicitTargetIdToken(excerpt: NormalizedExcerpt | null): string | null {
  if (!excerpt) return null;
  for (const entry of parseQueryEntries(excerpt.query)) {
    const key = entry.segments.at(-1)!;
    if (
      TARGET_ID_PARAM_KEY_RE.test(key) &&
      entry.rawValue &&
      entry.rawValue !== '[REDACTED]' &&
      !entry.rawValue.startsWith('<')
    ) {
      return `q:${key}=${entry.rawValue.slice(0, 64)}`;
    }
  }
  const parsed = parseRedactedJsonBody(excerpt.body);
  if (isPlainRecord(parsed)) {
    for (const key of Object.getOwnPropertyNames(parsed)) {
      if (!TARGET_ID_PARAM_KEY_RE.test(key)) continue;
      const val = parsed[key];
      if (
        (typeof val === 'string' || typeof val === 'number') &&
        String(val) !== '[REDACTED]' &&
        !String(val).startsWith('<')
      ) {
        return `b:${key}=${String(val).slice(0, 64)}`;
      }
    }
  }
  return null;
}

function detectBolaEnumeration(
  targetId: string,
  baselineEvents: readonly EnrichedEvent[],
  windowEvents: readonly EnrichedEvent[],
): AnomalyCluster[] {
  const byShape = new Map<string, EnrichedEvent[]>();
  for (const item of windowEvents) {
    const isParameterized = item.shape.includes(':id') || item.hint?.parameterized === true;
    if (!isParameterized) continue;
    if (!item.principal) continue;
    if (!isTwoXx(item.event.status) && item.event.status !== 404) continue;
    byShape.set(item.shape, [...(byShape.get(item.shape) ?? []), item]);
  }

  // Track resources exclusively accessed by single baseline/legit principals to enrich signals.
  const ownersByResource = new Map<string, Set<string>>();
  for (const item of [...baselineEvents, ...windowEvents]) {
    if (!item.principal || !isTwoXx(item.event.status)) continue;
    if (!item.shape.includes(':id') && item.hint?.parameterized !== true) continue;
    if (MASKED_PATH_SEGMENT_RE.test(item.normalizedPath)) continue;
    const set = ownersByResource.get(item.normalizedPath) ?? new Set<string>();
    set.add(item.principal);
    ownersByResource.set(item.normalizedPath, set);
  }

  const clusters: AnomalyCluster[] = [];

  for (const [shape, items] of byShape) {
    const byPrincipal = new Map<string, EnrichedEvent[]>();
    for (const item of items) {
      byPrincipal.set(item.principal!, [...(byPrincipal.get(item.principal!) ?? []), item]);
    }

    const offenderEvents: WindowEvent[] = [];
    const offenderPrincipals = new Set<string>();
    const signals = new Set<string>();
    let maxDistinctTargets = 0;

    for (const [principal, principalItems] of byPrincipal) {
      const twoXxCount = principalItems.filter((i) => isTwoXx(i.event.status)).length;
      if (twoXxCount < 1) continue;

      const notFoundCount = principalItems.filter((i) => i.event.status === 404).length;
      const distinctTargetSet = new Set<string>();
      let sawMaskedPath = false;
      let touchedOtherPrincipalResource = false;

      for (const item of principalItems) {
        const masked = MASKED_PATH_SEGMENT_RE.test(item.normalizedPath);
        if (masked) sawMaskedPath = true;
        const extraToken = extractExplicitTargetIdToken(item.excerpt);
        const resourceKey = extraToken ? `${item.normalizedPath}?${extraToken}` : item.normalizedPath;
        distinctTargetSet.add(resourceKey);

        const owners = ownersByResource.get(item.normalizedPath);
        if (owners && owners.size > 1) {
          touchedOtherPrincipalResource = true;
        }
      }

      const distinctCount = distinctTargetSet.size;
      const diversity = distinctCount / principalItems.length;

      const unmaskedSweep =
        distinctCount >= BEHAVIORAL_THRESHOLDS.bolaMinDistinctTargets &&
        diversity >= BEHAVIORAL_THRESHOLDS.bolaMinTargetDiversity;
      const maskedMixedSweep =
        sawMaskedPath &&
        principalItems.length >= BEHAVIORAL_THRESHOLDS.bolaMinDistinctTargets &&
        twoXxCount >= BEHAVIORAL_THRESHOLDS.bolaMaskedMixedMin2xx &&
        notFoundCount >= BEHAVIORAL_THRESHOLDS.bolaMaskedMixedMin404;

      if (!unmaskedSweep && !maskedMixedSweep) continue;

      offenderPrincipals.add(principal);
      for (const item of principalItems) offenderEvents.push(item.event);
      if (unmaskedSweep) {
        signals.add('high_cardinality_id_sweep');
        if (distinctCount > maxDistinctTargets) maxDistinctTargets = distinctCount;
      }
      if (maskedMixedSweep) {
        signals.add('masked_id_2xx_404_sweep');
        const lowerBound = Math.max(distinctCount, twoXxCount + 1);
        if (lowerBound > maxDistinctTargets) maxDistinctTargets = lowerBound;
      }
      if (touchedOtherPrincipalResource) {
        signals.add('cross_principal_resource_access');
      }
    }

    if (offenderEvents.length > 0) {
      clusters.push(
        buildBehavioralCluster(targetId, 'bola_enumeration', shape, offenderEvents, {
          behavioralSignals: [...signals],
          principals: offenderPrincipals.size,
          distinctTargets: maxDistinctTargets,
        }),
      );
    }
  }

  return clusters;
}

// ---------------------------------------------------------------------------
// 4. trust_sequence_drift
// ---------------------------------------------------------------------------

function collectSpoofedTrustMarkers(excerpt: NormalizedExcerpt | null): string[] {
  if (!excerpt) return [];
  const markers = new Set<string>();

  for (const [headerName, headerVal] of Object.entries(excerpt.headers)) {
    if (SPOOFED_TRUST_KEY_RE.test(headerName.trim()) && headerVal.trim() !== '') {
      markers.add(headerName.trim().toLowerCase());
    }
  }

  if (excerpt.contentType && SPOOFED_TRUST_HEADER_TEXT_RE.test(excerpt.contentType)) {
    const match = SPOOFED_TRUST_HEADER_TEXT_RE.exec(excerpt.contentType);
    if (match?.[0]) markers.add(match[0].toLowerCase());
  }

  for (const entry of parseQueryEntries(excerpt.query)) {
    for (const seg of entry.segments) {
      if (
        SPOOFED_TRUST_KEY_RE.test(seg) &&
        !/^(?:false|0)$/i.test(entry.rawValue)
      ) {
        markers.add(seg);
      }
    }
  }
  if (markers.size === 0 && SPOOFED_TRUST_HEADER_TEXT_RE.test(excerpt.query)) {
    const match = SPOOFED_TRUST_HEADER_TEXT_RE.exec(excerpt.query);
    if (match?.[0]) markers.add(match[0].toLowerCase());
  }

  const parsed = parseRedactedJsonBody(excerpt.body);
  const scanObj = (val: unknown, depth: number, budget: { remaining: number }): void => {
    if (depth > MAX_JSON_DEPTH || budget.remaining <= 0) return;
    if (Array.isArray(val)) {
      for (const item of val.slice(0, 20)) scanObj(item, depth + 1, budget);
      return;
    }
    if (!isPlainRecord(val)) return;
    for (const key of Object.getOwnPropertyNames(val)) {
      if (budget.remaining <= 0) break;
      budget.remaining -= 1;
      const child = val[key];
      if (SPOOFED_TRUST_KEY_RE.test(key) && child !== false && child !== 'false' && child !== 0) {
        markers.add(key);
      }
      if (isPlainRecord(child) || Array.isArray(child)) {
        scanObj(child, depth + 1, budget);
      }
    }
  };
  if (parsed !== undefined) {
    scanObj(parsed, 0, { remaining: MAX_JSON_KEYS });
  } else if (SPOOFED_TRUST_HEADER_TEXT_RE.test(excerpt.body)) {
    const match = SPOOFED_TRUST_HEADER_TEXT_RE.exec(excerpt.body);
    if (match?.[0]) markers.add(match[0].toLowerCase());
  }

  return [...markers];
}

function detectTrustSequenceDrift(
  targetId: string,
  baselineEvents: readonly EnrichedEvent[],
  windowEvents: readonly EnrichedEvent[],
): AnomalyCluster[] {
  const flaggedByShape = new Map<
    string,
    {
      eventsById: Map<string, WindowEvent>;
      signals: Set<string>;
      reasons: string[];
      principals: Set<string>;
    }
  >();

  const recordFlag = (
    shape: string,
    event: WindowEvent,
    principal: string | null,
    signal: string,
    reason: string,
  ): void => {
    let bucket = flaggedByShape.get(shape);
    if (!bucket) {
      bucket = { eventsById: new Map(), signals: new Set(), reasons: [], principals: new Set() };
      flaggedByShape.set(shape, bucket);
    }
    bucket.eventsById.set(event.id, event);
    bucket.signals.add(signal);
    if (!bucket.reasons.includes(reason) && bucket.reasons.length < 3) {
      bucket.reasons.push(reason);
    }
    if (principal) bucket.principals.add(principal);
  };

  // (a) Spoofed internal / proxy trust indicators on any 2xx request in the window.
  for (const item of windowEvents) {
    if (!isTwoXx(item.event.status)) continue;
    const markers = collectSpoofedTrustMarkers(item.excerpt);
    if (markers.length > 0) {
      recordFlag(
        item.shape,
        item.event,
        item.principal,
        'spoofed_internal_trust_indicator',
        `External ingress carried internal trust indicator (${markers.slice(0, 4).join(', ')})`,
      );
    }
  }

  // (b) Workflow prerequisite step bypass on mutating 2xx routes.
  const timeline = [...baselineEvents, ...windowEvents]
    .map((item, idx) => ({ item, idx }))
    .sort((a, b) => {
      const aFinite = Number.isFinite(a.item.timestampMs);
      const bFinite = Number.isFinite(b.item.timestampMs);
      if (aFinite && bFinite && a.item.timestampMs !== b.item.timestampMs) {
        return a.item.timestampMs - b.item.timestampMs;
      }
      return a.idx - b.idx;
    })
    .map((entry) => entry.item);

  const historyByPrincipal = new Map<string, EnrichedEvent[]>();
  for (const item of timeline) {
    if (!item.principal) continue;
    const list = historyByPrincipal.get(item.principal) ?? [];
    list.push(item);
    historyByPrincipal.set(item.principal, list);
  }

  const windowEventIds = new Set(windowEvents.map((w) => w.event.id));
  const mutatingByRoute = new Map<string, EnrichedEvent[]>();
  for (const item of timeline) {
    if (!isTwoXx(item.event.status)) continue;
    if (!isMutatingEvent(item.event.method, item.hint)) continue;
    if (!item.principal) continue;
    const rmKey = `${item.event.method.toUpperCase()}\u0000${item.shape}`;
    mutatingByRoute.set(rmKey, [...(mutatingByRoute.get(rmKey) ?? []), item]);
  }

  for (const [rmKey, routeTimelineItems] of mutatingByRoute) {
    const [methodLabel, shape] = rmKey.split('\u0000') as [string, string];
    const hint = routeTimelineItems.find((i) => i.hint !== undefined)?.hint;
    const prereqSet =
      hint?.prerequisitePaths && hint.prerequisitePaths.length > 0
        ? new Set(hint.prerequisitePaths.map((p) => normalizePrerequisitePath(p)))
        : null;

    if (prereqSet && prereqSet.size > 0) {
      for (const item of routeTimelineItems) {
        if (!windowEventIds.has(item.event.id)) continue;
        const pHistory = historyByPrincipal.get(item.principal!) ?? [];
        const selfIdx = pHistory.indexOf(item);
        const priorSlice = selfIdx >= 0 ? pHistory.slice(0, selfIdx) : [];
        const calledPrereq = priorSlice.some(
          (prev) => prev.event.status >= 200 && prev.event.status < 400 && prereqSet.has(prev.shape),
        );
        if (!calledPrereq) {
          recordFlag(
            shape,
            item.event,
            item.principal,
            'prerequisite_step_bypass',
            `Missing prerequisite step (${[...prereqSet].join(' | ')}) before ${methodLabel} ${shape}`,
          );
        }
      }
      continue;
    }

    // Learned read-before-write prerequisite across >= 3 distinct baseline principals.
    const firstMutByPrincipal = new Map<string, EnrichedEvent>();
    for (const item of routeTimelineItems) {
      if (!firstMutByPrincipal.has(item.principal!)) {
        firstMutByPrincipal.set(item.principal!, item);
      }
    }
    if (firstMutByPrincipal.size <= BEHAVIORAL_THRESHOLDS.sequenceMinBaselinePrincipals) continue;

    const principalsWithPriorRead = new Set<string>();
    const principalsWithOtherPrior = new Set<string>();
    const principalsWithZeroPrior = new Set<string>();

    for (const [principal, firstMut] of firstMutByPrincipal) {
      const pHistory = historyByPrincipal.get(principal) ?? [];
      const selfIdx = pHistory.indexOf(firstMut);
      const priorSlice = selfIdx >= 0 ? pHistory.slice(0, selfIdx) : [];
      if (priorSlice.length === 0) {
        principalsWithZeroPrior.add(principal);
      } else if (
        priorSlice.some(
          (prev) =>
            READ_METHODS.has(prev.event.method.toUpperCase()) &&
            prev.event.status >= 200 &&
            prev.event.status < 400,
        )
      ) {
        principalsWithPriorRead.add(principal);
      } else {
        principalsWithOtherPrior.add(principal);
      }
    }

    if (
      principalsWithPriorRead.size >= BEHAVIORAL_THRESHOLDS.sequenceMinBaselinePrincipals &&
      principalsWithOtherPrior.size === 0 &&
      principalsWithZeroPrior.size > 0 &&
      principalsWithPriorRead.size > principalsWithZeroPrior.size
    ) {
      for (const item of routeTimelineItems) {
        if (!windowEventIds.has(item.event.id)) continue;
        if (!principalsWithZeroPrior.has(item.principal!)) continue;
        // Ensure this principal still has zero prior requests before this specific mutating call (or only same-route calls).
        const pHistory = historyByPrincipal.get(item.principal!) ?? [];
        const selfIdx = pHistory.indexOf(item);
        const priorOtherRoutes = (selfIdx >= 0 ? pHistory.slice(0, selfIdx) : []).filter(
          (prev) => prev.shape !== shape || prev.event.method.toUpperCase() !== methodLabel,
        );
        if (priorOtherRoutes.length === 0) {
          recordFlag(
            shape,
            item.event,
            item.principal,
            'workflow_sequence_bypass',
            `Direct mutating call to ${methodLabel} ${shape} with 0 prior requests while ${principalsWithPriorRead.size} baseline principals executed prior read steps`,
          );
        }
      }
    }
  }

  const clusters: AnomalyCluster[] = [];
  for (const [shape, bucket] of flaggedByShape) {
    clusters.push(
      buildBehavioralCluster(targetId, 'trust_sequence_drift', shape, [...bucket.eventsById.values()], {
        behavioralSignals: [...bucket.signals],
        bypassReason: bucket.reasons.join('; ').slice(0, 400),
        ...(bucket.principals.size > 0 ? { principals: bucket.principals.size } : {}),
      }),
    );
  }
  return clusters;
}

/**
 * Runs all 4 general-purpose `2xx` behavioral detectors over unblocked gateway traffic.
 */
export function detectBehavioralAnomalies(input: BehavioralDetectionInput): AnomalyCluster[] {
  const windowEnriched = enrichEvents(input.events, input.graphHints);
  if (windowEnriched.length === 0) return [];
  const baselineEnriched = input.baselineEvents
    ? enrichEvents(input.baselineEvents, input.graphHints)
    : [];

  return [
    ...detectConcurrencyRaceBurst(input.targetId, windowEnriched),
    ...detectSchemaPayloadDrift(input.targetId, baselineEnriched, windowEnriched),
    ...detectBolaEnumeration(input.targetId, baselineEnriched, windowEnriched),
    ...detectTrustSequenceDrift(input.targetId, baselineEnriched, windowEnriched),
  ];
}
