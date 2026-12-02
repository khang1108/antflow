import type { IncidentListFilter } from '@/shared/api/incidentsApi';
import { Button } from '@/shared/ui/Button';
import { Select } from '@/shared/ui/Select';
import { formatStatusLabel } from '@/shared/ui/statusLabels';
import type { IncidentSource, IncidentStatus } from "@contracts/index";
import {
  Search
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface IncidentListFiltersProps {
  setPage: Dispatch<SetStateAction<number>>;
  loadList: (overrideFilter?: IncidentListFilter) => Promise<void>;
  filter: IncidentListFilter;
  setFilter: (partial: Partial<IncidentListFilter>) => void;
  STATUS_OPTIONS: (IncidentStatus)[];
  ACTION_NEEDED_STATUSES: Set<IncidentStatus>;
  RESOLVED_STATUSES: Set<IncidentStatus>;
  SOURCE_OPTIONS: ("cve" | "audit" | "runtime")[];
}

export function IncidentListFilters({
  setPage,
  loadList,
  filter,
  setFilter,
  STATUS_OPTIONS,
  ACTION_NEEDED_STATUSES,
  RESOLVED_STATUSES,
  SOURCE_OPTIONS,
}: IncidentListFiltersProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          void loadList();
        }}
        className="flex min-w-[200px] flex-1 items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            aria-label="Filter by target ID"
            value={filter.targetId ?? ''}
            onChange={(e) => setFilter({ targetId: e.target.value || undefined })}
            placeholder="Target ID (e.g. minibank-mobile)"
            className="af-capsule-input w-full pl-9"
          />
        </div>
        <Button type="submit" variant="secondary" size="sm">
          Apply
        </Button>
      </form>

      <Select
        ariaLabel="Filter by status"
        value={filter.status ?? ''}
        onChange={(val) => {
          const next = (val || undefined) as IncidentStatus | undefined;
          setPage(1);
          setFilter({ status: next });
          void loadList({ ...filter, status: next });
        }}
        options={[
          { value: '', label: 'All statuses' },
          ...STATUS_OPTIONS.filter((s) => ACTION_NEEDED_STATUSES.has(s)).map((status) => ({
            value: status,
            label: formatStatusLabel(status),
            group: 'Action Needed',
          })),
          ...STATUS_OPTIONS.filter((s) => !ACTION_NEEDED_STATUSES.has(s) && !RESOLVED_STATUSES.has(s)).map((status) => ({
            value: status,
            label: formatStatusLabel(status),
            group: 'In Progress',
          })),
          ...STATUS_OPTIONS.filter((s) => RESOLVED_STATUSES.has(s)).map((status) => ({
            value: status,
            label: formatStatusLabel(status),
            group: 'Resolved / Closed',
          })),
        ]}
      />

      <Select
        ariaLabel="Filter by source"
        value={filter.source ?? ''}
        onChange={(val) => {
          const next = (val || undefined) as IncidentSource | undefined;
          setPage(1);
          setFilter({ source: next });
          void loadList({ ...filter, source: next });
        }}
        options={[
          { value: '', label: 'All sources' },
          ...SOURCE_OPTIONS.map((source) => ({
            value: source,
            label: source.toUpperCase(),
          })),
        ]}
      />
    </div>
  );
}
