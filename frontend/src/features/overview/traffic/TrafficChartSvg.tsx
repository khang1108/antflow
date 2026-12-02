import type {
  TelemetryTrafficBucket,
  TelemetryWindow
} from '@/shared/api/telemetryApi';
import type { KeyboardEvent } from 'react';
import {
  formatBucketTime,
  type SplinePoint
} from '../telemetryFormatters';
import { TrafficBucketStrips } from './TrafficBucketStrips';
import { TrafficSeriesPaths } from './TrafficSeriesPaths';
import { BASELINE_Y, CHART_HEIGHT, CHART_WIDTH, PAD_TOP } from './trafficChartGeometry';

import type { TrafficChartGeometry } from './trafficChartGeometry';

export function TrafficChartSvg({
  geometry,
  buckets,
  window,
  activePoint,
  resolvedActiveIndex,
  setHoveredIndex,
  handleBucketKeyDown,
}: {
  geometry: TrafficChartGeometry;
  buckets: TelemetryTrafficBucket[];
  window: TelemetryWindow;
  activePoint: SplinePoint | null;
  resolvedActiveIndex: number | null;
  setHoveredIndex: (index: number | null) => void;
  handleBucketKeyDown: (idx: number, e: KeyboardEvent<SVGGElement>) => void;
}) {
  return (
    <svg
      viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
      role="img"
      aria-label="Security Traffic and Interception spline area chart"
      className="h-auto w-full select-none overflow-visible"
    >
      <TrafficSeriesPaths geometry={geometry} buckets={buckets} />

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
            stroke="#111114"
            strokeWidth={1.5}
          />
        </g>
      ))}

      {/* Active vertical guide line + double-ring active dot */}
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
              fill="#fbbf24"
              stroke="#f4f4f5"
              strokeWidth={1.5}
            />
          )}
          {/* Legit glowing double-ring active dot */}
          <circle
            cx={activePoint.x}
            cy={activePoint.y}
            r={9}
            fill="#34d399"
            fillOpacity={0.2}
          />
          <circle
            cx={activePoint.x}
            cy={activePoint.y}
            r={5}
            fill="#34d399"
            stroke="#f4f4f5"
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
            className="fill-zinc-400 font-mono text-[11px] tabular-nums"
          >
            {formatBucketTime(bucket.bucketStart, window)}
          </text>
        );
      })}

      <TrafficBucketStrips
        geometry={geometry}
        buckets={buckets}
        window={window}
        setHoveredIndex={setHoveredIndex}
        handleBucketKeyDown={handleBucketKeyDown}
      />

    </svg>
  );
}
