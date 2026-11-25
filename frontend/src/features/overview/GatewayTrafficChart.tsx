import { useMemo, useState, type KeyboardEvent } from 'react';
import { Activity, ArrowRight } from 'lucide-react';
import type {
  TelemetryTrafficBucket,
  TelemetryTrafficMarker,
  TelemetryWindow,
} from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import {
  buildSmoothAreaPath,
  buildSmoothLinePath,
  formatBucketTime,
  formatCompactNumber,
  type SplinePoint,
} from './telemetryFormatters';

interface GatewayTrafficChartProps {
  buckets: TelemetryTrafficBucket[];
  markers: TelemetryTrafficMarker[];
  window: TelemetryWindow;
  onWindowChange?: (window: TelemetryWindow) => void;
  onNavigate: (route: AppRoute) => void;
  onOpenIncident: (incidentId: string) => void;
}

const WINDOW_OPTIONS: ReadonlyArray<{ value: TelemetryWindow; label: string }> = [
  { value: '15m', label: 'Last 15m' },
  { value: '1h', label: 'Last 1h' },
  { value: '24h', label: 'Last 24h' },
  { value: '7d', label: 'Last 7d' },
  { value: '30d', label: 'Last 30d' },
];

const CHART_WIDTH = 760;
const CHART_HEIGHT = 248;
const PAD_LEFT = 44;
const PAD_RIGHT = 18;
const PAD_TOP = 24;
const PAD_BOTTOM = 32;
const PLOT_WIDTH = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
const PLOT_HEIGHT = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;
const BASELINE_Y = PAD_TOP + PLOT_HEIGHT;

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
  onWindowChange,
  onNavigate,
  onOpenIncident,
}: GatewayTrafficChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const hasTraffic = useMemo(
    () => buckets.some((b) => b.totalRequests > 0),
    [buckets],
  );

  // Peak bucket index to auto-highlight by default when traffic exists
  const defaultPeakIndex = useMemo(() => {
    if (!hasTraffic || buckets.length === 0) return null;
    let bestIdx = 0;
    let bestScore = -1;
    for (let i = 0; i < buckets.length; i += 1) {
      const b = buckets[i]!;
      const score = Math.max(b.legitRequests, b.attackerBlocked, b.totalRequests);
      if (score >= bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    return bestIdx;
  }, [buckets, hasTraffic]);

  const geometry = useMemo(() => {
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
  }, [buckets, markers]);

  const resolvedActiveIndex =
    hoveredIndex !== null && hoveredIndex >= 0 && hoveredIndex < buckets.length
      ? hoveredIndex
      : defaultPeakIndex;

  const activeBucket = resolvedActiveIndex !== null ? buckets[resolvedActiveIndex] : null;
  const activePoint =
    resolvedActiveIndex !== null && geometry
      ? geometry.legitPoints[resolvedActiveIndex] ?? null
      : null;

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
      setHoveredIndex(Math.min(buckets.length - 1, idx + 1));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setHoveredIndex(Math.max(0, idx - 1));
    } else if (e.key === 'Escape') {
      setHoveredIndex(null);
    }
  };

  // Position floating frosted tooltip relative to active point percentage
  const tooltipLeftPct =
    activePoint !== null
      ? Math.max(12, Math.min(76, (activePoint.x / CHART_WIDTH) * 100))
      : 50;

  return (
    <section className="flex flex-col rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#161826] via-[#131521] to-[#10111a] p-5 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.7)]">
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-white">
            Security Traffic &amp; Interception
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Legitimate flow, blocked threats, and defense milestones over time
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[0.72rem] text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#60a5fa] shadow-[0_0_6px_rgba(96,165,250,0.8)]" />
              Legit Traffic
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#a855f7] shadow-[0_0_6px_rgba(168,85,247,0.8)]" />
              Blocked Attacks
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#fb7185] shadow-[0_0_6px_rgba(251,113,133,0.8)]" />
              Passed Attacks
            </span>
          </div>

          {onWindowChange && (
            <select
              aria-label="Chart time window"
              value={window}
              onChange={(e) => onWindowChange(e.target.value as TelemetryWindow)}
              className="h-8 rounded-lg border border-white/10 bg-[#1a1c29] px-2.5 text-xs font-medium text-slate-200 outline-none transition-colors hover:border-white/20 focus:border-indigo-400"
            >
              {WINDOW_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Empty / Calm Baseline vs Active Spline Chart */}
      {!hasTraffic && markers.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-[#0d0f18]/60 px-6 py-10 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/10 text-indigo-300 ring-1 ring-indigo-400/20">
            <Activity className="h-5 w-5" />
          </div>
          <p className="text-xs font-medium text-slate-200">
            Calm baseline — no Shield Gateway traffic in this window
          </p>
          <p className="mt-1 max-w-md text-[0.75rem] text-slate-400">
            Route requests through the Shield Gateway proxy or run a canary scenario from Signal
            Sources to observe live spline interception curves.
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-4"
            onClick={() => onNavigate('watchdog')}
          >
            Signal Sources <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      ) : geometry ? (
        <div className="relative" onMouseLeave={() => setHoveredIndex(null)}>
          {/* Floating frosted-glass tooltip card above active point */}
          {activeBucket && activePoint && (
            <div
              role="status"
              style={{ left: `${tooltipLeftPct}%` }}
              className="pointer-events-none relative z-20 mb-2 -translate-x-0 rounded-xl border border-white/10 bg-[#1a1c29]/95 px-3.5 py-2.5 text-xs shadow-[0_16px_40px_-10px_rgba(0,0,0,0.8)] backdrop-blur-md sm:absolute sm:top-2 sm:mb-0 sm:w-52 sm:-translate-x-1/2"
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-1 text-[0.72rem] font-semibold text-white tabular-nums">
                <span>{formatBucketTime(activeBucket.bucketStart, window)}</span>
                <span className="font-mono text-[0.68rem] font-normal text-slate-400">
                  {activeBucket.p95LatencyMs !== null
                    ? `p95 ${Math.round(activeBucket.p95LatencyMs)}ms`
                    : `${activeBucket.totalRequests} req`}
                </span>
              </div>
              <div className="mt-1.5 space-y-1 text-[0.72rem] tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#60a5fa]" />
                    Legit Traffic
                  </span>
                  <span className="font-mono font-semibold text-white">
                    {activeBucket.legitRequests}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#a855f7]" />
                    Blocked Attacks
                  </span>
                  <span className="font-mono font-semibold text-purple-300">
                    {activeBucket.attackerBlocked}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#fb7185]" />
                    Passed Attacks
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      activeBucket.attackerPassed > 0 ? 'text-rose-400' : 'text-slate-300'
                    }`}
                  >
                    {activeBucket.attackerPassed}
                  </span>
                </div>
              </div>
              {activeBucketMarkers.length > 0 && (
                <div className="mt-1.5 space-y-0.5 border-t border-white/[0.08] pt-1 text-[0.68rem] text-emerald-300">
                  {activeBucketMarkers.map((m) => (
                    <div key={m.id} className="truncate">
                      • {m.label} ({m.targetId})
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            role="img"
            aria-label="Security Traffic and Interception spline area chart"
            className="h-auto w-full select-none overflow-visible"
          >
            <defs>
              <linearGradient id="bento-legit-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#60a5fa" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="bento-blocked-area" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#a855f7" stopOpacity="0.26" />
                <stop offset="100%" stopColor="#a855f7" stopOpacity="0.01" />
              </linearGradient>
              <linearGradient id="bento-guide-line" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#94a3b8" stopOpacity="0.1" />
                <stop offset="50%" stopColor="#cbd5e1" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#94a3b8" stopOpacity="0.1" />
              </linearGradient>
            </defs>

            {/* Horizontal subtle gridlines & Y-axis labels */}
            {geometry.yTicks.map((tick) => (
              <g key={tick.y}>
                <line
                  x1={PAD_LEFT}
                  y1={tick.y}
                  x2={CHART_WIDTH - PAD_RIGHT}
                  y2={tick.y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray={tick.value === 0 ? undefined : '4 4'}
                  strokeWidth={1}
                />
                <text
                  x={PAD_LEFT - 10}
                  y={tick.y + 3.5}
                  textAnchor="end"
                  className="fill-slate-500 font-mono text-[10px] tabular-nums"
                >
                  {formatCompactNumber(tick.value)}
                </text>
              </g>
            ))}

            {/* Blocked Attacks smooth area & spline */}
            {geometry.blockedAreaPath && (
              <path d={geometry.blockedAreaPath} fill="url(#bento-blocked-area)" />
            )}
            {geometry.blockedLinePath && (
              <path
                d={geometry.blockedLinePath}
                fill="none"
                stroke="#a855f7"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Legitimate Traffic smooth area & spline */}
            {geometry.legitAreaPath && (
              <path d={geometry.legitAreaPath} fill="url(#bento-legit-area)" />
            )}
            {geometry.legitLinePath && (
              <path
                d={geometry.legitLinePath}
                fill="none"
                stroke="#60a5fa"
                strokeWidth={2.25}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Passed Attacks spline */}
            {buckets.some((b) => b.attackerPassed > 0) && geometry.passedLinePath && (
              <path
                d={geometry.passedLinePath}
                fill="none"
                stroke="#fb7185"
                strokeWidth={1.75}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Vertical defense milestone markers */}
            {geometry.positionedMarkers.map((marker) => (
              <g key={marker.id}>
                <line
                  x1={marker.x}
                  y1={PAD_TOP - 4}
                  x2={marker.x}
                  y2={BASELINE_Y}
                  stroke={marker.color}
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                  strokeOpacity={0.75}
                />
                <circle
                  cx={marker.x}
                  cy={PAD_TOP - 4}
                  r={3.5}
                  fill={marker.color}
                  stroke="#10121b"
                  strokeWidth={1.5}
                />
              </g>
            ))}

            {/* Active vertical guide line + glowing double-ring active dot */}
            {activePoint && resolvedActiveIndex !== null && (
              <g>
                <line
                  x1={activePoint.x}
                  y1={PAD_TOP}
                  x2={activePoint.x}
                  y2={BASELINE_Y}
                  stroke="url(#bento-guide-line)"
                  strokeWidth={1.25}
                />
                {/* Blocked active dot */}
                {geometry.blockedPoints[resolvedActiveIndex] && (
                  <circle
                    cx={geometry.blockedPoints[resolvedActiveIndex]!.x}
                    cy={geometry.blockedPoints[resolvedActiveIndex]!.y}
                    r={4}
                    fill="#a855f7"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                )}
                {/* Legit glowing double-ring active dot */}
                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r={9}
                  fill="#60a5fa"
                  fillOpacity={0.22}
                />
                <circle
                  cx={activePoint.x}
                  cy={activePoint.y}
                  r={5}
                  fill="#60a5fa"
                  stroke="#ffffff"
                  strokeWidth={2}
                />
              </g>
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
                  className="fill-slate-500 font-mono text-[10px] tabular-nums"
                >
                  {formatBucketTime(bucket.bucketStart, window)}
                </text>
              );
            })}

            {/* Accessible interactive hover / keyboard focus bucket strips */}
            {buckets.map((bucket, idx) => {
              const cx = geometry.xForIndex(idx);
              const stripWidth = Math.max(12, geometry.slotWidth);
              const x = Math.max(PAD_LEFT, cx - stripWidth / 2);
              const w = Math.min(stripWidth, CHART_WIDTH - PAD_RIGHT - x);
              const label = `${formatBucketTime(bucket.bucketStart, window)}: ${bucket.legitRequests} legit, ${bucket.attackerBlocked} blocked attacks, ${bucket.attackerPassed} passed attacks`;

              return (
                <g
                  key={`hit-${bucket.bucketStart}`}
                  role="button"
                  tabIndex={0}
                  aria-label={label}
                  onMouseEnter={() => setHoveredIndex(idx)}
                  onFocus={() => setHoveredIndex(idx)}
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

          {/* Interactive milestone chips */}
          {markers.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-white/[0.06] pt-3">
              {markers.slice(0, 6).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onOpenIncident(m.incidentId)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#1a1c29]/80 px-2.5 py-1 text-[0.72rem] text-slate-300 transition-colors hover:border-white/20 hover:text-white"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: markerColor(m.kind) }}
                  />
                  <span className="font-medium">{m.label}</span>
                  <span className="font-mono text-slate-400">{m.targetId}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
