import type { Dispatch, SetStateAction } from 'react';
import { Radio, Search, ChevronDown } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

interface WarRoomHeaderProps {
  isReconnecting: boolean;
  activeAgentCount: number;
  headerSubtitle: string;
  searchOpen: boolean;
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  setCollapsed: Dispatch<SetStateAction<boolean>>;
}

export function WarRoomHeader({
  isReconnecting,
  activeAgentCount,
  headerSubtitle,
  searchOpen,
  setSearchOpen,
  setSearchQuery,
  setCollapsed,
}: WarRoomHeaderProps) {
  return (
    <header className="flex shrink-0 items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] bg-[rgba(17,17,21,0.94)] px-4 py-3">
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#1b1b23] text-sky-300 ring-1 ring-[#2c2c35]">
          <Radio className="h-4 w-4" />
          <span
            className={cn(
              'absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-[#111115]',
              isReconnecting ? 'bg-amber-400' : 'bg-emerald-400',
            )}
          />
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="truncate text-[0.8125rem] leading-tight font-semibold tracking-[-0.01em] text-zinc-100">
              SOC War Room
            </h2>
            <span className="rounded-full border border-[var(--border-input)] bg-[#16161c] px-2 py-px font-mono text-[0.6rem] font-medium text-zinc-400">
              1-way SSE
            </span>
          </div>
          <p
            className={cn(
              'mt-0.5 truncate text-[0.6875rem] leading-tight',
              activeAgentCount > 0
                ? 'font-medium text-sky-400'
                : isReconnecting
                  ? 'text-amber-400'
                  : 'text-zinc-400',
            )}
          >
            {headerSubtitle}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setSearchOpen((v) => {
              if (v) setSearchQuery('');
              return !v;
            });
          }}
          aria-label="Search War Room messages"
          className={cn(
            'grid h-7 w-7 place-items-center rounded-full transition-colors active:scale-95',
            searchOpen
              ? 'bg-sky-400/15 text-sky-300'
              : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100',
          )}
        >
          <Search className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Collapse SOC War Room Chat"
          className="grid h-7 w-7 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-[#1e1e26] hover:text-zinc-100 active:scale-95"
        >
          <ChevronDown className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
