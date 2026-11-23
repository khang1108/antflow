import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Avatar } from '@/shared/ui/Avatar';
import { OFFICE_ANCHORS_BY_ID } from '../simulation/floorPlan';
import { OFFICE_STATUS_META, ZONE_LABELS } from '../model/tokens';
import type { OfficeWorker, WorkerStatus } from '../model/types';

interface OfficeRosterPanelProps {
  /** The fixed response team, each member already bound to its desk. */
  workers: readonly OfficeWorker[];
  selectedWorkerId: string | null;
  onSelectWorker: (workerId: string) => void;
}

const FILTER_OPTIONS: readonly { id: 'all' | WorkerStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'working', label: 'Working' },
  { id: 'idle', label: 'Idle' },
  { id: 'meeting', label: 'Meeting' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'error', label: 'Error' },
];

export function OfficeRosterPanel({
  workers,
  selectedWorkerId,
  onSelectWorker,
}: OfficeRosterPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | WorkerStatus>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workers.filter((worker) => {
      if (statusFilter !== 'all' && worker.status !== statusFilter) return false;
      if (!q) return true;
      return (
        worker.displayName.toLowerCase().includes(q) ||
        worker.role.toLowerCase().includes(q) ||
        worker.department.toLowerCase().includes(q)
      );
    });
  }, [search, statusFilter, workers]);

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        aria-label="Expand response team roster"
        className="pointer-events-auto absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-xl border border-[#26344c] bg-[#0e1729]/92 px-2.5 py-2 text-xs font-semibold text-[#edf3ff] shadow-xl backdrop-blur hover:bg-[#17243a]"
      >
        <ChevronRight className="h-4 w-4 text-[#60a5fa]" />
        <span>Response team ({workers.length})</span>
      </button>
    );
  }

  return (
    <aside
      aria-label="Response team roster"
      className="pointer-events-auto absolute bottom-16 left-3 top-3 z-10 flex w-72 flex-col overflow-hidden rounded-xl border border-[#26344c] bg-[#0e1729]/92 text-[#edf3ff] shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between border-b border-[#1c2a42] px-3 py-2.5">
        <div>
          <h2 className="text-xs font-bold text-[#edf3ff]">
            Response Team ({workers.length})
          </h2>
          <p className="text-[10px] text-[#8898b3]">Click an agent to inspect</p>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Collapse response team roster"
          className="grid h-6 w-6 place-items-center rounded-md text-[#8898b3] hover:bg-[#17243a] hover:text-[#edf3ff]"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Search + quick status filters */}
      <div className="space-y-2 border-b border-[#1c2a42] px-2.5 py-2">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[#8898b3]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, role..."
            aria-label="Search agents in roster"
            className="w-full rounded-lg border border-[#26344c] bg-[#09101f] py-1 pr-2 pl-7 text-[11px] text-[#edf3ff] placeholder:text-[#64748b] focus:border-[#60a5fa] focus:outline-none"
          />
        </label>

        <div className="flex flex-wrap gap-1">
          {FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={cn(
                  'rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors',
                  active
                    ? 'border-[#3b82f6] bg-[#2563eb] text-white'
                    : 'border-[#26344c] bg-[#121e34] text-[#9fb2cc] hover:border-[#60a5fa] hover:text-[#edf3ff]',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Agent list or empty state */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {workers.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-3 py-8 text-center">
            <p className="text-xs font-semibold text-[#edf3ff]">
              No response team members yet
            </p>
            <p className="text-[11px] leading-relaxed text-[#8898b3]">
              The response team is provisioned automatically for every organization. Reload to sync it.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px] text-[#8898b3]">
            No agents match filter.
          </p>
        ) : (
          filtered.map((worker) => {
            const selected = worker.workerId === selectedWorkerId;
            const meta = OFFICE_STATUS_META[worker.status];
            const deskZone =
              OFFICE_ANCHORS_BY_ID.get(worker.deskAnchorId)?.zoneId ?? 'workstations_a';

            return (
              <button
                key={worker.workerId}
                type="button"
                onClick={() => onSelectWorker(worker.workerId)}
                className={cn(
                  'flex w-full items-start gap-2 rounded-lg border p-2 text-left transition-colors',
                  selected
                    ? 'border-[#60a5fa] bg-[#1a2d4d] shadow-xs'
                    : 'border-transparent bg-[#121e34]/75 hover:border-[#3b5580] hover:bg-[#172642]',
                )}
              >
                <Avatar
                  initials={worker.initials}
                  src={worker.avatarUrl}
                  color="blue"
                  size="sm"
                  className="mt-0.5 border border-[#2b3f61]"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-bold text-[#edf3ff]">
                    {worker.displayName}
                  </div>
                  <p className="truncate text-[10px] text-[#8898b3]">{worker.role}</p>
                  <p className="truncate font-mono text-[9px] text-[#8898b3]">
                    {worker.modelLabel}
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-1">
                    <span
                      className="inline-flex items-center rounded border px-1.5 py-px text-[9px] font-semibold"
                      style={{
                        color: meta.color,
                        backgroundColor: meta.bg,
                        borderColor: meta.border,
                      }}
                    >
                      {meta.label}
                    </span>
                    <span className="truncate font-mono text-[9px] text-[#8898b3]">
                      {worker.deskAnchorId} · {ZONE_LABELS[deskZone].replace('Workstations ', '')}
                    </span>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
