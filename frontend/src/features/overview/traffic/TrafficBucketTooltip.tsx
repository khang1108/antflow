import type {
  TelemetryTrafficBucket,
  TelemetryTrafficMarker,
  TelemetryWindow,
} from '@/shared/api/telemetryApi';
import {
  formatBucketTime
} from '../telemetryFormatters';

export function TrafficBucketTooltip({
  activeBucket,
  activeBucketMarkers,
  tooltipLeftPct,
  window,
}: {
  activeBucket: TelemetryTrafficBucket;
  activeBucketMarkers: TelemetryTrafficMarker[];
  tooltipLeftPct: number;
  window: TelemetryWindow;
}) {
  return (
    <div
      role="status"
      style={{ left: `${tooltipLeftPct}%` }}
      className="pointer-events-none relative z-20 mb-2 rounded-2xl border border-[#2e2e38] bg-[#181820]/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur-md sm:absolute sm:top-4 sm:mb-0 sm:-ml-26 sm:w-52"
    >
      <div className="flex items-center justify-between border-b border-zinc-800 pb-1 text-[0.72rem] font-semibold text-zinc-100 tabular-nums">
        <span>{formatBucketTime(activeBucket.bucketStart, window)}</span>
        <span className="font-mono text-[0.74rem] font-normal text-zinc-400">
          {activeBucket.p95LatencyMs !== null
            ? `p95 ${Math.round(activeBucket.p95LatencyMs)}ms`
            : `${activeBucket.totalRequests} req`}
        </span>
      </div>
      <div className="mt-1.5 space-y-1 text-[0.72rem] tabular-nums">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-zinc-300">
            <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
            Legit Traffic
          </span>
          <span className="font-mono font-semibold text-zinc-100">
            {activeBucket.legitRequests}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-zinc-300">
            <span className="h-1.5 w-1.5 rounded-full bg-[#fbbf24]" />
            Blocked Attacks
          </span>
          <span className="font-mono font-semibold text-amber-400">
            {activeBucket.attackerBlocked}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-zinc-300">
            <span className="h-1.5 w-1.5 rounded-full bg-[#fb7185]" />
            Passed Attacks
          </span>
          <span
            className={`font-mono font-semibold ${activeBucket.attackerPassed > 0 ? 'text-rose-400' : 'text-zinc-300'
              }`}
          >
            {activeBucket.attackerPassed}
          </span>
        </div>
      </div>
      {activeBucketMarkers.length > 0 && (
        <div className="mt-1.5 space-y-0.5 border-t border-zinc-800 pt-1 text-[0.74rem] text-emerald-400">
          {activeBucketMarkers.map((m) => (
            <div key={m.id} className="truncate">
              • {m.label} ({m.targetId})
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
