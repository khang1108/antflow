import type {
  TelemetryTrafficBucket
} from '@/shared/api/telemetryApi';
import {
  formatCompactNumber
} from '../telemetryFormatters';
import { CHART_WIDTH, PAD_LEFT, PAD_RIGHT } from './trafficChartGeometry';

import type { TrafficChartGeometry } from './trafficChartGeometry';

export function TrafficSeriesPaths({
  geometry,
  buckets,
}: {
  geometry: TrafficChartGeometry;
  buckets: TelemetryTrafficBucket[];
}) {
  return (
    <>
      <defs>
        <linearGradient id="bento-legit-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#34d399" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#34d399" stopOpacity="0.01" />
        </linearGradient>
        <linearGradient id="bento-blocked-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fbbf24" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#fbbf24" stopOpacity="0.01" />
        </linearGradient>
        <linearGradient id="bento-guide-line" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#71717a" stopOpacity="0.1" />
          <stop offset="50%" stopColor="#e4e4e7" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#71717a" stopOpacity="0.1" />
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
            stroke="#27272a"
            strokeDasharray={tick.value === 0 ? undefined : '4 4'}
            strokeWidth={1}
          />
          <text
            x={PAD_LEFT - 10}
            y={tick.y + 3.5}
            textAnchor="end"
            className="fill-zinc-400 font-mono text-[11px] tabular-nums"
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
          stroke="#fbbf24"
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
          stroke="#34d399"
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

    </>
  );
}
