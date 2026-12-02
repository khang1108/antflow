import { cn } from '@/shared/lib/cn';
import { ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { MONTHS, pad2, WEEKDAYS } from "./dateTimeValues";

interface DateTimeMenuProps {
  menuRef: RefObject<HTMLDivElement | null>;
  menuPos: { top: number; left: number; };
  applyPresetHours: (hours: number) => void;
  prevMonth: () => void;
  viewMonth: number;
  viewYear: number;
  nextMonth: () => void;
  cells: (number | null)[];
  parsed: Date | null;
  selectDay: (day: number) => void;
  hours: number;
  updateTime: (hours: number, minutes: number) => void;
  minutes: number;
  commit: (next: string) => void;
  setOpen: Dispatch<SetStateAction<boolean>>;
}

export function DateTimeMenu({
  menuRef,
  menuPos,
  applyPresetHours,
  prevMonth,
  viewMonth,
  viewYear,
  nextMonth,
  cells,
  parsed,
  selectDay,
  hours,
  updateTime,
  minutes,
  commit,
  setOpen,
}: DateTimeMenuProps) {
  return (
    <div
      ref={menuRef}
      style={{ top: menuPos.top, left: menuPos.left }}
      className="fixed z-[9999] w-[300px] rounded-2xl border border-[#2b2b36] bg-[#131319] p-3.5 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.85)]"
    >
      {/* Quick Presets */}
      <div className="mb-3 flex flex-wrap gap-1.5">
        {[
          { label: '+24h', hours: 24 },
          { label: '+3d', hours: 72 },
          { label: '+7d', hours: 168 },
          { label: '+30d', hours: 720 },
        ].map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => applyPresetHours(preset.hours)}
            className="rounded-full border border-[#282832] bg-[#1a1a22] px-2.5 py-0.5 font-mono text-[0.68rem] text-zinc-300 transition-colors hover:border-[#3f3f4d] hover:bg-[#22222c] hover:text-zinc-100"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Month Header */}
      <div className="mb-2.5 flex items-center justify-between">
        <button
          type="button"
          onClick={prevMonth}
          aria-label="Previous month"
          className="grid h-7 w-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-[#22222c] hover:text-zinc-100"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="text-xs font-semibold text-zinc-100">
          {MONTHS[viewMonth]} {viewYear}
        </span>
        <button
          type="button"
          onClick={nextMonth}
          aria-label="Next month"
          className="grid h-7 w-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-[#22222c] hover:text-zinc-100"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {/* Weekday Headers */}
      <div className="mb-1 grid grid-cols-7 text-center text-[0.68rem] font-medium text-zinc-500">
        {WEEKDAYS.map((d) => (
          <span key={d} className="py-1">
            {d}
          </span>
        ))}
      </div>

      {/* Days Grid */}
      <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
        {cells.map((day, idx) => {
          if (day === null) return <span key={`empty-${idx}`} />;
          const isSelected =
            parsed !== null &&
            parsed.getFullYear() === viewYear &&
            parsed.getMonth() === viewMonth &&
            parsed.getDate() === day;
          return (
            <button
              key={day}
              type="button"
              onClick={() => selectDay(day)}
              className={cn(
                'grid h-8 w-full place-items-center rounded-lg tabular-nums transition-colors',
                isSelected
                  ? 'bg-[#fb923c] font-semibold text-zinc-950'
                  : 'text-zinc-300 hover:bg-[#22222c] hover:text-zinc-100',
              )}
            >
              {day}
            </button>
          );
        })}
      </div>

      {/* Time Controls & Footer */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-dashed border-[#272732] pt-3">
        <div className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-zinc-400" />
          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            aria-label="Hours"
            value={pad2(hours)}
            onChange={(e) =>
              updateTime(parseInt(e.target.value.replace(/\D/g, ''), 10) || 0, minutes)
            }
            className="w-10 rounded-lg border border-[#282832] bg-[#1a1a22] px-1.5 py-1 text-center font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
          />
          <span className="font-mono text-xs text-zinc-500">:</span>
          <input
            type="text"
            inputMode="numeric"
            maxLength={2}
            aria-label="Minutes"
            value={pad2(minutes)}
            onChange={(e) =>
              updateTime(hours, parseInt(e.target.value.replace(/\D/g, ''), 10) || 0)
            }
            className="w-10 rounded-lg border border-[#282832] bg-[#1a1a22] px-1.5 py-1 text-center font-mono text-xs text-zinc-100 outline-none focus:border-zinc-400"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => commit('')}
            className="rounded-lg px-2 py-1 text-[0.72rem] text-zinc-400 transition-colors hover:bg-[#22222c] hover:text-zinc-200"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg bg-zinc-100 px-2.5 py-1 text-[0.72rem] font-medium text-zinc-950 transition-colors hover:bg-white"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
