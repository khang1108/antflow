/**
 * Statistical helpers for paired A/B evaluation (`v1` baseline vs `v2` Blueprint v2).
 * Every interval and significance test operates strictly on observed counts/measurements.
 */

export interface WilsonInterval {
  rate: number;
  low: number;
  high: number;
  successes: number;
  total: number;
}

/**
 * 95% Wilson score confidence interval (z = 1.959963984540054) for binomial proportions.
 * Handles edge proportions (0% and 100%) accurately without collapsing interval width to zero.
 */
export function wilsonInterval(successes: number, total: number, z = 1.959963984540054): WilsonInterval {
  if (total <= 0) {
    return { rate: 0, low: 0, high: 0, successes: 0, total: 0 };
  }
  const clamped = Math.max(0, Math.min(total, successes));
  const p = clamped / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return {
    rate: Number(p.toFixed(6)),
    low: Number(Math.max(0, center - half).toFixed(6)),
    high: Number(Math.min(1, center + half).toFixed(6)),
    successes: clamped,
    total,
  };
}

/** Log-gamma approximation via Lanczos coefficients for exact binomial combinations. */
function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  if (k === 0 || k === n) return 0;
  let sum = 0;
  const m = Math.min(k, n - k);
  for (let i = 1; i <= m; i += 1) {
    sum += Math.log(n - m + i) - Math.log(i);
  }
  return sum;
}

function binomPmfHalf(n: number, k: number): number {
  return Math.exp(logChoose(n, k) - n * Math.LN2);
}

/**
 * Two-sided exact McNemar test on paired discordant outcomes:
 * - `v1OnlyPass`: Arm A (v1) succeeded while Arm B (v2) failed
 * - `v2OnlyPass`: Arm B (v2) succeeded while Arm A (v1) failed
 */
export function mcnemarExactPValue(v1OnlyPass: number, v2OnlyPass: number): number {
  const b = Math.max(0, Math.floor(v1OnlyPass));
  const c = Math.max(0, Math.floor(v2OnlyPass));
  const n = b + c;
  if (n === 0) return 1;
  const minCount = Math.min(b, c);
  let tail = 0;
  for (let k = 0; k <= minCount; k += 1) {
    tail += binomPmfHalf(n, k);
  }
  return Number(Math.min(1, 2 * tail).toFixed(8));
}

export interface NumericSummary {
  count: number;
  mean: number;
  median: number;
  p95: number;
  min: number;
  max: number;
  total: number;
}

export function summarizeNumbers(values: readonly number[]): NumericSummary {
  if (values.length === 0) {
    return { count: 0, mean: 0, median: 0, p95: 0, min: 0, max: 0, total: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const total = sorted.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const p95Idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * 0.95) - 1));
  return {
    count: sorted.length,
    mean: Number((total / sorted.length).toFixed(2)),
    median: Number(median.toFixed(2)),
    p95: Number(sorted[p95Idx]!.toFixed(2)),
    min: Number(sorted[0]!.toFixed(2)),
    max: Number(sorted[sorted.length - 1]!.toFixed(2)),
    total: Number(total.toFixed(2)),
  };
}

export function pairedDeltaPercent(baselineMean: number, treatmentMean: number): number {
  if (baselineMean === 0) return treatmentMean === 0 ? 0 : 100;
  return Number((((treatmentMean - baselineMean) / Math.abs(baselineMean)) * 100).toFixed(2));
}
