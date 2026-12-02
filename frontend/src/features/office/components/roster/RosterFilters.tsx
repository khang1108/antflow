import type { Dispatch, RefObject, SetStateAction } from 'react';
import { Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { WorkerStatus } from '../../model/types';

const FILTER_OPTIONS: readonly { id: 'all' | WorkerStatus; label: string; }[] = [
  { id: 'all', label: 'All' },
  { id: 'working', label: 'Working' },
  { id: 'collaborating', label: 'Collab' },
  { id: 'meeting', label: 'Meeting' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'idle', label: 'Idle' },
  { id: 'error', label: 'Error' },
];

interface RosterFiltersProps {
  handlePointerEnter: () => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  hasActiveFilter: boolean;
  search: string;
  setSearch: Dispatch<SetStateAction<string>>;
  setSearchFocused: Dispatch<SetStateAction<boolean>>;
  statusFilter: 'all' | WorkerStatus;
  setStatusFilter: Dispatch<SetStateAction<'all' | WorkerStatus>>;
}

export function RosterFilters({
  handlePointerEnter,
  searchInputRef,
  hasActiveFilter,
  search,
  setSearch,
  setSearchFocused,
  statusFilter,
  setStatusFilter,
}: RosterFiltersProps) {
  return (
    <div className="shrink-0 space-y-2 border-b border-dashed border-[var(--border-subtle-strong)] px-[12px] py-2">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => {
            handlePointerEnter();
            searchInputRef.current?.focus();
          }}
          aria-label="Focus roster search"
          title="Search agents"
          className="af-rail-icon-hit relative grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-[var(--border-input)] bg-[#16161d] text-zinc-400 transition-colors hover:border-zinc-500 hover:text-zinc-100"
        >
          <Search className="h-3.5 w-3.5" />
          {hasActiveFilter && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-[#121217]"
            />
          )}
        </button>

        <div className="af-rail-reveal min-w-0 flex-1">
          <input
            ref={searchInputRef}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            placeholder="Name, role, pod…"
            aria-label="Search agents in roster"
            className="af-capsule-input h-[34px] w-full px-3 text-[0.75rem] select-text"
          />
        </div>
      </div>

      <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {FILTER_OPTIONS.map((opt) => {
          const active = statusFilter === opt.id;
          const isFirstPill = opt.id === 'all';
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={cn(
                'shrink-0 rounded-full border py-0.5 text-[0.6875rem] font-medium transition-colors',
                isFirstPill
                  ? 'af-rail-icon-hit min-w-[38px] px-2 text-center'
                  : 'af-rail-reveal px-2',
                active
                  ? 'border-zinc-100 bg-zinc-100 text-zinc-950'
                  : 'border-[#27272f] bg-[#16161c] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
