import { randomBytes } from 'node:crypto';
import { lt } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client';
import { trafficEvents } from '../db/schema';
import { ValidationError } from '../core/errors';
import type { Clock, TokenGenerator } from '../core/security/ports';
import type {
  DemoActor,
  DeploymentVariant,
  GatewayRule,
  VariantMetrics,
} from '../engine/contracts/incident';
import { createSecretRedactor, type SecretRedactor } from '../engine/guardrails/secretRedactor';
import { buildRequestExcerpt, sliceRequest, type RawRequestSlice } from '../monitoring/requestExcerpt';
import { createMetricsWindow, type MetricsWindow } from './metricsWindow';
import { maskPii } from './piiMasker';
import { compileRules, matchRules, normalizePath, type CompiledRule, type GatewayRequestView } from './ruleEngine';
import { createProbeTokenSigner, derivePrincipalKey, pickVariant } from './trafficSplit';

export interface CandidateUpstream {
  url: URL;
  /** The rollout this candidate belongs to: salts the sticky split and scopes probe tokens. */
  rolloutId: string;
}

export interface GatewayUpstreams {
  stable: URL;
  candidate?: CandidateUpstream | null;
  /** "METHOD /path" entries from the target manifest; feed businessSuccessPct. */
  businessRoutes?: readonly string[];
}

export interface GatewayRouteStatus {
  orgId: string;
  targetId: string;
  stable: string;
  candidate: string | null;
  rolloutId: string | null;
  weightPct: number;
  ruleIds: string[];
}

export type RouteDecision =
  | { kind: 'unknown_target' }
  | { kind: 'blocked'; rule: GatewayRule }
  | { kind: 'forward'; variant: DeploymentVariant; upstream: URL; probe: boolean };

export interface RequestOutcome {
  orgId: string;
  targetId: string;
  method: string;
  path: string;
  variant: DeploymentVariant | null;
  status: number;
  latencyMs: number;
  blockedByRuleId: string | null;
  demoActor: DemoActor | null;
  probe: boolean;
  /** Request content for the excerpt; sliced to a bounded copy synchronously, redacted at flush. */
  request?: RequestContent;
}

export interface RequestContent {
  query: string;
  contentType: string | string[] | undefined;
  authorization: string | string[] | undefined;
  headers?: Readonly<Record<string, string | string[] | undefined>>;
  clientIp: string;
  body: Buffer;
}

/** In-process control surface of the Shield Gateway. Every call is scoped by (orgId, targetId). */
export interface GatewayControl {
  setUpstreams(orgId: string, targetId: string, upstreams: GatewayUpstreams): void;
  /** Takes effect on the very next request (single in-memory write). */
  setWeight(orgId: string, targetId: string, weightPct: number): void;
  setRules(orgId: string, targetId: string, rules: readonly GatewayRule[]): void;
  getWindow(orgId: string, targetId: string, variant: DeploymentVariant, seconds: number): VariantMetrics;
  countSince(orgId: string, targetId: string, variant: DeploymentVariant, sinceMs: number): number;
  issueProbeToken(rolloutId: string): string;
  status(orgId: string, targetId: string): GatewayRouteStatus | null;
  activeRuleIds(orgId: string, targetId: string): string[];
  /** Every (org, target) the gateway currently routes. */
  listRoutes(): { orgId: string; targetId: string }[];
  removeTarget(orgId: string, targetId: string): void;
  /** Gateway server hooks. */
  decide(orgId: string, targetId: string, req: GatewayRequestView, clientIp: string): RouteDecision;
  recordOutcome(outcome: RequestOutcome): void;
  start(): void;
  stop(): Promise<void>;
}

interface RouteState {
  orgId: string;
  targetId: string;
  stable: URL;
  candidate: CandidateUpstream | null;
  salt: string;
  weightPct: number;
  rules: CompiledRule[];
  business: Set<string>;
  metrics: MetricsWindow;
}

export interface GatewayControlOptions {
  dbClient: DatabaseClient;
  clock: Clock;
  tokenGenerator: TokenGenerator;
  /** Called on every blocked request (R3 counts detection-rule hits). */
  onRuleHit?: (input: { orgId: string; targetId: string; ruleId: string; atIso: string }) => void;
  flushIntervalMs?: number;
  retentionMs?: number;
  /** Applied to request excerpts at flush time (after PII masking). */
  redactor?: SecretRedactor;
}

const PROBE_HEADER = 'x-antflow-probe';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const DEFAULT_RETENTION_MS = 24 * 60 * 60_000;
const MAX_QUEUE = 50_000;

type QueuedEvent = typeof trafficEvents.$inferInsert & { raw: RawRequestSlice | null };

function routeKey(orgId: string, targetId: string): string {
  return `${orgId}\u0000${targetId}`;
}

function businessKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${normalizePath(path)}`;
}

function assertHttpUrl(url: URL) {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ValidationError('Gateway upstream must be http(s)');
  }
}

export function createGatewayControl(options: GatewayControlOptions): GatewayControl {
  const routes = new Map<string, RouteState>();
  /** Rules live apart from upstreams so containment can be armed before the target is deployed. */
  const rulesByRoute = new Map<string, CompiledRule[]>();
  const probes = createProbeTokenSigner();
  const retentionMs = options.retentionMs ?? DEFAULT_RETENTION_MS;
  const redactor = options.redactor ?? createSecretRedactor();
  /** Salts excerpt principal hashes; per process, so pseudonyms do not survive a restart. */
  const principalSalt = randomBytes(16).toString('hex');
  let queue: QueuedEvent[] = [];
  let flushTimer: ReturnType<typeof setInterval> | undefined;
  let purgeTimer: ReturnType<typeof setInterval> | undefined;
  let flushing: Promise<void> | undefined;

  /** Redaction happens here, in the async batch flush, never in the request handler. */
  function toRow({ raw, ...row }: QueuedEvent): typeof trafficEvents.$inferInsert {
    if (!raw) return row;
    try {
      return { ...row, requestExcerpt: buildRequestExcerpt(raw, redactor) };
    } catch {
      return row;
    }
  }

  function requireRoute(orgId: string, targetId: string): RouteState {
    const route = routes.get(routeKey(orgId, targetId));
    if (!route) throw new ValidationError(`Gateway has no upstream configured for target ${targetId}`);
    return route;
  }

  async function flush() {
    if (queue.length === 0) return;
    const batch = queue.map(toRow);
    queue = [];
    try {
      for (let i = 0; i < batch.length; i += 500) {
        await options.dbClient.db.insert(trafficEvents).values(batch.slice(i, i + 500));
      }
    } catch {
      // Traffic history is best effort; live metrics stay in memory regardless.
    }
  }

  async function purge() {
    try {
      await options.dbClient.db.delete(trafficEvents).where(lt(trafficEvents.expiresAt, options.clock.now().toISOString()));
    } catch {
      // Retried on the next purge tick.
    }
  }

  return {
    setUpstreams(orgId, targetId, upstreams) {
      assertHttpUrl(upstreams.stable);
      if (upstreams.candidate) assertHttpUrl(upstreams.candidate.url);
      const key = routeKey(orgId, targetId);
      const existing = routes.get(key);
      const previousRollout = existing?.candidate?.rolloutId ?? null;
      const nextRollout = upstreams.candidate?.rolloutId ?? null;
      if (previousRollout && previousRollout !== nextRollout) probes.revoke(previousRollout);
      const sameRollout = existing !== undefined && previousRollout === nextRollout;
      routes.set(key, {
        orgId,
        targetId,
        stable: upstreams.stable,
        candidate: upstreams.candidate ?? null,
        // A new candidate starts at 0% with a fresh salt; candidate removal forces 0%.
        salt: sameRollout ? existing.salt : randomBytes(16).toString('hex'),
        weightPct: sameRollout && nextRollout ? existing.weightPct : 0,
        rules: rulesByRoute.get(key) ?? [],
        business: new Set(
          (upstreams.businessRoutes ?? []).map((entry) => {
            const [method, ...rest] = entry.trim().split(/\s+/);
            return businessKey(method ?? '', rest.join(' '));
          }),
        ),
        // Fresh window only when a new rollout's candidate appears; removing the candidate keeps
        // history so M6 (candidate requests before rollback) can still be read afterwards.
        metrics: existing && (sameRollout || nextRollout === null) ? existing.metrics : createMetricsWindow(),
      });
    },
    setWeight(orgId, targetId, weightPct) {
      const route = requireRoute(orgId, targetId);
      if (!Number.isFinite(weightPct) || weightPct < 0 || weightPct > 100) {
        throw new ValidationError('weightPct must be within 0..100');
      }
      if (weightPct > 0 && !route.candidate) throw new ValidationError('Cannot shift traffic without a candidate upstream');
      route.weightPct = weightPct;
    },
    setRules(orgId, targetId, rules) {
      const key = routeKey(orgId, targetId);
      const compiled = compileRules(rules);
      rulesByRoute.set(key, compiled);
      const route = routes.get(key);
      if (route) route.rules = compiled;
    },
    getWindow(orgId, targetId, variant, seconds) {
      return requireRoute(orgId, targetId).metrics.get(variant, seconds, options.clock.now().getTime());
    },
    countSince(orgId, targetId, variant, sinceMs) {
      return requireRoute(orgId, targetId).metrics.countSince(variant, sinceMs);
    },
    issueProbeToken(rolloutId) {
      return probes.issue(rolloutId, options.clock.now().getTime());
    },
    status(orgId, targetId) {
      const route = routes.get(routeKey(orgId, targetId));
      if (!route) return null;
      return {
        orgId,
        targetId,
        stable: route.stable.toString(),
        candidate: route.candidate?.url.toString() ?? null,
        rolloutId: route.candidate?.rolloutId ?? null,
        weightPct: route.weightPct,
        ruleIds: route.rules.map((r) => r.rule.id),
      };
    },
    activeRuleIds(orgId, targetId) {
      return (rulesByRoute.get(routeKey(orgId, targetId)) ?? []).map((r) => r.rule.id);
    },
    removeTarget(orgId, targetId) {
      const route = routes.get(routeKey(orgId, targetId));
      if (route?.candidate) probes.revoke(route.candidate.rolloutId);
      // Rules stay armed: removing an upstream must never lift containment.
      routes.delete(routeKey(orgId, targetId));
    },
    listRoutes() {
      return [...routes.values()].map((route) => ({ orgId: route.orgId, targetId: route.targetId }));
    },
    decide(orgId, targetId, req, clientIp) {
      const route = routes.get(routeKey(orgId, targetId));
      if (!route) return { kind: 'unknown_target' };
      const probeHeader = req.headers[PROBE_HEADER];
      const probeToken = typeof probeHeader === 'string' ? probeHeader : undefined;
      // Probes come only from the control plane on loopback, go straight to candidate and skip
      // containment so the rollout can replay the exploit against the fix.
      if (
        probeToken &&
        route.candidate &&
        LOOPBACK.has(clientIp) &&
        probes.verify(probeToken, route.candidate.rolloutId, options.clock.now().getTime())
      ) {
        return { kind: 'forward', variant: 'candidate', upstream: route.candidate.url, probe: true };
      }
      const blockedBy = matchRules(route.rules, req);
      if (blockedBy) {
        options.onRuleHit?.({ orgId, targetId, ruleId: blockedBy.id, atIso: options.clock.now().toISOString() });
        return { kind: 'blocked', rule: blockedBy };
      }
      const authHeader = req.headers.authorization;
      const principal = derivePrincipalKey(route.salt, typeof authHeader === 'string' ? authHeader : undefined, clientIp);
      const variant = route.candidate ? pickVariant(principal, route.weightPct) : 'stable';
      const upstream = variant === 'candidate' && route.candidate ? route.candidate.url : route.stable;
      return { kind: 'forward', variant, upstream, probe: false };
    },
    recordOutcome(outcome) {
      if (outcome.probe) return;
      const route = routes.get(routeKey(outcome.orgId, outcome.targetId));
      if (!route) return;
      const now = options.clock.now();
      if (outcome.variant) {
        route.metrics.record(outcome.variant, {
          atMs: now.getTime(),
          status: outcome.status,
          latencyMs: outcome.latencyMs,
          business: route.business.has(businessKey(outcome.method, outcome.path)),
        });
      }
      if (queue.length >= MAX_QUEUE) return;
      const raw = outcome.request ? sliceRequest({ ...outcome.request, salt: principalSalt }) : null;
      queue.push({
        raw,
        id: options.tokenGenerator.generateId('tev'),
        orgId: outcome.orgId,
        targetId: outcome.targetId,
        variant: outcome.variant,
        method: outcome.method.slice(0, 10),
        path: maskPii(outcome.path),
        status: outcome.status,
        latencyMs: Math.max(0, Math.round(outcome.latencyMs)),
        blockedByRuleId: outcome.blockedByRuleId,
        demoActor: outcome.demoActor,
        // Display-only (M2): an attacker request that got a 2xx through is counted as a success.
        attackSucceeded:
          outcome.demoActor === 'attacker' ? outcome.blockedByRuleId === null && outcome.status >= 200 && outcome.status < 300 : null,
        occurredAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + retentionMs).toISOString(),
      });
    },
    start() {
      if (flushTimer) return;
      flushTimer = setInterval(() => {
        flushing ??= flush().finally(() => {
          flushing = undefined;
        });
      }, options.flushIntervalMs ?? 1000);
      flushTimer.unref();
      purgeTimer = setInterval(() => void purge(), 10 * 60_000);
      purgeTimer.unref();
      void purge();
    },
    async stop() {
      if (flushTimer) clearInterval(flushTimer);
      if (purgeTimer) clearInterval(purgeTimer);
      flushTimer = undefined;
      purgeTimer = undefined;
      await flushing;
      await flush();
    },
  };
}
