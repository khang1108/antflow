import { cn } from '@/shared/lib/cn';
import { Calendar } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DateTimeMenu } from "./datetime/DateTimeMenu";
import { formatLocalValue, pad2, parseLocalValue } from "./datetime/dateTimeValues";

interface DateTimePickerProps {
  value?: string;
  defaultValue?: string;
  onChange?: (next: string) => void;
  name?: string;
  required?: boolean;
  className?: string;
  placeholder?: string;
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
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; } | null>(null);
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
          <DateTimeMenu
            menuRef={menuRef}
            menuPos={menuPos}
            applyPresetHours={applyPresetHours}
            prevMonth={prevMonth}
            viewMonth={viewMonth}
            viewYear={viewYear}
            nextMonth={nextMonth}
            cells={cells}
            parsed={parsed}
            selectDay={selectDay}
            hours={hours}
            updateTime={updateTime}
            minutes={minutes}
            commit={commit}
            setOpen={setOpen}
          />,
          document.body,
        )}
    </div>
  );
}
