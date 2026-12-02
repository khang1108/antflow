import type {
  TelemetryTrafficBucket,
  TelemetryTrafficMarker,
  TelemetryWindow,
} from '@/shared/api/telemetryApi';
import { Button } from '@/shared/ui/Button';
import type { AppRoute } from '@/store/useAppStore';
import { Activity, ArrowRight } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent } from 'react';
import { TrafficBucketTooltip } from './traffic/TrafficBucketTooltip';
import { TrafficChartHeader } from './traffic/TrafficChartHeader';
import { TrafficChartSvg } from './traffic/TrafficChartSvg';
import { buildTrafficChartGeometry, CHART_WIDTH, markerColor } from './traffic/trafficChartGeometry';

interface GatewayTrafficChartProps {
  buckets: TelemetryTrafficBucket[];
  markers: TelemetryTrafficMarker[];
  window: TelemetryWindow;
  onWindowChange?: (window: TelemetryWindow) => void;
  onNavigate: (route: AppRoute) => void;
  onOpenIncident: (incidentId: string) => void;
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
    return buildTrafficChartGeometry(buckets, markers);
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
    <section className="af-island af-island-hover flex flex-col p-5">
      {/* Header */}
      <TrafficChartHeader window={window} onWindowChange={onWindowChange} />

      {/* Empty / Calm Baseline vs Active Spline Chart */}
      {!hasTraffic && markers.length === 0 ? (
        <div className="af-subcard flex flex-1 flex-col items-center justify-center border-dashed px-6 py-10 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-[#2a2a33] bg-[#181820] text-zinc-300">
            <Activity className="h-5 w-5" />
          </div>
          <p className="text-xs font-medium text-zinc-200">
            Calm baseline — no Shield Gateway traffic in this window
          </p>
          <p className="mt-1 max-w-md text-[0.75rem] text-zinc-400">Route traffic through Shield Gateway or run a canary scenario from Signal Sources to view live metrics.</p>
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
        <div className="af-subcard relative p-3.5" onMouseLeave={() => setHoveredIndex(null)}>
          {/* Floating tooltip card above active point */}
          {activeBucket && activePoint && (
            <TrafficBucketTooltip
              activeBucket={activeBucket}
              activeBucketMarkers={activeBucketMarkers}
              tooltipLeftPct={tooltipLeftPct}
              window={window}
            />

          )}

          <TrafficChartSvg
            geometry={geometry}
            buckets={buckets}
            window={window}
            activePoint={activePoint}
            resolvedActiveIndex={resolvedActiveIndex}
            setHoveredIndex={setHoveredIndex}
            handleBucketKeyDown={handleBucketKeyDown}
          />

          {/* Interactive milestone chips */}
          {markers.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
              {markers.slice(0, 6).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onOpenIncident(m.incidentId)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 text-[0.72rem] text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: markerColor(m.kind) }}
                  />
                  <span className="font-medium">{m.label}</span>
                  <span className="font-mono text-zinc-400">{m.targetId}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
