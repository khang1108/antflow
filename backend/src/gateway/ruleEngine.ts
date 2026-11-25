import { ValidationError } from '../core/errors';
import type { GatewayRule, GatewayRuleMatcher } from '../modules/security-engine/contracts/incident';

/** Upper bound of text a matcher regex is run against (limits ReDoS blast radius). */
const MAX_VIEW_CHARS = 64 * 1024;

export interface GatewayRequestView {
  method: string;
  /** Raw path without the query string, as forwarded to the upstream. */
  path: string;
  /** Raw query string without the leading '?'. */
  query: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

interface CompiledMatcher {
  location: GatewayRuleMatcher['location'];
  regex: RegExp;
}

export interface CompiledRule {
  rule: GatewayRule;
  path: string;
  matchers: CompiledMatcher[];
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return value;
  }
}

/** Decoded, slash-collapsed path without trailing slash; used for both rule and request paths. */
export function normalizePath(path: string): string {
  const decoded = safeDecode(path).replace(/\/{2,}/g, '/');
  const trimmed = decoded.length > 1 && decoded.endsWith('/') ? decoded.slice(0, -1) : decoded;
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** Compiles once; an invalid pattern rejects the whole rule set so nothing is half-applied. */
export function compileRules(rules: readonly GatewayRule[]): CompiledRule[] {
  return rules.map((rule) => ({
    rule,
    path: normalizePath(rule.path),
    matchers: rule.matchers.map((m) => {
      try {
        return { location: m.location, regex: new RegExp(m.pattern, 'i') };
      } catch {
        throw new ValidationError(`Gateway rule ${rule.id} has an invalid pattern`);
      }
    }),
  }));
}

function bodyViews(body: Buffer): string[] {
  if (body.length === 0) return [];
  const raw = body.subarray(0, MAX_VIEW_CHARS).toString('utf8');
  const views = [raw];
  // Canonical re-serialisation defeats whitespace / unicode-escape variants of the same JSON.
  try {
    views.push(JSON.stringify(JSON.parse(raw)));
  } catch {
    views.push(safeDecode(raw));
  }
  return views;
}

/** JSON re-serialisation of a value that parses as an object/array; null otherwise. */
function canonicalJson(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    return JSON.stringify(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

function headerViews(headers: GatewayRequestView['headers']): string[] {
  const lines: string[] = [];
  const canonical: string[] = [];
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) {
      lines.push(`${name.toLowerCase()}: ${v}`);
      const json = canonicalJson(v);
      if (json) canonical.push(`${name.toLowerCase()}: ${json}`);
    }
  }
  return [lines.join('\n').slice(0, MAX_VIEW_CHARS), canonical.join('\n').slice(0, MAX_VIEW_CHARS)];
}

function queryViews(query: string): string[] {
  const raw = query.slice(0, MAX_VIEW_CHARS);
  const views = [raw, safeDecode(raw)];
  for (const value of new URLSearchParams(raw).values()) {
    const json = canonicalJson(value);
    if (json) views.push(json);
  }
  return views;
}

/** First rule whose method + exact path match and ANY matcher hits; null when the request passes. */
export function matchRules(compiled: readonly CompiledRule[], req: GatewayRequestView): GatewayRule | null {
  if (compiled.length === 0) return null;
  const path = normalizePath(req.path);
  const method = req.method.toUpperCase();
  let views: Record<GatewayRuleMatcher['location'], string[]> | undefined;
  for (const c of compiled) {
    if (c.path !== path) continue;
    if (c.rule.method !== null && c.rule.method !== method) continue;
    views ??= {
      body: bodyViews(req.body),
      query: queryViews(req.query),
      header: headerViews(req.headers),
      path: [path],
    };
    for (const m of c.matchers) {
      if (views[m.location].some((v) => m.regex.test(v))) return c.rule;
    }
  }
  return null;
}
