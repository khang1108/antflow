import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Avatar } from '@/shared/ui/Avatar';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { OFFICE_ANCHORS_BY_ID } from '../simulation/floorPlan';
import { OFFICE_STATUS_META, ZONE_LABELS } from '../model/tokens';
import type { OfficeWorker, WorkerStatus } from '../model/types';

interface OfficeRosterPanelProps {
  /** Visible workers in the current campus view or active pod. */
  workers: readonly OfficeWorker[];
  selectedWorkerId: string | null;
  onSelectWorker: (workerId: string) => void;
  activeDeptKind?: 'all' | 'fleet_command' | 'repo_department';
  activeDeptName?: string;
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
  activeDeptKind = 'all',
  activeDeptName,
}: OfficeRosterPanelProps) {
  const isOrgAdmin = useWorkforceStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | WorkerStatus>('all');

  const headerTitle =
    activeDeptKind === 'repo_department' && activeDeptName
      ? `${activeDeptName} (${workers.length})`
      : activeDeptKind === 'fleet_command'
        ? `${activeDeptName || 'Security HQ'} (${workers.length})`
        : `Shared Team (${workers.length})`;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workers.filter((worker) => {
      if (statusFilter !== 'all' && worker.status !== statusFilter) return false;
      if (!q) return true;
      return (
        worker.displayName.toLowerCase().includes(q) ||
        worker.role.toLowerCase().includes(q) ||
        worker.department.toLowerCase().includes(q) ||
        (worker.assignedTargetId?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [search, statusFilter, workers]);

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        aria-label="Expand response team roster"
        className="pointer-events-auto absolute top-3 left-3 z-10 inline-flex items-center gap-2 rounded-full border border-[rgba(63,63,70,0.55)] bg-[rgba(17,17,21,0.92)] px-3.5 py-2 text-xs font-medium text-zinc-100 shadow-[0_18px_42px_-14px_rgba(0,0,0,0.58)] backdrop-blur-[18px] transition-colors hover:border-zinc-500/70 hover:bg-[#191920]"
      >
        <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
        <span>{headerTitle}</span>
      </button>
    );
  }

  return (
    <aside
      aria-label="Response team roster"
      className="af-island pointer-events-auto absolute top-3 bottom-16 left-3 z-10 flex w-72 flex-col overflow-hidden text-zinc-100"
    >
      <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#26262f] px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-xs font-semibold text-zinc-100">
            {headerTitle}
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
            title={isOrgAdmin ? 'Onboard a repository service pod' : 'org_admin required'}
            className="inline-flex h-6.5 items-center rounded-full border border-[#2b2b34] bg-[#18181f] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-[#22222b] hover:text-zinc-50 disabled:cursor-not-allowed disabled:opacity-45"
          >
            + Add Repo
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse response team roster"
            className="grid h-6.5 w-6.5 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-[#1e1e26] hover:text-zinc-100"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Search + quick status filters */}
      <div className="space-y-2 border-b border-dashed border-[#26262f] px-3 py-2.5">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, role, pod…"
            aria-label="Search agents in roster"
            className="af-capsule-input h-8 w-full pr-3 pl-8.5 text-[0.75rem]"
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
                  'rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium transition-colors',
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

      {/* Agent list or empty state */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
        {workers.length === 0 ? (
          activeDeptKind === 'repo_department' ? (
            <div className="af-subcard border-dashed px-3.5 py-6 text-center">
              <p className="text-xs font-medium text-zinc-200">
                Service Pod on standby
              </p>
              <p className="mt-1.5 text-[0.72rem] leading-relaxed text-zinc-400">
                No specialists are currently deployed to {activeDeptName ?? 'this Service Pod'} — all 8 agents are stationed at Security HQ.
              </p>
            </div>
          ) : (
            <div className="af-subcard border-dashed flex flex-col items-center justify-center gap-2 px-3.5 py-7 text-center">
              <p className="text-xs font-medium text-zinc-200">
                No response team members yet
              </p>
              <p className="text-[0.75rem] leading-relaxed text-zinc-500">
                The response team is provisioned automatically for every organization. Reload to sync it.
              </p>
            </div>
          )
        ) : filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-[0.75rem] text-zinc-500">
            No agents match filter.
          </p>
        ) : (
          filtered.map((worker) => {
            const selected = worker.workerId === selectedWorkerId;
            const meta = OFFICE_STATUS_META[worker.status];
            const isHolo = Boolean(worker.isHoloRelay || worker.deploymentMode === 'holo_relay');
            const isField = !isHolo && worker.deploymentMode === 'field';
            const anchorId = isField || isHolo ? worker.seatAnchorId : worker.deskAnchorId;
            const zoneId = OFFICE_ANCHORS_BY_ID.get(anchorId)?.zoneId ?? 'workstations_a';
            const locationLabel =
              zoneId === 'service_pod'
                ? anchorId
                : `${anchorId} · ${ZONE_LABELS[zoneId].replace('Workstations ', '')}`;

            const deploymentTag = isHolo
              ? {
                  text: `HOLO · ${worker.assignedTargetId ?? worker.department}`,
                  className: 'border-sky-400/35 bg-sky-400/10 text-sky-300',
                  title: `Holo-Relay projection in ${worker.assignedTargetId ?? worker.department}`,
                }
              : isField
                ? {
                    text: `→ ${worker.assignedTargetId ?? worker.department}`,
                    className:
                      worker.status === 'waiting'
                        ? 'border-amber-400/35 bg-amber-400/10 text-amber-300'
                        : 'border-emerald-400/35 bg-emerald-400/10 text-emerald-300',
                    title: `Field specialist deployed to ${worker.assignedTargetId ?? worker.department}`,
                  }
                : {
                    text: 'HQ',
                    className: 'border-[#2c2c35] bg-[#18181f] text-zinc-400',
                    title: worker.assignedTargetId
                      ? `Stationed at Security HQ · assisting ${worker.assignedTargetId}`
                      : 'Stationed at Security HQ',
                  };

            return (
              <button
                key={worker.workerId}
                type="button"
                data-selected={selected}
                onClick={() => onSelectWorker(worker.workerId)}
                className={cn(
                  'af-row-capsule flex w-full items-start gap-2.5 p-2.5 text-left',
                  !selected && 'bg-[#14141a]/75',
                )}
              >
                <Avatar
                  initials={worker.initials}
                  src={worker.avatarUrl}
                  size="sm"
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-[0.75rem] font-medium text-zinc-100">
                      {worker.displayName}
                    </span>
                    <span
                      title={deploymentTag.title}
                      className={cn(
                        'max-w-[7.25rem] shrink-0 truncate rounded-full border px-1.5 py-px font-mono text-[0.625rem] font-medium',
                        deploymentTag.className,
                      )}
                    >
                      {deploymentTag.text}
                    </span>
                  </div>
                  <p className="truncate text-[0.6875rem] text-zinc-400">{worker.role}</p>
                  <p className="truncate font-mono text-[0.6875rem] text-zinc-500">
                    {worker.modelLabel}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-1">
                    <span
                      title={worker.activityLabel}
                      className="inline-flex items-center gap-1 rounded-full border px-2 py-px text-[0.65rem] font-medium"
                      style={{
                        color: meta.color,
                        backgroundColor: meta.bg,
                        borderColor: meta.border,
                      }}
                    >
                      {meta.label}
                    </span>
                    <span className="truncate font-mono text-[0.65rem] text-zinc-500">
                      {locationLabel}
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
