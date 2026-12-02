import type { Dispatch, RefObject, SetStateAction } from 'react';
import { Search, X } from 'lucide-react';
import type { IncidentActivityMeta } from '../../state/incidentActivity';

interface WarRoomFiltersProps {
  incidentFilter: string;
  setIncidentFilter: Dispatch<SetStateAction<string>>;
  trackedIncidents: readonly IncidentActivityMeta[];
  roleFilter: string | null;
  onClearRoleFilter: () => void;
  searchOpen: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  searchQuery: string;
  setSearchQuery: Dispatch<SetStateAction<string>>;
}

export function WarRoomFilters({
  incidentFilter,
  setIncidentFilter,
  trackedIncidents,
  roleFilter,
  onClearRoleFilter,
  searchOpen,
  searchInputRef,
  searchQuery,
  setSearchQuery,
}: WarRoomFiltersProps) {
  return (
    <div className="shrink-0 space-y-1.5 border-b border-dashed border-[var(--border-subtle-strong)] bg-[rgba(17,17,21,0.94)] px-3.5 py-2 text-[0.6875rem]">
      <div className="flex items-center gap-1.5">
        <select
          aria-label="Filter War Room by incident"
          value={incidentFilter}
          onChange={(e) => setIncidentFilter(e.target.value)}
          className="af-capsule-select h-7 min-w-0 flex-1 px-3 text-[0.6875rem] text-zinc-200"
        >
          <option value="all">
            All tracked incidents ({trackedIncidents.length})
          </option>
          {trackedIncidents.map((inc) => (
            <option
              key={inc.incidentId ?? ''}
              value={inc.incidentId ?? ''}>
              {inc.incidentTitle ?? inc.incidentId}
            </option>
          ))}
        </select>

        {roleFilter && (
          <button
            type="button"
            onClick={onClearRoleFilter}
            className="inline-flex max-w-[10.5rem] shrink-0 items-center gap-1 rounded-full border border-sky-400/35 bg-sky-400/12 px-2.5 py-0.5 text-[0.65rem] font-medium text-sky-300 transition-colors hover:bg-sky-400/20 active:scale-95"
          >
            <span className="truncate">@{roleFilter}</span>
            <X className="h-2.5 w-2.5 shrink-0" />
          </button>
        )}
      </div>

      {searchOpen && (
        <div className="disclosure-enter relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3 w-3 text-zinc-400" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter messages, CVE, target…"
            aria-label="Filter War Room text"
            className="af-capsule-input h-7 w-full pr-7 pl-7 text-[0.6875rem]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 text-zinc-400 hover:text-zinc-200"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
