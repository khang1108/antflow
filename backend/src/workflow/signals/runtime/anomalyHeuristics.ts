import type { GatewayRule } from '../../../contracts/incident';
import { compileRules, matchRules } from '../../../shield/gateway/ruleEngine';
import {
  BEHAVIORAL_THRESHOLDS,
  canonicalRouteShape,
  deriveRouteBehavioralHints,
  detectBehavioralAnomalies,
  type BehavioralAnomalyKind,
  type RouteBehavioralHint,
  type RouteBehavioralHints,
  type RouteDtoFieldHint,
} from './behavioralDetectors';
import { parseRequestExcerpt } from '../../../shield/gateway/requestExcerpt';

export {
  BEHAVIORAL_THRESHOLDS,
  deriveRouteBehavioralHints,
  detectBehavioralAnomalies,
  type BehavioralAnomalyKind,
  type RouteBehavioralHint,
  type RouteBehavioralHints,
  type RouteDtoFieldHint,
};

/**
 * Flow C, deterministic half: turns a window of gateway traffic into anomaly clusters. Pure — no
 * I/O, no LLM. Clusters are keyed `targetId:kind:routeShape`, so one route never yields two.
 */

export type AnomalyKind =
  | 'error_spike'
  | 'auth_failures'
  | 'invariant_violation'
  | BehavioralAnomalyKind;

export interface WindowEvent {
  id: string;
  method: string;
  /** PII-masked path as stored in traffic_events. */
  path: string;
  status: number;
  blockedByRuleId: string | null;
  occurredAt: string;
  /** Batch-redacted excerpt JSON (traffic_events.request_excerpt). */
  requestExcerpt: string | null;
}

/** A probe value as shown to triage: scalars only (strings PII-masked and bounded), never a raw document. */
export type ProbeValue = string | number | boolean | null;

export interface InvariantViolation {
  probePath: string;
  jsonPath: string;
  op: string;
  expected: ProbeValue;
  actual: ProbeValue;
}

export interface InvariantResult {
  probePath: string;
  holds: boolean;
  /** Present when the probe failed and its values could be summarized. */
  violation?: InvariantViolation;
}

/** A state-changing route seen in the same window as a violated invariant: a candidate cause. */
export interface SuspectWrite {
  method: string;
  path: string;
  count: number;
}

export interface AnomalyWindow {
  targetId: string;
  /** Events inside the detection window. */
  events: readonly WindowEvent[];
  /** Same target over the preceding baseline period. */
  baseline: { requests: number; errors5xx: number };
  invariants: readonly InvariantResult[];
  /** Optional recent 2xx baseline events preceding the window for behavioral baseline learning. */
  baselineEvents?: readonly WindowEvent[];
  /** Optional structural route hints derived from SecurityCodeGraph. */
  graphHints?: RouteBehavioralHints;
}

export interface AnomalyCluster {
  key: string;
  targetId: string;
  kind: AnomalyKind;
  /** Route shape: numeric / placeholder segments collapsed to `:id`. */
  path: string;
  method: string | null;
  eventCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  evidence: {
    statusCounts: Record<string, number>;
    windowErrorRatePct?: number;
    baselineErrorRatePct?: number;
    principals?: number;
    maxFailuresPerPrincipal?: number;
    failedProbes?: string[];
    /** What each failed probe expected and what the stable replica returned. */
    violations?: InvariantViolation[];
    /** Non-GET routes of the window, busiest first: the invariant is read-only, its cause is a write. */
    suspectWrites?: SuspectWrite[];
    behavioralSignals?: string[];
    driftFields?: string[];
    distinctTargets?: number;
    raceBurstCount?: number;
    minInterArrivalMs?: number;
    unprotectedWriteInGraph?: boolean;
    bypassReason?: string;
  };
  /** Ids of up to SAMPLE_LIMIT member events (their excerpts feed signature matching and triage). */
  sampleEventIds: string[];
}

export const ANOMALY_THRESHOLDS = {
  /** 5xx spike: at least this many errors on one route... */
  spikeMinErrors: 10,
  /** ...at an error rate of at least this many percent... */
  spikeMinRatePct: 20,
  /** ...and this many times the target's baseline error rate. */
  spikeBaselineFactor: 3,
  /** 401/403 from one principal on one route shape. */
  authFailuresPerPrincipal: 10,
} as const;

const SAMPLE_LIMIT = 20;
/** Of an invariant cluster's samples: reads of the violated route vs writes elsewhere. */
const INVARIANT_READ_SAMPLES = 8;
const INVARIANT_WRITE_SAMPLES = 12;
const SUSPECT_WRITE_ROUTES = 5;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** `/accounts/12/cards/<num>` -> `/accounts/:id/cards/:id`. */
export function routeShape(path: string): string {
  return canonicalRouteShape(path);
}

export function clusterKey(targetId: string, kind: AnomalyKind, path: string): string {
  return `${targetId}:${kind}:${path}`;
}

function principalOf(event: WindowEvent): string | null {
  return parseRequestExcerpt(event.requestExcerpt)?.principal ?? null;
}

function makeCluster(
  targetId: string,
  kind: AnomalyKind,
  path: string,
  events: readonly WindowEvent[],
  evidence: Omit<AnomalyCluster['evidence'], 'statusCounts'>,
  extraSamples: readonly WindowEvent[] = [],
): AnomalyCluster {
  const sorted = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  const statusCounts: Record<string, number> = {};
  for (const event of sorted) statusCounts[String(event.status)] = (statusCounts[String(event.status)] ?? 0) + 1;
  const methods = new Set(sorted.map((event) => event.method));
  return {
    key: clusterKey(targetId, kind, path),
    targetId,
    kind,
    path,
    method: methods.size === 1 ? [...methods][0]! : null,
    eventCount: sorted.length,
    firstSeenAt: sorted[0]?.occurredAt ?? '',
    lastSeenAt: sorted.at(-1)?.occurredAt ?? '',
    evidence: { statusCounts, ...evidence },
    sampleEventIds: [
      ...sorted.slice(-(extraSamples.length > 0 ? INVARIANT_READ_SAMPLES : SAMPLE_LIMIT)),
      ...extraSamples,
    ].map((event) => event.id),
  };
}

function pct(part: number, whole: number): number {
  return whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10;
}

const BEHAVIORAL_KIND_PRIORITY: Readonly<Record<BehavioralAnomalyKind, number>> = {
  schema_payload_drift: 1,
  trust_sequence_drift: 2,
  bola_enumeration: 3,
  concurrency_race_burst: 4,
};

function consolidateBehavioralClustersByPath(
  behavioralClusters: readonly AnomalyCluster[],
): AnomalyCluster[] {
  const grouped = new Map<string, AnomalyCluster[]>();
  for (const cluster of behavioralClusters) {
    const list = grouped.get(cluster.path) ?? [];
    list.push(cluster);
    grouped.set(cluster.path, list);
  }

  const out: AnomalyCluster[] = [];
  for (const [, group] of grouped) {
    if (group.length === 1) {
      out.push(group[0]!);
      continue;
    }
    const sorted = [...group].sort(
      (a, b) =>
        (BEHAVIORAL_KIND_PRIORITY[a.kind as BehavioralAnomalyKind] ?? 99) -
        (BEHAVIORAL_KIND_PRIORITY[b.kind as BehavioralAnomalyKind] ?? 99),
    );
    const primary = sorted[0]!;
    const signals = new Set<string>(primary.evidence.behavioralSignals ?? []);
    const driftFields = new Set<string>(primary.evidence.driftFields ?? []);
    const sampleIds = new Set<string>(primary.sampleEventIds);
    let firstSeenAt = primary.firstSeenAt;
    let lastSeenAt = primary.lastSeenAt;
    let eventCount = primary.eventCount;
    let principals = primary.evidence.principals;
    let distinctTargets = primary.evidence.distinctTargets;
    let raceBurstCount = primary.evidence.raceBurstCount;
    let minInterArrivalMs = primary.evidence.minInterArrivalMs;
    let unprotectedWriteInGraph = primary.evidence.unprotectedWriteInGraph;
    let bypassReason = primary.evidence.bypassReason;

    for (const other of sorted.slice(1)) {
      for (const sig of other.evidence.behavioralSignals ?? []) signals.add(sig);
      for (const df of other.evidence.driftFields ?? []) {
        if (driftFields.size < 20) driftFields.add(df);
      }
      for (const sid of other.sampleEventIds) {
        if (sampleIds.size < SAMPLE_LIMIT) sampleIds.add(sid);
      }
      if (other.firstSeenAt && (!firstSeenAt || other.firstSeenAt < firstSeenAt)) {
        firstSeenAt = other.firstSeenAt;
      }
      if (other.lastSeenAt && (!lastSeenAt || other.lastSeenAt > lastSeenAt)) {
        lastSeenAt = other.lastSeenAt;
      }
      if (other.eventCount > eventCount) eventCount = other.eventCount;
      if (other.evidence.principals !== undefined) {
        principals = Math.max(principals ?? 0, other.evidence.principals);
      }
      if (distinctTargets === undefined && other.evidence.distinctTargets !== undefined) {
        distinctTargets = other.evidence.distinctTargets;
      }
      if (raceBurstCount === undefined && other.evidence.raceBurstCount !== undefined) {
        raceBurstCount = other.evidence.raceBurstCount;
      }
      if (minInterArrivalMs === undefined && other.evidence.minInterArrivalMs !== undefined) {
        minInterArrivalMs = other.evidence.minInterArrivalMs;
      }
      if (unprotectedWriteInGraph === undefined && other.evidence.unprotectedWriteInGraph !== undefined) {
        unprotectedWriteInGraph = other.evidence.unprotectedWriteInGraph;
      }
      if (!bypassReason && other.evidence.bypassReason) {
        bypassReason = other.evidence.bypassReason;
      }
    }

    out.push({
      ...primary,
      eventCount: Math.max(eventCount, sampleIds.size),
      firstSeenAt,
      lastSeenAt,
      sampleEventIds: [...sampleIds],
      evidence: {
        ...primary.evidence,
        ...(signals.size > 0 ? { behavioralSignals: [...signals] } : {}),
        ...(driftFields.size > 0 ? { driftFields: [...driftFields] } : {}),
        ...(principals !== undefined ? { principals } : {}),
        ...(distinctTargets !== undefined ? { distinctTargets } : {}),
        ...(raceBurstCount !== undefined ? { raceBurstCount } : {}),
        ...(minInterArrivalMs !== undefined ? { minInterArrivalMs } : {}),
        ...(unprotectedWriteInGraph !== undefined ? { unprotectedWriteInGraph } : {}),
        ...(bypassReason ? { bypassReason } : {}),
      },
    });
  }
  return out;
}

export function detectAnomalies(window: AnomalyWindow): AnomalyCluster[] {
  // Requests a containment rule already blocked are the known exploit being stopped, not news.
  const events = window.events.filter((event) => event.blockedByRuleId === null);
  const byRoute = new Map<string, WindowEvent[]>();
  for (const event of events) {
    const shape = routeShape(event.path);
    byRoute.set(shape, [...(byRoute.get(shape) ?? []), event]);
  }

  const clusters: AnomalyCluster[] = [];
  const baselineRate = pct(window.baseline.errors5xx, window.baseline.requests);
  for (const [path, routeEvents] of byRoute) {
    const errors = routeEvents.filter((event) => event.status >= 500);
    const rate = pct(errors.length, routeEvents.length);
    if (
      errors.length >= ANOMALY_THRESHOLDS.spikeMinErrors &&
      rate >= ANOMALY_THRESHOLDS.spikeMinRatePct &&
      rate >= baselineRate * ANOMALY_THRESHOLDS.spikeBaselineFactor
    ) {
      clusters.push(
        makeCluster(window.targetId, 'error_spike', path, errors, { windowErrorRatePct: rate, baselineErrorRatePct: baselineRate }),
      );
    }

    const denied = routeEvents.filter((event) => event.status === 401 || event.status === 403);
    const perPrincipal = new Map<string, WindowEvent[]>();
    for (const event of denied) {
      const principal = principalOf(event);
      if (principal) perPrincipal.set(principal, [...(perPrincipal.get(principal) ?? []), event]);
    }
    const offenders = [...perPrincipal.values()].filter((list) => list.length >= ANOMALY_THRESHOLDS.authFailuresPerPrincipal);
    if (offenders.length > 0) {
      clusters.push(
        makeCluster(window.targetId, 'auth_failures', path, offenders.flat(), {
          principals: offenders.length,
          maxFailuresPerPrincipal: Math.max(...offenders.map((list) => list.length)),
        }),
      );
    }
  }

  const failedByPath = new Map<string, InvariantResult[]>();
  for (const result of window.invariants) {
    if (result.holds) continue;
    const shape = routeShape(result.probePath);
    failedByPath.set(shape, [...(failedByPath.get(shape) ?? []), result]);
  }
  const coveredByInvariantProbe = new Set<string>();
  const coveredByInvariantWrites = new Set<string>();
  if (failedByPath.size > 0) {
    // A probe only reads, so the write that broke the invariant is elsewhere in the window.
    const writes = events
      .filter((event) => !READ_METHODS.has(event.method.toUpperCase()))
      .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    const sampledWrites = writes.slice(-INVARIANT_WRITE_SAMPLES);
    const sampledWritePaths = new Set(sampledWrites.map((event) => routeShape(event.path)));
    const byWriteRoute = new Map<string, SuspectWrite>();
    for (const event of writes) {
      const method = event.method.toUpperCase();
      const path = routeShape(event.path);
      const key = `${method} ${path}`;
      const entry = byWriteRoute.get(key) ?? { method, path, count: 0 };
      entry.count += 1;
      byWriteRoute.set(key, entry);
    }
    const suspectWrites = [...byWriteRoute.values()].sort((a, b) => b.count - a.count).slice(0, SUSPECT_WRITE_ROUTES);
    const nonMutatingHintPaths = new Set(
      (window.graphHints?.routes ?? [])
        .filter((r) => r.writesState === false)
        .map((r) => r.path),
    );
    for (const sw of suspectWrites) {
      if (sampledWritePaths.has(sw.path) && !nonMutatingHintPaths.has(sw.path)) {
        coveredByInvariantWrites.add(sw.path);
      }
    }
    for (const [path, results] of failedByPath) {
      coveredByInvariantProbe.add(path);
      const violations = results.flatMap((result) => (result.violation ? [result.violation] : []));
      clusters.push(
        makeCluster(
          window.targetId,
          'invariant_violation',
          path,
          byRoute.get(path) ?? [],
          {
            failedProbes: results.map((result) => result.probePath),
            ...(violations.length > 0 ? { violations } : {}),
            ...(suspectWrites.length > 0 ? { suspectWrites } : {}),
          },
          sampledWrites,
        ),
      );
    }
  }

  const uncaughtBehavioral = detectBehavioralAnomalies(window).filter((behavioralCluster) => {
    if (failedByPath.size === 0) return true;
    if (coveredByInvariantProbe.has(behavioralCluster.path)) return false;
    const isReadOnlyCluster =
      behavioralCluster.method !== null &&
      READ_METHODS.has(behavioralCluster.method.toUpperCase());
    if (!isReadOnlyCluster && coveredByInvariantWrites.has(behavioralCluster.path)) {
      return false;
    }
    return true;
  });

  for (const behavioralCluster of consolidateBehavioralClustersByPath(uncaughtBehavioral)) {
    clusters.push(behavioralCluster);
  }

  return clusters;
}

/** A detection rule of an incident that already owns the exploit. */
export interface KnownSignature {
  incidentId: string;
  rule: GatewayRule;
}

/** The incident whose signature matches any sampled request of the cluster, if one does. */
export function matchKnownSignature(
  cluster: AnomalyCluster,
  samples: readonly WindowEvent[],
  known: readonly KnownSignature[],
): string | null {
  if (known.length === 0) return null;
  const sampleIds = new Set(cluster.sampleEventIds);
  for (const signature of known) {
    let compiled;
    try {
      compiled = compileRules([signature.rule]);
    } catch {
      continue;
    }
    for (const event of samples) {
      if (!sampleIds.has(event.id)) continue;
      const excerpt = parseRequestExcerpt(event.requestExcerpt);
      const view = {
        method: event.method,
        path: event.path,
        query: excerpt?.query ?? '',
        headers: {
          ...(excerpt?.headers ?? {}),
          ...(excerpt?.contentType ? { 'content-type': excerpt.contentType } : {}),
        },
        body: Buffer.from(excerpt?.body ?? ''),
      };
      if (matchRules(compiled, view)) return signature.incidentId;
    }
  }
  return null;
}

/** What the anomaly store already knows about a cluster key. */
export interface ClusterState {
  incidentId: string | null;
  /** Whether that incident is still open (non-terminal). */
  incidentOpen: boolean;
  /** Plan 6.10: a focused campaign started for this key has not finished yet. */
  campaignRunning?: boolean;
  lastTriagedAt: string | null;
}

export type ClusterAction =
  | { kind: 'attach'; incidentId: string }
  | { kind: 'track'; reason: 'open_incident' | 'triage_rate_limited' }
  | { kind: 'triage' };

export const TRIAGE_MIN_INTERVAL_MS = 60 * 60_000;

/**
 * At most one open runtime incident per cluster key; known-signature traffic attaches to the
 * incident that owns the signature; the LLM sees a cluster key at most once per hour.
 */
export function decideClusterAction(input: {
  matchedIncidentId: string | null;
  state: ClusterState | null;
  nowMs: number;
}): ClusterAction {
  if (input.matchedIncidentId) return { kind: 'attach', incidentId: input.matchedIncidentId };
  if (input.state?.incidentId && input.state.incidentOpen) return { kind: 'track', reason: 'open_incident' };
  // Plan 6.10: a focused campaign this key started is still running; it covers the new events.
  if (input.state?.campaignRunning) return { kind: 'track', reason: 'open_incident' };
  const last = input.state?.lastTriagedAt ? Date.parse(input.state.lastTriagedAt) : Number.NaN;
  if (Number.isFinite(last) && input.nowMs - last < TRIAGE_MIN_INTERVAL_MS) return { kind: 'track', reason: 'triage_rate_limited' };
  return { kind: 'triage' };
}
