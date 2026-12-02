import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

interface DateTimePickerProps {
  value?: string;
  defaultValue?: string;
  onChange?: (next: string) => void;
  name?: string;
  required?: boolean;
  className?: string;
  placeholder?: string;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatLocalValue(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseLocalValue(val: string | undefined): Date | null {
  if (!val) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(val.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function DateTimePicker({
  value,
  defaultValue = '',
  onChange,
  name,
  required,
  className,
  placeholder = 'Select date & time',
}: DateTimePickerProps) {
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState(defaultValue);
  const currentValue = isControlled ? value : internalValue;

  const parsed = useMemo(() => parseLocalValue(currentValue), [currentValue]);
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [viewYear, setViewYear] = useState(() => (parsed ?? new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (parsed ?? new Date()).getMonth());

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = 300;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left));
    setMenuPos({ top: rect.bottom + 8, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, updatePosition]);

  const commit = (next: string) => {
    if (!isControlled) setInternalValue(next);
    onChange?.(next);
  };

  const applyPresetHours = (hours: number) => {
    const d = new Date();
    d.setTime(d.getTime() + hours * 3600_000);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    commit(formatLocalValue(d));
  };

  const selectDay = (day: number) => {
    const base = parsed ?? new Date();
    const next = new Date(viewYear, viewMonth, day, base.getHours(), base.getMinutes());
    commit(formatLocalValue(next));
  };

  const updateTime = (hours: number, minutes: number) => {
    const base = parsed ?? new Date(viewYear, viewMonth, 1, 0, 0);
    const next = new Date(
      base.getFullYear(),
      base.getMonth(),
      base.getDate(),
      Math.max(0, Math.min(23, hours)),
      Math.max(0, Math.min(59, minutes)),
    );
    commit(formatLocalValue(next));
  };

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const hours = parsed ? parsed.getHours() : 0;
  const minutes = parsed ? parsed.getMinutes() : 0;
  const displayLabel = parsed
    ? `${parsed.getFullYear()}-${pad2(parsed.getMonth() + 1)}-${pad2(parsed.getDate())} ${pad2(hours)}:${pad2(minutes)}`
    : placeholder;

  return (
    <div ref={containerRef} className="relative">
      {name && <input type="hidden" name={name} value={currentValue} required={required} />}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (!open) {
            updatePosition();
            if (parsed) {
              setViewYear(parsed.getFullYear());
              setViewMonth(parsed.getMonth());
            }
          }
          setOpen((v) => !v);
        }}
        className={cn(
          'af-capsule-input flex w-full items-center justify-between gap-2 text-left font-mono text-xs',
          !parsed && 'text-zinc-500',
          className,
        )}
      >
        <span className="truncate">{displayLabel}</span>
        <Calendar className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
      </button>

      {open &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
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
        </div>,
        document.body,
      )}
    </div>
  );
}
