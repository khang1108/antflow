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

function headerView(headers: GatewayRequestView['headers']): string {
  const lines: string[] = [];
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) lines.push(`${name.toLowerCase()}: ${v}`);
  }
  return lines.join('\n').slice(0, MAX_VIEW_CHARS);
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
      query: [req.query.slice(0, MAX_VIEW_CHARS), safeDecode(req.query.slice(0, MAX_VIEW_CHARS))],
      header: [headerView(req.headers)],
      path: [path],
    };
    for (const m of c.matchers) {
      if (views[m.location].some((v) => m.regex.test(v))) return c.rule;
    }
  }
  return null;
}
