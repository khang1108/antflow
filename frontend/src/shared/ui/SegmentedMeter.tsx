import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export type SegmentedMeterTone = 'emerald' | 'amber' | 'rose' | 'sky' | 'zinc';

export interface SegmentedMeterProps {
  /** Percentage value from 0 to 100. */
  value: number;
  /** Number of vertical capsule ticks. Defaults to 24. */
  segments?: number;
  tone?: SegmentedMeterTone;
  label?: ReactNode;
  valueLabel?: ReactNode;
  caption?: ReactNode;
  icon?: ReactNode;
  compact?: boolean;
  className?: string;
}

const ACTIVE_TICK_CLASS: Record<SegmentedMeterTone, string> = {
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-400',
  rose: 'bg-rose-400',
  sky: 'bg-sky-400',
  zinc: 'bg-zinc-200',
};

export function SegmentedMeter({
  value,
  segments = 24,
  tone = 'emerald',
  label,
  valueLabel,
  caption,
  icon,
  compact = false,
  className,
}: SegmentedMeterProps) {
  const safeSegments = Math.max(1, Math.min(48, Math.round(segments)));
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  const filledCount = Math.round((clamped / 100) * safeSegments);
  const activeClass = ACTIVE_TICK_CLASS[tone];
  const ariaLabel = typeof label === 'string' ? label : undefined;

  return (
    <div className={cn('min-w-0', className)}>
      {(label !== undefined || valueLabel !== undefined || icon !== undefined) && (
        <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-zinc-200">
            {icon && <span className="shrink-0 text-zinc-400">{icon}</span>}
            {label !== undefined && <span className="truncate">{label}</span>}
          </span>
          {valueLabel !== undefined && (
            <span className="shrink-0 font-mono text-[0.78rem] font-semibold text-zinc-100 tabular-nums">
              {valueLabel}
            </span>
          )}
        </div>
      )}

      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
        aria-label={ariaLabel}
        className={cn(
          'flex w-full items-center',
          compact ? 'gap-[2px]' : 'gap-[3px]',
        )}
      >
        {Array.from({ length: safeSegments }, (_, idx) => {
          const active = idx < filledCount;
          return (
            <span
              key={idx}
              aria-hidden="true"
              className={cn(
                'min-w-[2.5px] max-w-[4px] flex-1 rounded-full transition-colors duration-200',
                compact ? 'h-2.5' : 'h-3.5',
                active ? activeClass : 'bg-[#26262f]',
              )}
            />
          );
        })}
      </div>

      {caption !== undefined && (
        <div className="mt-1.5 truncate text-[0.75rem] text-zinc-400">{caption}</div>
      )}
    </div>
  );
}
