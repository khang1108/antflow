import type { DeploymentVariant, VariantMetrics } from '../modules/security-engine/contracts/incident';

export interface MetricSample {
  atMs: number;
  status: number;
  latencyMs: number;
  /** Request hit one of the manifest's businessRoutes. */
  business: boolean;
}

/** Samples older than this are dropped; rollout windows never look further back. */
const RETENTION_MS = 10 * 60_000;
const MAX_SAMPLES_PER_VARIANT = 200_000;

export interface MetricsWindow {
  record(variant: DeploymentVariant, sample: MetricSample): void;
  get(variant: DeploymentVariant, seconds: number, nowMs: number): VariantMetrics;
  /** Requests recorded for the variant since `sinceMs` (M6: candidate traffic before rollback). */
  countSince(variant: DeploymentVariant, sinceMs: number): number;
  reset(): void;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

/** In-memory sliding window per variant. Blocked and probe requests are never recorded here. */
export function createMetricsWindow(): MetricsWindow {
  const samples: Record<DeploymentVariant, MetricSample[]> = { stable: [], candidate: [] };

  function prune(list: MetricSample[], nowMs: number) {
    let drop = 0;
    while (drop < list.length && (list[drop]?.atMs ?? nowMs) < nowMs - RETENTION_MS) drop++;
    if (list.length - drop > MAX_SAMPLES_PER_VARIANT) drop = list.length - MAX_SAMPLES_PER_VARIANT;
    if (drop > 0) list.splice(0, drop);
  }

  return {
    record(variant, sample) {
      const list = samples[variant];
      list.push(sample);
      if (list.length % 1000 === 0) prune(list, sample.atMs);
    },
    get(variant, seconds, nowMs) {
      const list = samples[variant];
      prune(list, nowMs);
      const from = nowMs - seconds * 1000;
      const window = list.filter((s) => s.atMs >= from && s.atMs <= nowMs);
      const requests = window.length;
      const err5xx = window.filter((s) => s.status >= 500).length;
      const business = window.filter((s) => s.business);
      const businessOk = business.filter((s) => s.status >= 200 && s.status < 300).length;
      const latencies = window.map((s) => s.latencyMs).sort((a, b) => a - b);
      return {
        requests,
        err5xxPct: requests === 0 ? 0 : (err5xx / requests) * 100,
        p95Ms: percentile(latencies, 95),
        businessSuccessPct: business.length === 0 ? 100 : (businessOk / business.length) * 100,
        businessRequests: business.length,
      };
    },
    countSince(variant, sinceMs) {
      return samples[variant].filter((s) => s.atMs >= sinceMs).length;
    },
    reset() {
      samples.stable = [];
      samples.candidate = [];
    },
  };
}
