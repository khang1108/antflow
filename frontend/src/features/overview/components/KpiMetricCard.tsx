import type { LucideIcon } from 'lucide-react';
import {
  buildSparklineGeometry
} from '../telemetryFormatters';

export interface KpiCardSpec {
  id: string;
  label: string;
  value: string;
  valueClass: string;
  subline: string;
  sublineTone: 'emerald' | 'amber' | 'rose' | 'neutral';
  metaLine: string;
  Icon: LucideIcon;
  iconBoxClass: string;
  strokeColor: string;
  values: number[];
}

const SUBLINE_TONE_CLASS: Record<KpiCardSpec['sublineTone'], string> = {
  emerald: 'text-emerald-400',
  amber: 'text-amber-400',
  rose: 'text-rose-400',
  neutral: 'text-zinc-400',
};

export function KpiMetricCard({ card }: { card: KpiCardSpec }) {
  const spark = buildSparklineGeometry(card.values, 76, 34, 4);
  const gradId = `kpi-spark-${card.id}`;
  const Icon = card.Icon;

  return (
    <div
      key={card.id}
      className="group relative flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-[#16161d]/70 sm:border-b sm:border-dashed sm:border-[var(--border-subtle-strong)] xl:border-b-0"
    >
      {/* Top row: circular icon badge + full untruncated label */}
      <div className="flex items-center gap-2.5">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#2a2a33] bg-[#181820] text-zinc-200"
        >
          <Icon className="h-3.5 w-3.5" />
        </div>
        <div className="text-[0.78rem] font-medium text-zinc-300">
          {card.label}
        </div>
      </div>

      {/* Bottom row: KPI value + trend on left, mini-sparkline on right */}
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div
            className={`af-kpi-value ${card.valueClass}`}
          >
            {card.value}
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-[0.75rem] tabular-nums">
            <span className={`font-medium ${SUBLINE_TONE_CLASS[card.sublineTone]}`}>
              {card.subline}
            </span>
            <span className="text-zinc-400">·</span>
            <span className="text-zinc-400">{card.metaLine}</span>
          </div>
        </div>

        <svg
          aria-hidden="true"
          width={76}
          height={34}
          viewBox="0 0 76 34"
          className="shrink-0 overflow-visible"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={card.strokeColor} stopOpacity="0.24" />
              <stop offset="100%" stopColor={card.strokeColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          {spark.hasSignal ? (
            <>
              {spark.areaPath && <path d={spark.areaPath} fill={`url(#${gradId})`} />}
              <path
                d={spark.linePath}
                fill="none"
                stroke={card.strokeColor}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {spark.endPoint && (
                <>
                  <circle
                    cx={spark.endPoint.x}
                    cy={spark.endPoint.y}
                    r={4.2}
                    fill={card.strokeColor}
                    fillOpacity={0.28}
                  />
                  <circle
                    cx={spark.endPoint.x}
                    cy={spark.endPoint.y}
                    r={2.1}
                    fill={card.strokeColor}
                  />
                </>
              )}
            </>
          ) : (
            <path
              d={spark.linePath}
              fill="none"
              stroke="#3f3f46"
              strokeWidth={1.5}
              strokeDasharray="3 3"
              strokeLinecap="round"
              strokeOpacity={0.75}
            />
          )}
        </svg>
      </div>
    </div>
  );
}
