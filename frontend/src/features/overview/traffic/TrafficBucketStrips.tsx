import type {
  TelemetryTrafficBucket,
  TelemetryWindow
} from '@/shared/api/telemetryApi';
import type { KeyboardEvent } from 'react';
import {
  formatBucketTime
} from '../telemetryFormatters';
import { CHART_WIDTH, PAD_LEFT, PAD_RIGHT, PAD_TOP, PLOT_HEIGHT } from './trafficChartGeometry';

import type { TrafficChartGeometry } from './trafficChartGeometry';

export function TrafficBucketStrips({
  geometry,
  buckets,
  window,
  setHoveredIndex,
  handleBucketKeyDown,
}: {
  geometry: TrafficChartGeometry;
  buckets: TelemetryTrafficBucket[];
  window: TelemetryWindow;
  setHoveredIndex: (index: number | null) => void;
  handleBucketKeyDown: (idx: number, e: KeyboardEvent<SVGGElement>) => void;
}) {
  return (
    <>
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
            className="cursor-crosshair focus-visible:outline-2 focus-visible:outline-zinc-300"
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
    </>
  );
}
