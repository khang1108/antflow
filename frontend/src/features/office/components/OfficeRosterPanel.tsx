import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Avatar } from '@/shared/ui/Avatar';
import { useWorkforceStore } from '@/store/useWorkforceStore';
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
  { id: 'collaborating', label: 'Collab' },
  { id: 'meeting', label: 'Meeting' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'idle', label: 'Idle' },
  { id: 'error', label: 'Error' },
];

export function OfficeRosterPanel({
  workers,
  selectedWorkerId,
  onSelectWorker,
}: OfficeRosterPanelProps) {
  const isOrgAdmin = useWorkforceStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );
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
        className="pointer-events-auto absolute top-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#111114]/92 px-3 py-2 text-xs font-medium text-zinc-100 shadow-xl backdrop-blur transition-colors hover:border-zinc-700 hover:bg-[#17171b]"
      >
        <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
        <span>Response team ({workers.length})</span>
      </button>
    );
  }

  return (
    <aside
      aria-label="Response team roster"
      className="pointer-events-auto absolute top-3 bottom-16 left-3 z-10 flex w-72 flex-col overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]/92 text-zinc-100 shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-3 py-2.5">
        <div className="min-w-0">
          <h2 className="truncate text-xs font-semibold text-zinc-100">
            Response Team ({workers.length})
          </h2>
          <p className="truncate text-[0.6875rem] text-zinc-500">Click an agent to inspect</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!isOrgAdmin}
            onClick={() =>
              window.dispatchEvent(new CustomEvent('antflow:open-repo-onboarding'))
            }
            title={isOrgAdmin ? 'Onboard a repository department' : 'org_admin required'}
            className="inline-flex h-6 items-center rounded-md border border-zinc-700 bg-zinc-900 px-2 text-[11px] font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-zinc-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            + Add Repo
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse response team roster"
            className="grid h-6 w-6 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Search + quick status filters */}
      <div className="space-y-2 border-b border-zinc-800/80 px-2.5 py-2">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, role…"
            aria-label="Search agents in roster"
            className="h-7 w-full rounded-md border border-zinc-800 bg-[#09090b] pr-2 pl-8 text-[0.75rem] text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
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
                  'rounded border px-1.5 py-0.5 text-[0.6875rem] font-medium transition-colors',
                  active
                    ? 'border-zinc-400 bg-zinc-800 text-zinc-100'
                    : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:border-zinc-700 hover:text-zinc-200',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Agent list or empty state */}
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {workers.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-3 py-8 text-center">
            <p className="text-xs font-medium text-zinc-200">
              No response team members yet
            </p>
            <p className="text-[0.75rem] leading-relaxed text-zinc-500">
              The response team is provisioned automatically for every organization. Reload to sync it.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-[0.75rem] text-zinc-500">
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
                  'flex w-full items-start gap-2.5 rounded-md border p-2 text-left transition-colors',
                  selected
                    ? 'border-zinc-600 bg-zinc-800/80'
                    : 'border-transparent bg-[#09090b]/70 hover:border-zinc-800 hover:bg-zinc-900',
                )}
              >
                <Avatar
                  initials={worker.initials}
                  src={worker.avatarUrl}
                  color="blue"
                  size="sm"
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[0.75rem] font-medium text-zinc-100">
                    {worker.displayName}
                  </div>
                  <p className="truncate text-[0.6875rem] text-zinc-400">{worker.role}</p>
                  <p className="truncate font-mono text-[0.6875rem] text-zinc-500">
                    {worker.modelLabel}
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-1">
                    <span
                      title={worker.activityLabel}
                      className="inline-flex items-center gap-1 rounded border px-1.5 py-px text-[0.6875rem] font-medium"
                      style={{
                        color: meta.color,
                        backgroundColor: meta.bg,
                        borderColor: meta.border,
                      }}
                    >
                      {meta.label}
                    </span>
                    <span className="truncate font-mono text-[0.6875rem] text-zinc-500">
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
