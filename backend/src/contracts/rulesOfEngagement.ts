import { z } from 'zod';

/**
 * Design §10 row 2: rules of engagement, per target, set by a security engineer and enforced in code
 * on every campaign probe and every judge probe. A refused request is never sent; the caller gets
 * the reason.
 *
 * Route patterns: an optional method, then a path where `*` matches one segment, `**` the rest,
 * and `:name` one segment (`GET /admin/**`, `/users/:id`, `POST /payments/*`). Query strings are
 * ignored when matching.
 */

const ROUTE_PATTERN_REGEX = /^(?:(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+)?(\/[A-Za-z0-9._~:*\-/{}]*)$/;
export const routePatternSchema = z.string().trim().max(300).regex(ROUTE_PATTERN_REGEX, 'route pattern: optional METHOD then /path with *, ** or :param');

export const roeIntensitySchema = z.enum(['low', 'standard', 'high']);
export type RoeIntensity = z.infer<typeof roeIntensitySchema>;

/** Per-probe-call caps by intensity: total requests (concurrency copies count) and burst width. */
export const INTENSITY_LIMITS: Record<RoeIntensity, { maxRequestsPerCall: number; maxConcurrency: number }> = {
  low: { maxRequestsPerCall: 10, maxConcurrency: 2 },
  standard: { maxRequestsPerCall: 40, maxConcurrency: 10 },
  high: { maxRequestsPerCall: 120, maxConcurrency: 50 },
};

/** Same shape as manifest `testPrincipals`: header -> env var name in the target's vaulted env. */
export const fallbackPrincipalSchema = z.object({
  name: z.string().trim().regex(/^[a-z0-9_]{1,40}$/, 'principal name must be lowercase snake_case'),
  description: z.string().trim().min(1).max(300),
  headersFromEnv: z.record(z.string().trim().min(1).max(80), z.string().trim().regex(/^[A-Z][A-Z0-9_]{0,79}$/, 'must be an env var name')),
  ownedObjects: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
});

export const rulesOfEngagementSchema = z
  .object({
    /** Empty = every route is in scope (except `outOfScope`). */
    inScope: z.array(routePatternSchema).max(100).default([]),
    outOfScope: z.array(routePatternSchema).max(100).default([]),
    rateLimitPerMinute: z.number().int().min(1).max(3000).default(300),
    intensity: roeIntensitySchema.default('standard'),
    fallbackPrincipals: z.array(fallbackPrincipalSchema).max(10).default([]),
  })
  .strict();
export type RulesOfEngagement = z.infer<typeof rulesOfEngagementSchema>;

export const DEFAULT_RULES_OF_ENGAGEMENT: RulesOfEngagement = rulesOfEngagementSchema.parse({});

function patternToRegex(pathPattern: string): RegExp {
  const parts = pathPattern.split('/').map((segment) => {
    if (segment === '**') return '.*';
    if (segment === '*' || /^:[A-Za-z_][A-Za-z0-9_]*$/.test(segment) || /^\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(segment)) return '[^/]+';
    return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  });
  return new RegExp(`^${parts.join('/').replace(/\/\.\*$/, '(?:/.*)?')}/?$`);
}

export function routeMatches(pattern: string, method: string, path: string): boolean {
  const match = ROUTE_PATTERN_REGEX.exec(pattern.trim());
  if (!match) return false;
  const [, patternMethod, pathPattern] = match;
  if (patternMethod && patternMethod !== method.toUpperCase()) return false;
  const bare = path.split('?')[0]!.split('#')[0]!;
  return patternToRegex(pathPattern!).test(bare);
}

export interface RoeRequest {
  method: string;
  path: string;
  concurrency?: number;
}

/** Pure scope + intensity check for one probe call. Returns the refusal reason, or null. */
export function roeViolation(rules: RulesOfEngagement, requests: readonly RoeRequest[]): string | null {
  const limits = INTENSITY_LIMITS[rules.intensity];
  let total = 0;
  for (const request of requests) {
    const label = `${request.method.toUpperCase()} ${request.path}`;
    const excluded = rules.outOfScope.find((p) => routeMatches(p, request.method, request.path));
    if (excluded) return `${label} is out of scope (rules of engagement: ${excluded})`;
    if (rules.inScope.length > 0 && !rules.inScope.some((p) => routeMatches(p, request.method, request.path))) {
      return `${label} is not in the target's in-scope routes (rules of engagement)`;
    }
    const copies = request.concurrency ?? 1;
    if (copies > limits.maxConcurrency) {
      return `${label}: concurrency ${copies} exceeds the ${rules.intensity} intensity limit of ${limits.maxConcurrency}`;
    }
    total += copies;
  }
  if (total > limits.maxRequestsPerCall) {
    return `${total} requests in one probe exceed the ${rules.intensity} intensity limit of ${limits.maxRequestsPerCall}`;
  }
  return null;
}

/** Sliding one-minute window per target; `take` refuses instead of queuing. */
export class RoeRateLimiter {
  private readonly sent = new Map<string, number[]>();

  constructor(private readonly nowMs: () => number) {}

  take(targetId: string, rules: RulesOfEngagement, count: number): string | null {
    const now = this.nowMs();
    const recent = (this.sent.get(targetId) ?? []).filter((t) => now - t < 60_000);
    if (recent.length + count > rules.rateLimitPerMinute) {
      this.sent.set(targetId, recent);
      return `rate limit: ${targetId} allows ${rules.rateLimitPerMinute} request(s) per minute (rules of engagement); ${recent.length} sent in the last minute`;
    }
    for (let i = 0; i < count; i += 1) recent.push(now);
    this.sent.set(targetId, recent);
    return null;
  }
}
