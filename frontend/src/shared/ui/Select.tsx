import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

export interface SelectOption {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
}

interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: readonly SelectOption[];
  ariaLabel?: string;
  disabled?: boolean;
  title?: string;
  className?: string;
  menuAlign?: 'left' | 'right';
}

export function Select({
  value,
  onChange,
  options,
  ariaLabel,
  disabled = false,
  title,
  className,
  menuAlign = 'left',
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; minWidth: number } | null>(
    null,
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const minWidth = Math.max(180, rect.width);
    const rawLeft = menuAlign === 'right' ? rect.right - minWidth : rect.left;
    const left = Math.max(8, Math.min(window.innerWidth - minWidth - 8, rawLeft));
    setMenuPos({ top: rect.bottom + 8, left, minWidth });
  }, [menuAlign]);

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

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? options[0],
    [options, value],
  );

  const grouped = useMemo(() => {
    const sections: { group: string | null; items: SelectOption[] }[] = [];
    for (const opt of options) {
      const g = opt.group ?? null;
      const last = sections[sections.length - 1];
      if (last && last.group === g) {
        last.items.push(opt);
      } else {
        sections.push({ group: g, items: [opt] });
      }
    }
    return sections;
  }, [options]);

  const menu =
    open && menuPos && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              top: menuPos.top,
              left: menuPos.left,
              minWidth: menuPos.minWidth,
            }}
            className="fixed z-[9999] max-h-72 overflow-y-auto rounded-2xl border border-[#2b2b36] bg-[#131319] p-1.5 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.85)]"
          >
            {grouped.map((sec, sIdx) => (
              <div key={sec.group ?? `sec-${sIdx}`}>
                {sec.group && (
                  <div className="px-2.5 pt-2 pb-1 text-[0.66rem] font-semibold tracking-wider text-zinc-500 uppercase">
                    {sec.group}
                  </div>
                )}
                {sec.items.map((opt) => {
                  const isSelected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onClick={() => {
                        onChange(opt.value);
                        setOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors',
                        isSelected
                          ? 'bg-[#272733] font-medium text-white'
                          : 'text-zinc-300 hover:bg-[#22222c] hover:text-zinc-50',
                        opt.disabled && 'cursor-not-allowed opacity-45',
                      )}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#fb923c]" />}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        title={title}
        onClick={() => {
          if (!open) updatePosition();
          setOpen((v) => !v);
        }}
        className={cn(
          'af-capsule-select inline-flex items-center justify-between gap-2 text-left',
          className,
        )}
      >
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown
          className={cn(
            'h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform duration-150',
            open && 'rotate-180',
          )}
        />
      </button>
      {menu}
    </div>
  );
}
