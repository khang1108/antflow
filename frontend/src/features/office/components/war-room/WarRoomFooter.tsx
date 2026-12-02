import type { Dispatch, SetStateAction } from 'react';

interface WarRoomFooterProps {
  messageCount: number;
  roleFilter: string | null;
  incidentFilter: string;
  searchQuery: string;
  setIncidentFilter: Dispatch<SetStateAction<string>>;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  onClearRoleFilter: () => void;
}

export function WarRoomFooter({
  messageCount,
  roleFilter,
  incidentFilter,
  searchQuery,
  setIncidentFilter,
  setSearchQuery,
  onClearRoleFilter,
}: WarRoomFooterProps) {
  return (
    <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-dashed border-[var(--border-subtle-strong)] bg-[rgba(17,17,21,0.94)] px-4 py-2.5 text-[0.6875rem] text-zinc-400">
      <span className="truncate">
        Broadcast channel · Redacted 1-way SSE ({messageCount})
      </span>
      {(roleFilter || incidentFilter !== 'all' || searchQuery) && (
        <button
          type="button"
          onClick={() => {
            setIncidentFilter('all');
            setSearchQuery('');
            onClearRoleFilter();
          }}
          className="shrink-0 rounded-full border border-[var(--border-input)] bg-[#16161c] px-2.5 py-0.5 text-[0.65rem] font-medium text-sky-400 transition-colors hover:border-sky-400/40 hover:text-sky-300"
        >
          Reset
        </button>
      )}
    </footer>
  );
}
