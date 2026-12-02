import { useRosterRail } from './roster/useRosterRail';
import { RosterHeader } from './roster/RosterHeader';
import { RosterFilters } from './roster/RosterFilters';
import { RosterWorkerRow } from './roster/RosterWorkerRow';
import { openRepoOnboarding } from './roster/rosterActions';
import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import type { OfficeWorker, WorkerStatus } from '../model/types';

export interface OfficeRosterPanelProps {
  /** Visible workers in the current campus view or active pod. */
  workers: readonly OfficeWorker[];
  selectedWorkerId: string | null;
  onSelectWorker: (workerId: string) => void;
  activeDeptKind?: 'all' | 'fleet_command' | 'repo_department';
  activeDeptName?: string;
}

export function OfficeRosterPanel({
  workers,
  selectedWorkerId,
  onSelectWorker,
  activeDeptKind = 'all',
  activeDeptName,
}: OfficeRosterPanelProps) {
  const isOrgAdmin = useAppStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | WorkerStatus>('all');
  const {
    rosterRef, searchInputRef, forcedExpanded, hasActiveFilter,
    handlePointerEnter, handlePointerLeave, handleFocusCapture, handleBlurCapture,
  } = useRosterRail(pinnedOpen, searchFocused, search, statusFilter);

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

  const onboardButtonTitle = isOrgAdmin
    ? 'Onboard a repository service pod'
    : 'org_admin required';

  return (
    <aside
      ref={rosterRef}
      data-expanded={forcedExpanded ? 'true' : 'false'}
      aria-label="Response team roster"
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      className="af-roster-root pointer-events-none absolute top-3 bottom-16 left-3 z-20 w-[296px] text-zinc-100"
    >
      <div className="af-roster-sensor" aria-hidden="true" />
      <div className="af-roster-shadow" aria-hidden="true" />

      <div className="af-roster-clip">
        <div className="af-roster-cap" aria-hidden="true" />

        <div className="relative z-10 flex h-full w-full flex-col overflow-hidden">
          <RosterHeader
            headerTitle={headerTitle}
            workerCount={workers.length}
            isOrgAdmin={isOrgAdmin}
            onboardButtonTitle={onboardButtonTitle}
            pinnedOpen={pinnedOpen}
            setPinnedOpen={setPinnedOpen}
          />

          <RosterFilters
            handlePointerEnter={handlePointerEnter}
            searchInputRef={searchInputRef}
            hasActiveFilter={hasActiveFilter}
            search={search}
            setSearch={setSearch}
            setSearchFocused={setSearchFocused}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
          />

          {/* Unified Single Scrollable 8-Chibi Roster List (identical avatar coordinates in both states) */}
          <div className="min-h-0 flex-1 space-y-1.5 overflow-x-hidden overflow-y-auto overscroll-contain px-[6px] py-2 [scrollbar-width:thin]">
            {workers.length === 0 ? (
              <div className="flex items-start gap-2.5 px-[6px] py-2">
                <span
                  title={
                    activeDeptKind === 'repo_department'
                      ? `${activeDeptName ?? 'Team room'} is idle`
                      : 'No active agent runs'
                  }
                  className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-dashed border-[#2c2c36] bg-[#15151b] font-mono text-[11px] text-zinc-400"
                >
                  0
                </span>
                <div className="af-rail-reveal af-subcard min-w-0 flex-1 border-dashed px-3 py-3 text-left">
                  <p className="text-xs font-medium text-zinc-200">
                    {activeDeptKind === 'repo_department'
                      ? `${activeDeptName ?? 'Team room'} is idle`
                      : 'No active agent runs'}
                  </p>
                  <p className="mt-1 text-[0.72rem] leading-relaxed text-zinc-400">
                    {activeDeptKind === 'repo_department'
                      ? `No agents are currently running in ${activeDeptName ?? 'this room'}.`
                      : 'Desks remain empty until a campaign run or incident pipeline starts an agent.'}
                  </p>
                </div>
              </div>
            ) : filtered.length === 0 ? (
              <div className="flex items-center gap-2.5 px-[6px] py-3">
                <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-dashed border-[#2c2c36] bg-[#15151b] font-mono text-[11px] text-zinc-400">
                  0
                </span>
                <p className="af-rail-reveal text-[0.75rem] text-zinc-400">
                  No agents match filter.
                </p>
              </div>
            ) : (
              filtered.map((worker) => (
                <RosterWorkerRow
                  key={worker.workerId}
                  worker={worker}
                  selectedWorkerId={selectedWorkerId}
                  onSelectWorker={onSelectWorker}
                />
              ))
            )}
          </div>

          {/* Unified Footer Onboard Control */}
          <div className="flex shrink-0 items-center border-t border-dashed border-[var(--border-subtle-strong)] px-[12px] py-2.5">
            <button
              type="button"
              disabled={!isOrgAdmin}
              onClick={openRepoOnboarding}
              title={onboardButtonTitle}
              aria-label="Onboard a repository service pod"
              className="af-rail-row group flex w-full items-center gap-2.5 rounded-full text-left disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span className="af-rail-icon-hit grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-[#2b2b34] bg-[#18181f] text-zinc-200 transition-colors group-hover:border-zinc-500 group-hover:bg-[#22222b] group-hover:text-zinc-50">
                <Plus className="h-4 w-4" />
              </span>
              <span className="af-rail-reveal truncate text-xs font-medium text-zinc-300 group-hover:text-zinc-100">
                Onboard Service Pod
              </span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
