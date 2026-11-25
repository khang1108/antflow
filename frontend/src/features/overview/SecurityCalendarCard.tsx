import { useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import type { TelemetryCalendarDay } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import {
  buildMonthGridDays,
  formatCalendarMonthLabel,
  formatShortDate,
  toLocalDateKey,
} from './telemetryFormatters';

interface SecurityCalendarCardProps {
  calendarDays: TelemetryCalendarDay[];
  onNavigate: (route: AppRoute) => void;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function SecurityCalendarCard({
  calendarDays,
  onNavigate,
}: SecurityCalendarCardProps) {
  const [todayKey] = useState(() => toLocalDateKey(new Date()));
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), monthIndex: now.getMonth() };
  });
  const [selectedDate, setSelectedDate] = useState<string>(() => toLocalDateKey(new Date()));

  const dayMap = useMemo(() => {
    const map = new Map<string, TelemetryCalendarDay>();
    for (const day of calendarDays) {
      map.set(day.date, day);
    }
    return map;
  }, [calendarDays]);

  const gridCells = useMemo(
    () => buildMonthGridDays(viewMonth.year, viewMonth.monthIndex),
    [viewMonth.monthIndex, viewMonth.year],
  );

  const shiftMonth = (delta: number) => {
    setViewMonth((prev) => {
      const next = new Date(prev.year, prev.monthIndex + delta, 1);
      return { year: next.getFullYear(), monthIndex: next.getMonth() };
    });
  };

  const selectedEntry = dayMap.get(selectedDate) ?? null;

  const summaryParts: string[] = [];
  if (selectedEntry) {
    if (selectedEntry.incidentsCount > 0) {
      summaryParts.push(
        `${selectedEntry.incidentsCount} incident${selectedEntry.incidentsCount === 1 ? '' : 's'}`,
      );
    }
    if (selectedEntry.verifiedFixesCount > 0) {
      summaryParts.push(
        `${selectedEntry.verifiedFixesCount} fix${selectedEntry.verifiedFixesCount === 1 ? '' : 'es'}`,
      );
    }
    if (selectedEntry.shieldsActivatedCount > 0) {
      summaryParts.push(
        `${selectedEntry.shieldsActivatedCount} shield${selectedEntry.shieldsActivatedCount === 1 ? '' : 's'}`,
      );
    }
    if (selectedEntry.auditsCount > 0) {
      summaryParts.push(
        `${selectedEntry.auditsCount} audit${selectedEntry.auditsCount === 1 ? '' : 's'}`,
      );
    }
    if (selectedEntry.escalationsCount > 0) {
      summaryParts.push(
        `${selectedEntry.escalationsCount} escalation${selectedEntry.escalationsCount === 1 ? '' : 's'}`,
      );
    }
  }

  return (
    <section className="flex flex-col rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#161826] via-[#131521] to-[#10111a] p-5 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.7)]">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-white">Security Calendar</h2>
        <button
          type="button"
          onClick={() => onNavigate('watchdog')}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 transition-colors hover:text-white"
        >
          Audits <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {/* Month Switcher */}
      <div className="mb-3 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-100">
          {formatCalendarMonthLabel(viewMonth.year, viewMonth.monthIndex)}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Previous month"
            onClick={() => shiftMonth(-1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={() => shiftMonth(1)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-1 text-center text-[0.68rem] font-medium text-slate-500">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1">
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Cells */}
      <div className="mt-1 grid flex-1 grid-cols-7 gap-1">
        {gridCells.map((cell) => {
          const telemetry = dayMap.get(cell.isoDate);
          const isSelected = selectedDate === cell.isoDate;
          const isToday = todayKey === cell.isoDate;

          const dots: string[] = [];
          if (telemetry) {
            if (telemetry.incidentsCount > 0) dots.push('bg-indigo-400');
            if (telemetry.verifiedFixesCount > 0) dots.push('bg-emerald-400');
            if (telemetry.auditsCount > 0 || telemetry.shieldsActivatedCount > 0) {
              dots.push('bg-amber-400');
            }
            if (telemetry.escalationsCount > 0) dots.push('bg-rose-400');
          }

          return (
            <button
              key={cell.isoDate}
              type="button"
              onClick={() => setSelectedDate(cell.isoDate)}
              aria-label={`${cell.isoDate}${
                telemetry ? `: ${telemetry.incidentsCount} incidents` : ''
              }`}
              aria-pressed={isSelected}
              className="group flex flex-col items-center justify-center py-0.5 focus:outline-none"
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-full text-[0.72rem] tabular-nums transition-all ${
                  isSelected
                    ? 'bg-indigo-500 font-semibold text-white shadow-[0_0_16px_rgba(99,102,241,0.65)]'
                    : isToday
                      ? 'border border-indigo-400/50 bg-indigo-500/15 font-semibold text-indigo-200'
                      : cell.inCurrentMonth
                        ? 'text-slate-200 group-hover:bg-white/[0.07]'
                        : 'text-slate-600 group-hover:bg-white/[0.04]'
                }`}
              >
                {cell.dayOfMonth}
              </span>
              <span className="mt-0.5 flex h-1.5 items-center gap-0.5">
                {dots.slice(0, 3).map((dotClass, idx) => (
                  <span
                    key={`${cell.isoDate}-dot-${idx}`}
                    aria-hidden="true"
                    className={`h-1 w-1 rounded-full ${dotClass}`}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Date Summary Footer */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[0.72rem] text-slate-400 tabular-nums">
        <span className="truncate">
          <strong className="font-medium text-slate-200">
            {formatShortDate(`${selectedDate}T00:00:00`)}:
          </strong>{' '}
          {summaryParts.length > 0 ? summaryParts.join(' · ') : 'No recorded security events'}
        </span>
      </div>
    </section>
  );
}
