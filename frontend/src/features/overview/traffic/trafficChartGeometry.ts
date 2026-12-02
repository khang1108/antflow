import type {
  TelemetryTrafficBucket,
  TelemetryTrafficMarker
} from '@/shared/api/telemetryApi';
import {
  buildSmoothAreaPath,
  buildSmoothLinePath,
  type SplinePoint
} from '../telemetryFormatters';

export const CHART_WIDTH = 760;
export const CHART_HEIGHT = 248;
export const PAD_LEFT = 44;
export const PAD_RIGHT = 18;
export const PAD_TOP = 24;
export const PAD_BOTTOM = 32;
export const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
export const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
export const BASELINE_Y = PAD_TOP + PLOT_HEIGHT;

export function markerColor(kind: TelemetryTrafficMarker['kind']): string {
  switch (kind) {
    case 'containment_activated':
    case 'canary_passed':
      return '#34d399';
    case 'canary_rolled_back':
      return '#fb7185';
    case 'canary_started':
      return '#a1a1aa';
  }
}

export function buildTrafficChartGeometry(buckets: TelemetryTrafficBucket[], markers: TelemetryTrafficMarker[]) {
  if (buckets.length === 0) return null;

  const maxCount = Math.max(
    1,
    ...buckets.map((b) =>
      Math.max(b.legitRequests, b.attackerBlocked, b.attackerPassed, b.totalRequests),
    ),
  );
  const niceMax = maxCount <= 5 ? 5 : Math.ceil(maxCount * 1.18);
  const stepX = buckets.length > 1 ? PLOT_WIDTH / (buckets.length - 1) : PLOT_WIDTH;
  const slotWidth = buckets.length > 0 ? PLOT_WIDTH / buckets.length : PLOT_WIDTH;

  const yForCount = (count: number) =>
    BASELINE_Y - (Math.max(0, count) / niceMax) * PLOT_HEIGHT;

  const xForIndex = (idx: number) =>
    buckets.length === 1 ? PAD_LEFT + PLOT_WIDTH / 2 : PAD_LEFT + idx * stepX;

  const legitPoints: SplinePoint[] = buckets.map((b, i) => ({
    x: xForIndex(i),
    y: yForCount(b.legitRequests),
  }));

  const blockedPoints: SplinePoint[] = buckets.map((b, i) => ({
    x: xForIndex(i),
    y: yForCount(b.attackerBlocked),
  }));

  const passedPoints: SplinePoint[] = buckets.map((b, i) => ({
    x: xForIndex(i),
    y: yForCount(b.attackerPassed),
  }));

  const startMs = Date.parse(buckets[0]!.bucketStart);
  const endMs = Date.parse(buckets[buckets.length - 1]!.bucketEnd);
  const spanMs = Math.max(1, endMs - startMs);

  const positionedMarkers = markers.map((m) => {
    const t = Date.parse(m.occurredAt);
    const ratio =
      Number.isFinite(t) && Number.isFinite(startMs)
        ? Math.max(0, Math.min(1, (t - startMs) / spanMs))
        : 0.5;
    return {
      ...m,
      x: PAD_LEFT + ratio * PLOT_WIDTH,
      color: markerColor(m.kind),
    };
  });

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    value: Math.round(niceMax * t),
    y: BASELINE_Y - t * PLOT_HEIGHT,
  }));

  const xLabelCount = Math.min(buckets.length, 6);
  const xLabelIndices: number[] = [];
  if (buckets.length === 1) {
    xLabelIndices.push(0);
  } else if (xLabelCount > 1) {
    for (let k = 0; k < xLabelCount; k += 1) {
      const idx = Math.round((k * (buckets.length - 1)) / (xLabelCount - 1));
      if (!xLabelIndices.includes(idx)) xLabelIndices.push(idx);
    }
  }

  return {
    slotWidth,
    xForIndex,
    yForCount,
    legitPoints,
    blockedPoints,
    passedPoints,
    legitLinePath: buildSmoothLinePath(legitPoints),
    legitAreaPath: buildSmoothAreaPath(legitPoints, BASELINE_Y),
    blockedLinePath: buildSmoothLinePath(blockedPoints),
    blockedAreaPath: buildSmoothAreaPath(blockedPoints, BASELINE_Y),
    passedLinePath: buildSmoothLinePath(passedPoints),
    positionedMarkers,
    yTicks,
    xLabelIndices,
  };
}

export type TrafficChartGeometry = NonNullable<ReturnType<typeof buildTrafficChartGeometry>>;
