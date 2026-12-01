import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import { Pin, PinOff, Plus, Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { markUiMotionActive } from '@/shared/lib/uiMotionGate';
import { Avatar } from '@/shared/ui/Avatar';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { OFFICE_ANCHORS_BY_ID } from '../simulation/floorPlan';
import { OFFICE_STATUS_META, STAGE_ROOM_META, ZONE_LABELS } from '../model/tokens';
import type { OfficeWorker, WorkerStatus } from '../model/types';

export interface OfficeRosterPanelProps {
  /** Visible workers in the current campus view or active pod. */
  workers: readonly OfficeWorker[];
  selectedWorkerId: string | null;
  onSelectWorker: (workerId: string) => void;
  activeDeptKind?: 'all' | 'fleet_command' | 'repo_department';
  activeDeptName?: string;
}

const ROSTER_HOVER_LEAVE_DELAY_MS = 90;

const FILTER_OPTIONS: readonly { id: 'all' | WorkerStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'working', label: 'Working' },
  { id: 'collaborating', label: 'Collab' },
  { id: 'meeting', label: 'Meeting' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'idle', label: 'Idle' },
  { id: 'error', label: 'Error' },
];

function applyRosterExpandedDom(el: HTMLElement | null, expanded: boolean): void {
  if (!el) return;
  const prev = el.dataset.expanded === 'true';
  el.dataset.expanded = expanded ? 'true' : 'false';
  if (prev !== expanded) {
    markUiMotionActive(240);
  }
}

function getDeploymentModeFlags(worker: OfficeWorker) {
  const isHolo = Boolean(worker.isHoloRelay || worker.deploymentMode === 'holo_relay');
  const isField = !isHolo && worker.deploymentMode === 'field';
  return { isHolo, isField };
}

function openRepoOnboarding() {
  window.dispatchEvent(new CustomEvent('antflow:open-repo-onboarding'));
}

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
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | WorkerStatus>('all');
  const rosterRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const leaveTimerRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);
  const focusInsideRef = useRef(false);
  const pinnedOpenRef = useRef(pinnedOpen);
  const searchActiveRef = useRef(false);

  const forcedExpanded = pinnedOpen || searchFocused || search.trim().length > 0;
  const hasActiveFilter = statusFilter !== 'all' || search.trim().length > 0;

  const syncDomExpanded = () => {
    const expanded =
      pinnedOpenRef.current ||
      pointerInsideRef.current ||
      focusInsideRef.current ||
      searchActiveRef.current;
    applyRosterExpandedDom(rosterRef.current, expanded);
  };

  const clearLeaveTimer = () => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  useEffect(() => clearLeaveTimer, []);

  useEffect(() => {
    const searchActive = searchFocused || search.trim().length > 0;
    pinnedOpenRef.current = pinnedOpen;
    searchActiveRef.current = searchActive;
    const expanded =
      pinnedOpen ||
      pointerInsideRef.current ||
      focusInsideRef.current ||
      searchActive;
    applyRosterExpandedDom(rosterRef.current, expanded);
  }, [pinnedOpen, searchFocused, search]);

  const scheduleCollapse = () => {
    clearLeaveTimer();
    leaveTimerRef.current = window.setTimeout(() => {
      syncDomExpanded();
      leaveTimerRef.current = null;
    }, ROSTER_HOVER_LEAVE_DELAY_MS);
  };

  const handlePointerEnter = () => {
    pointerInsideRef.current = true;
    clearLeaveTimer();
    syncDomExpanded();
  };

  const handlePointerLeave = () => {
    pointerInsideRef.current = false;
    scheduleCollapse();
  };

  const handleFocusCapture = () => {
    focusInsideRef.current = true;
    clearLeaveTimer();
    syncDomExpanded();
  };

  const handleBlurCapture = (event: FocusEvent<HTMLElement>) => {
    const nextFocused = event.relatedTarget as Node | null;
    if (event.currentTarget.contains(nextFocused)) return;
    focusInsideRef.current = false;
    if (!pointerInsideRef.current) {
      scheduleCollapse();
    }
  };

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
          {/* Unified Header: 38px count pill anchored at x=13..51px + expandable title & pin controls */}
          <div className="flex shrink-0 items-center gap-2.5 border-b border-dashed border-[var(--border-subtle-strong)] px-[12px] py-2.5">
            <span
              title={headerTitle}
              aria-label={headerTitle}
              className="af-rail-icon-hit grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-[#2b2b34] bg-[#18181f] font-mono text-[11px] font-semibold text-zinc-100 tabular-nums"
            >
              {workers.length}
            </span>

            <div className="af-rail-reveal flex min-w-0 flex-1 items-center justify-between gap-1.5">
              <div className="min-w-0">
                <h2 className="truncate text-xs font-semibold text-zinc-100">
                  {headerTitle}
                </h2>
                <p className="truncate text-[0.6875rem] text-zinc-400">
                  Click an agent to inspect
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={!isOrgAdmin}
                  onClick={openRepoOnboarding}
                  title={onboardButtonTitle}
                  className="inline-flex h-6.5 items-center rounded-full border border-[#2b2b34] bg-[#18181f] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-[#22222b] hover:text-zinc-50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  + Add Repo
                </button>
                <button
                  type="button"
                  onClick={() => setPinnedOpen((prev) => !prev)}
                  aria-pressed={pinnedOpen}
                  title={pinnedOpen ? 'Unpin roster (auto-collapse)' : 'Pin roster open'}
                  aria-label={pinnedOpen ? 'Unpin roster' : 'Pin roster open'}
                  className={cn(
                    'grid h-6.5 w-6.5 place-items-center rounded-full border transition-colors',
                    pinnedOpen
                      ? 'border-zinc-500/70 bg-[#23232c] text-zinc-100 hover:border-zinc-400'
                      : 'border-transparent text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100',
                  )}
                >
                  {pinnedOpen ? (
                    <PinOff className="h-3.5 w-3.5" />
                  ) : (
                    <Pin className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Unified Search + Inline Status Filters (zero layout shift between collapsed & expanded) */}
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

          {/* Unified Single Scrollable 8-Chibi Roster List (identical avatar coordinates in both states) */}
          <div className="min-h-0 flex-1 space-y-1.5 overflow-x-hidden overflow-y-auto overscroll-contain px-[6px] py-2 [scrollbar-width:thin]">
            {workers.length === 0 ? (
              <div className="flex items-start gap-2.5 px-[6px] py-2">
                <span
                  title={
                    activeDeptKind === 'repo_department'
                      ? `Service Pod on standby (${activeDeptName ?? 'Pod'})`
                      : 'No response team members yet'
                  }
                  className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-dashed border-[#2c2c36] bg-[#15151b] font-mono text-[11px] text-zinc-400"
                >
                  0
                </span>
                <div className="af-rail-reveal af-subcard min-w-0 flex-1 border-dashed px-3 py-3 text-left">
                  <p className="text-xs font-medium text-zinc-200">
                    {activeDeptKind === 'repo_department'
                      ? 'Service Pod on standby'
                      : 'No response team members yet'}
                  </p>
                  <p className="mt-1 text-[0.72rem] leading-relaxed text-zinc-400">
                    {activeDeptKind === 'repo_department'
                      ? `No specialists are currently deployed to ${activeDeptName ?? 'this Service Pod'} — all 8 agents are stationed at Security HQ.`
                      : 'The response team is provisioned automatically for every organization. Reload to sync it.'}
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
              filtered.map((worker) => {
                const selected = worker.workerId === selectedWorkerId;
                const meta = OFFICE_STATUS_META[worker.status];
                const { isHolo, isField } = getDeploymentModeFlags(worker);
                const stageMeta = worker.stageRoom ? STAGE_ROOM_META[worker.stageRoom] : undefined;
                const anchorId = isField || isHolo ? worker.seatAnchorId : worker.deskAnchorId;
                const zoneId = OFFICE_ANCHORS_BY_ID.get(anchorId)?.zoneId ?? 'workstations_a';
                const locationLabel = stageMeta
                  ? stageMeta.shortLabel
                  : zoneId === 'service_pod'
                    ? anchorId
                    : `${anchorId} · ${ZONE_LABELS[zoneId].replace('Workstations ', '')}`;

                const deploymentTag = worker.assignedTargetId && worker.stageRoom !== 'lounge'
                  ? {
                      text: `→ ${worker.assignedTargetId}`,
                      className:
                        worker.status === 'waiting'
                          ? 'border-amber-400/35 bg-amber-400/10 text-amber-300'
                          : worker.status === 'error'
                            ? 'border-rose-400/35 bg-rose-400/10 text-rose-300'
                            : 'border-emerald-400/35 bg-emerald-400/10 text-emerald-300',
                      title: `Handling ${worker.assignedTargetId} in ${stageMeta?.label ?? locationLabel}`,
                    }
                  : stageMeta
                    ? {
                        text: stageMeta.shortLabel,
                        className: 'border-[#2c2c35] bg-[#18181f] text-zinc-300',
                        title: `${stageMeta.label} — ${stageMeta.subtitle}`,
                      }
                    : {
                        text: 'Lounge',
                        className: 'border-[#2c2c35] bg-[#18181f] text-zinc-400',
                        title: 'Standing by at Central Lounge',
                      };

                const deploymentBadge = isHolo
                  ? 'holo_relay'
                  : isField
                    ? 'field'
                    : null;

                return (
                  <button
                    key={worker.workerId}
                    type="button"
                    data-selected={selected}
                    onClick={() => onSelectWorker(worker.workerId)}
                    title={`${worker.displayName} · ${worker.role} (${meta.label})`}
                    aria-label={`Inspect ${worker.displayName} (${worker.role})`}
                    className="group relative flex w-full items-center gap-2.5 rounded-2xl px-[6px] py-1.5 text-left transition-transform duration-150 active:scale-[0.99]"
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'af-rail-reveal pointer-events-none absolute inset-0 rounded-2xl border transition-colors',
                        selected
                          ? 'border-zinc-500/55 bg-[#202029]'
                          : 'border-transparent bg-[#15151c]/75 group-hover:border-[#2c2c36] group-hover:bg-[#1b1b24]',
                      )}
                    />

                    <span
                      className={cn(
                        'af-rail-icon-hit relative z-10 grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full transition-transform duration-150 group-hover:scale-105',
                        selected && 'ring-2 ring-zinc-100 ring-offset-2 ring-offset-[#121217]',
                      )}
                    >
                      <Avatar
                        initials={worker.initials}
                        src={worker.avatarUrl}
                        size="sm"
                        className="h-[38px] w-[38px]"
                      />
                      <span
                        aria-hidden="true"
                        className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#121217]"
                        style={{ backgroundColor: meta.color }}
                      />
                      {deploymentBadge && (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#121217]',
                            deploymentBadge === 'holo_relay' ? 'bg-sky-400' : 'bg-emerald-400',
                          )}
                        />
                      )}
                    </span>

                    <div className="af-rail-reveal relative z-10 min-w-0 flex-1 pr-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-[0.75rem] font-semibold text-zinc-100">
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
                      <p className="truncate text-[0.6875rem] text-zinc-400">
                        {worker.role}
                      </p>
                      <div className="mt-1 flex items-center justify-between gap-1.5">
                        <span
                          title={worker.activityLabel}
                          className="inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[0.625rem] font-medium"
                          style={{
                            color: meta.color,
                            backgroundColor: meta.bg,
                            borderColor: meta.border,
                          }}
                        >
                          {meta.label}
                        </span>
                        <span className="truncate font-mono text-[0.625rem] text-zinc-400">
                          {locationLabel}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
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
