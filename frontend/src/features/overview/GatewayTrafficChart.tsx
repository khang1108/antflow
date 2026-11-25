import { useMemo, useState, type KeyboardEvent } from 'react';
import { Activity, ArrowRight } from 'lucide-react';
import type {
  TelemetryTrafficBucket,
  TelemetryTrafficMarker,
  TelemetryWindow,
} from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { formatBucketTime, formatCompactNumber } from './telemetryFormatters';

interface GatewayTrafficChartProps {
  buckets: TelemetryTrafficBucket[];
  markers: TelemetryTrafficMarker[];
  window: TelemetryWindow;
  onNavigate: (route: AppRoute) => void;
  onOpenIncident: (incidentId: string) => void;
}

interface Point {
  x: number;
  y: number;
}

const CHART_WIDTH = 820;
const CHART_HEIGHT = 250;
const PAD_LEFT = 46;
const PAD_RIGHT = 16;
const PAD_TOP = 22;
const PAD_BOTTOM = 32;
const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
const BASELINE_Y = PAD_TOP + PLOT_HEIGHT;

function buildSmoothLinePath(points: Point[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;

  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const dx = (curr.x - prev.x) * 0.42;
    d += ` C ${(prev.x + dx).toFixed(1)} ${prev.y.toFixed(1)}, ${(curr.x - dx).toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

function buildSmoothAreaPath(points: Point[], baselineY: number): string {
  if (points.length === 0) return '';
  const line = buildSmoothLinePath(points);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
}

function markerColor(kind: TelemetryTrafficMarker['kind']): string {
  switch (kind) {
    case 'containment_activated':
    case 'canary_passed':
      return '#34d399';
    case 'canary_rolled_back':
      return '#fb7185';
    case 'canary_started':
      return '#38bdf8';
  }
}

export function GatewayTrafficChart({
  buckets,
  markers,
  window,
  onNavigate,
  onOpenIncident,
}: GatewayTrafficChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const hasTraffic = useMemo(
    () => buckets.some((b) => b.totalRequests > 0),
    [buckets],
  );

  const geometry = useMemo(() => {
    if (buckets.length === 0) return null;

    const maxCount = Math.max(
      1,
      ...buckets.map((b) => Math.max(b.legitRequests, b.attackerBlocked + b.attackerPassed, b.totalRequests)),
    );
    const niceMax = maxCount <= 5 ? 5 : Math.ceil(maxCount * 1.15);
    const stepX = buckets.length > 1 ? PLOT_WIDTH / (buckets.length - 1) : PLOT_WIDTH;
    const barSlotWidth = buckets.length > 0 ? PLOT_WIDTH / buckets.length : PLOT_WIDTH;
    const barWidth = Math.max(4, Math.min(18, barSlotWidth * 0.45));

    const yForCount = (count: number) =>
      BASELINE_Y - (Math.max(0, count) / niceMax) * PLOT_HEIGHT;

    const xForIndex = (idx: number) =>
      buckets.length === 1 ? PAD_LEFT + PLOT_WIDTH / 2 : PAD_LEFT + idx * stepX;

    const legitPoints: Point[] = buckets.map((b, i) => ({
      x: xForIndex(i),
      y: yForCount(b.legitRequests),
    }));

    const passedPoints: Point[] = buckets.map((b, i) => ({
      x: xForIndex(i),
      y: yForCount(b.attackerPassed),
    }));

    const startMs = Date.parse(buckets[0]!.bucketStart);
    const endMs = Date.parse(buckets[buckets.length - 1]!.bucketEnd);
    const spanMs = Math.max(1, endMs - startMs);

    const positionedMarkers = markers
      .map((m) => {
        const t = Date.parse(m.occurredAt);
        const ratio = Number.isFinite(t) && Number.isFinite(startMs)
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

    const xLabelIndices = Array.from(
      new Set([
        0,
        Math.floor((buckets.length - 1) / 3),
        Math.floor(((buckets.length - 1) * 2) / 3),
        buckets.length - 1,
      ]),
    ).filter((idx) => idx >= 0 && idx < buckets.length);

    return {
      niceMax,
      barWidth,
      barSlotWidth,
      yForCount,
      xForIndex,
      legitPoints,
      passedPoints,
      legitLinePath: buildSmoothLinePath(legitPoints),
      legitAreaPath: buildSmoothAreaPath(legitPoints, BASELINE_Y),
      passedLinePath: buildSmoothLinePath(passedPoints),
      positionedMarkers,
      yTicks,
      xLabelIndices,
    };
  }, [buckets, markers]);

  const safeActiveIndex =
    activeIndex !== null && activeIndex >= 0 && activeIndex < buckets.length
      ? activeIndex
      : null;
  const activeBucket = safeActiveIndex !== null ? buckets[safeActiveIndex] : null;

  const activeBucketMarkers = useMemo(() => {
    if (!activeBucket) return [];
    const bStart = Date.parse(activeBucket.bucketStart);
    const bEnd = Date.parse(activeBucket.bucketEnd);
    return markers.filter((m) => {
      const t = Date.parse(m.occurredAt);
      return Number.isFinite(t) && t >= bStart && t <= bEnd;
    });
  }, [activeBucket, markers]);

  const handleBucketKeyDown = (idx: number, e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setActiveIndex(Math.min(buckets.length - 1, idx + 1));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveIndex(Math.max(0, idx - 1));
    } else if (e.key === 'Escape') {
      setActiveIndex(null);
    }
  };

  return (
    <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
            <Activity className="h-3.5 w-3.5 text-emerald-400" />
            Gateway Traffic &amp; Attack Interception
          </h2>
          <p className="text-[0.75rem] text-zinc-500">
            Bucketed legitimate traffic, blocked attacks, passed attacks, and defense milestones
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            Legit traffic
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-amber-400" />
            Blocked attacks
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-400" />
            Passed attacks
          </span>
        </div>
      </div>

      {!hasTraffic && markers.length === 0 ? (
        <EmptyState
          icon={<Activity className="h-5 w-5" />}
          title="No Shield Gateway traffic in this window"
          description="Send traffic through the Shield Gateway proxy or run a canary scenario from Signal Sources to populate live telemetry."
          action={
            <Button variant="secondary" size="sm" onClick={() => onNavigate('watchdog')}>
              Signal Sources <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          }
        />
      ) : geometry ? (
        <div className="relative" onMouseLeave={() => setActiveIndex(null)}>
          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            role="img"
            aria-label="Shield Gateway traffic and attack interception chart"
            className="h-auto w-full select-none overflow-visible"
          >
            <defs>
              <linearGradient id="antflow-legit-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#34d399" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal dashed gridlines & Y-axis ticks */}
            {geometry.yTicks.map((tick) => (
              <g key={tick.y}>
                <line
                  x1={PAD_LEFT}
                  y1={tick.y}
                  x2={CHART_WIDTH - PAD_RIGHT}
                  y2={tick.y}
                  stroke="#27272a"
                  strokeDasharray={tick.value === 0 ? undefined : '3 3'}
                  strokeWidth={1}
                />
                <text
                  x={PAD_LEFT - 8}
                  y={tick.y + 3}
                  textAnchor="end"
                  className="fill-zinc-500 font-mono text-[10px] tabular-nums"
                >
                  {formatCompactNumber(tick.value)}
                </text>
              </g>
            ))}

            {/* Legitimate traffic smooth area + line */}
            {geometry.legitAreaPath && (
              <path d={geometry.legitAreaPath} fill="url(#antflow-legit-fill)" />
            )}
            {geometry.legitLinePath && (
              <path
                d={geometry.legitLinePath}
                fill="none"
                stroke="#34d399"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Blocked attacks (amber bars) & Passed attacks (rose bars + line) */}
            {buckets.map((b, idx) => {
              const cx = geometry.xForIndex(idx);
              const halfBar = geometry.barWidth / 2;
              const blockedHeight =
                b.attackerBlocked > 0
                  ? Math.max(3, BASELINE_Y - geometry.yForCount(b.attackerBlocked))
                  : 0;
              const passedHeight =
                b.attackerPassed > 0
                  ? Math.max(3, BASELINE_Y - geometry.yForCount(b.attackerPassed))
                  : 0;

              return (
                <g key={b.bucketStart}>
                  {blockedHeight > 0 && (
                    <rect
                      x={cx - halfBar}
                      y={BASELINE_Y - blockedHeight}
                      width={geometry.barWidth}
                      height={blockedHeight}
                      rx={2}
                      fill="#fbbf24"
                      fillOpacity={0.78}
                    />
                  )}
                  {passedHeight > 0 && (
                    <rect
                      x={cx - halfBar / 2}
                      y={BASELINE_Y - passedHeight}
                      width={Math.max(3, geometry.barWidth * 0.55)}
                      height={passedHeight}
                      rx={1.5}
                      fill="#fb7185"
                      fillOpacity={0.92}
                    />
                  )}
                </g>
              );
            })}

            {buckets.some((b) => b.attackerPassed > 0) && geometry.passedLinePath && (
              <path
                d={geometry.passedLinePath}
                fill="none"
                stroke="#fb7185"
                strokeWidth={1.75}
                strokeDasharray="4 2"
              />
            )}

            {/* Vertical dashed defense markers */}
            {geometry.positionedMarkers.map((marker) => (
              <g key={marker.id}>
                <line
                  x1={marker.x}
                  y1={PAD_TOP - 6}
                  x2={marker.x}
                  y2={BASELINE_Y}
                  stroke={marker.color}
                  strokeWidth={1.25}
                  strokeDasharray="4 3"
                  strokeOpacity={0.85}
                />
                <circle
                  cx={marker.x}
                  cy={PAD_TOP - 6}
                  r={3.5}
                  fill={marker.color}
                  stroke="#09090b"
                  strokeWidth={1.5}
                />
              </g>
            ))}

            {/* Active crosshair */}
            {safeActiveIndex !== null && (
              <line
                x1={geometry.xForIndex(safeActiveIndex)}
                y1={PAD_TOP}
                x2={geometry.xForIndex(safeActiveIndex)}
                y2={BASELINE_Y}
                stroke="#e4e4e7"
                strokeOpacity={0.55}
                strokeWidth={1}
              />
            )}

            {/* X-axis labels */}
            {geometry.xLabelIndices.map((idx) => {
              const bucket = buckets[idx]!;
              return (
                <text
                  key={bucket.bucketStart}
                  x={geometry.xForIndex(idx)}
                  y={CHART_HEIGHT - 8}
                  textAnchor={
                    idx === 0
                      ? 'start'
                      : idx === buckets.length - 1
                        ? 'end'
                        : 'middle'
                  }
                  className="fill-zinc-500 font-mono text-[10px] tabular-nums"
                >
                  {formatBucketTime(bucket.bucketStart, window)}
                </text>
              );
            })}

            {/* Accessible interactive hover / keyboard focus bucket strips */}
            {buckets.map((bucket, idx) => {
              const cx = geometry.xForIndex(idx);
              const stripWidth = Math.max(12, geometry.barSlotWidth);
              const x = Math.max(PAD_LEFT, cx - stripWidth / 2);
              const w = Math.min(stripWidth, CHART_WIDTH - PAD_RIGHT - x);
              const label = `${formatBucketTime(bucket.bucketStart, window)}: ${bucket.legitRequests} legit, ${bucket.attackerBlocked} blocked attacks, ${bucket.attackerPassed} passed attacks${
                bucket.p95LatencyMs !== null ? `, p95 ${Math.round(bucket.p95LatencyMs)}ms` : ''
              }`;

              return (
                <g
                  key={`hit-${bucket.bucketStart}`}
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onFocus={() => setActiveIndex(idx)}
                  onKeyDown={(e) => handleBucketKeyDown(idx, e)}
                  className="cursor-crosshair outline-none"
                >
                  <rect
                    x={x}
                    y={PAD_TOP}
                    width={Math.max(1, w)}
                    height={PLOT_HEIGHT}
                    fill="transparent"
                  />
                </g>
              );
            })}
          </svg>

          {/* Elevated #17171b tooltip for hovered/focused bucket */}
          {activeBucket && safeActiveIndex !== null && (
            <div
              role="status"
              className={`pointer-events-none mt-2 rounded-md border border-zinc-700 bg-[#17171b] px-3 py-2 text-xs shadow-lg sm:absolute sm:top-2 sm:mt-0 sm:w-64 ${
                safeActiveIndex > buckets.length / 2 ? 'sm:left-14' : 'sm:right-4'
              }`}
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-1 font-mono text-[0.75rem] text-zinc-200 tabular-nums">
                <span>{formatBucketTime(activeBucket.bucketStart, window)}</span>
                <span className="text-zinc-400">
                  {activeBucket.p95LatencyMs !== null
                    ? `p95 ${Math.round(activeBucket.p95LatencyMs)}ms`
                    : 'p95 —'}
                </span>
              </div>
              <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[0.75rem] tabular-nums">
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-400">Legit</dt>
                  <dd className="font-mono text-emerald-400">{activeBucket.legitRequests}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-400">Legit FP</dt>
                  <dd className="font-mono text-zinc-200">{activeBucket.legitBlocked}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-400">Blocked</dt>
                  <dd className="font-mono text-amber-400">{activeBucket.attackerBlocked}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-400">Passed</dt>
                  <dd
                    className={`font-mono ${
                      activeBucket.attackerPassed > 0 ? 'text-rose-400' : 'text-zinc-200'
                    }`}
                  >
                    {activeBucket.attackerPassed}
                  </dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-400">Total</dt>
                  <dd className="font-mono text-zinc-200">{activeBucket.totalRequests}</dd>
                </div>
                <div className="flex items-center justify-between">
                  <dt className="text-zinc-400">5xx</dt>
                  <dd className="font-mono text-zinc-200">{activeBucket.error5xxCount}</dd>
                </div>
              </dl>
              {activeBucketMarkers.length > 0 && (
                <div className="mt-1.5 space-y-0.5 border-t border-zinc-800 pt-1 text-[0.6875rem] text-zinc-300">
                  {activeBucketMarkers.map((m) => (
                    <div key={m.id} className="truncate">
                      • {m.label} ({m.targetId})
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Event marker legend */}
          {markers.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-zinc-800/80 pt-3">
              {markers.slice(0, 6).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onOpenIncident(m.incidentId)}
                  className="inline-flex items-center gap-1.5 rounded border border-zinc-800 bg-[#09090b] px-2 py-1 text-[0.75rem] text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-[#17171b]"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: markerColor(m.kind) }}
                  />
                  <span className="font-medium">{m.label}</span>
                  <span className="font-mono text-zinc-500">{m.targetId}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
