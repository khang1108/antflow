import { UserCheck, X } from 'lucide-react';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { OFFICE_ANCHORS_BY_ID } from '../simulation/floorPlan';
import { OFFICE_STATUS_META, ZONE_LABELS } from '../model/tokens';
import type { ConnectionState, OfficeWorker } from '../model/types';

interface OfficeInspectorPanelProps {
  worker: OfficeWorker;
  connectionState: ConnectionState;
  onClose: () => void;
  onOpenWorkerProfile: (workerId: string) => void;
  onFilterWarRoom?: (roleTitle: string) => void;
}

export function OfficeInspectorPanel({
  worker,
  connectionState,
  onClose,
  onOpenWorkerProfile,
  onFilterWarRoom,
}: OfficeInspectorPanelProps) {
  const statusMeta = OFFICE_STATUS_META[worker.status];
  const deskAnchor = OFFICE_ANCHORS_BY_ID.get(worker.deskAnchorId);
  const isOffline = connectionState === 'disconnected' || connectionState === 'reconnecting';

  const formattedUpdated = (() => {
    const dt = new Date(worker.lastUpdatedAt);
    return Number.isNaN(dt.getTime())
      ? worker.lastUpdatedAt
      : dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  })();

  return (
    <aside
      aria-label="Agent inspector"
      className="pointer-events-auto absolute top-14 right-3 bottom-16 z-10 flex w-80 flex-col overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]/95 text-zinc-100 shadow-2xl backdrop-blur sm:w-96"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar
            initials={worker.initials}
            src={worker.avatarUrl}
            color="blue"
            size="md"
          />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-zinc-100">
              {worker.displayName}
            </h2>
            <p className="truncate text-[0.75rem] text-zinc-400">
              {worker.role} · {worker.department}
            </p>
            <p className="truncate font-mono text-[0.6875rem] text-zinc-500">
              {worker.modelLabel}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
        {/* Status + location */}
        <div className="rounded-md border border-zinc-800 bg-[#09090b] p-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center rounded border px-2 py-0.5 text-[0.75rem] font-medium"
              style={{
                color: statusMeta.color,
                backgroundColor: statusMeta.bg,
                borderColor: statusMeta.border,
              }}
            >
              {statusMeta.label}
            </span>
            <span className="text-[0.6875rem] text-zinc-500 tabular-nums">
              Updated {formattedUpdated}
            </span>
          </div>
          {isOffline && (
            <p className="mt-1.5 text-[0.6875rem] font-medium text-amber-400">
              Stream {connectionState} — retrying automatically.
            </p>
          )}
          <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-zinc-800/80 pt-2.5 text-[0.75rem]">
            <div>
              <span className="block text-[0.6875rem] text-zinc-500">Home Desk</span>
              <span className="font-mono font-medium text-zinc-200">
                {worker.deskAnchorId}
              </span>
            </div>
            <div>
              <span className="block text-[0.6875rem] text-zinc-500">Home Zone</span>
              <span className="font-medium text-zinc-200">
                {deskAnchor ? ZONE_LABELS[deskAnchor.zoneId] : 'Workstations'}
              </span>
            </div>
          </div>
          {worker.accountableHumanName && (
            <div className="mt-2 flex items-center gap-1.5 text-[0.75rem] text-zinc-400">
              <UserCheck className="h-3.5 w-3.5 text-zinc-500" />
              <span>Owner: {worker.accountableHumanName}</span>
            </div>
          )}
        </div>

        {/* Active Task card */}
        <div className="rounded-md border border-zinc-800 bg-[#09090b] p-3">
          <span className="text-[0.6875rem] font-medium tracking-wide text-zinc-500 uppercase">
            Current Activity
          </span>
          {worker.activeTaskTitle ? (
            <div className="mt-1.5">
              <p className="text-xs font-medium text-zinc-100">
                {worker.activeTaskTitle}
              </p>
              {worker.activeTaskId && (
                <p className="mt-0.5 font-mono text-[0.6875rem] text-zinc-500">
                  {worker.activeTaskId}
                </p>
              )}
              {worker.activityLabel && (
                <p className="mt-1 text-[0.75rem] text-zinc-300">{worker.activityLabel}</p>
              )}
            </div>
          ) : (
            <p
              className={`mt-1.5 text-[0.75rem] ${
                worker.status !== 'idle' && worker.activityLabel
                  ? 'font-medium text-zinc-200'
                  : 'text-zinc-400'
              }`}
            >
              {worker.activityLabel || 'Ready at workstation.'}
            </p>
          )}
          {worker.errorMessage && (
            <p className="mt-2 rounded border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[0.75rem] text-rose-300">
              {worker.errorMessage}
            </p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenWorkerProfile(worker.workerId)}
          >
            Open Worker Profile
          </Button>
          {onFilterWarRoom && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onFilterWarRoom(worker.role)}
            >
              Filter War Room
            </Button>
          )}
        </div>

        {/* Recent worker timeline */}
        <div className="rounded-md border border-zinc-800 bg-[#09090b] p-3">
          <h3 className="text-[0.6875rem] font-medium tracking-wide text-zinc-500 uppercase">
            Recent Activity ({worker.recentEvents.length})
          </h3>
          {worker.recentEvents.length === 0 ? (
            <p className="mt-2 text-[0.75rem] text-zinc-500">
              {worker.status !== 'idle' && worker.activityLabel
                ? `${worker.activityLabel}. Per-agent stream events appear here as turns run.`
                : 'No runtime events recorded yet. Status changes appear here when delivered.'}
            </p>
          ) : (
            <ul className="mt-2.5 space-y-2">
              {worker.recentEvents.slice(0, 8).map((ev) => (
                <li
                  key={ev.id}
                  className="border-l-2 border-zinc-700 pl-2.5 text-[0.75rem]"
                >
                  <div className="flex items-center justify-between gap-1 text-[0.6875rem] text-zinc-500">
                    <span className="font-medium text-zinc-200">
                      {OFFICE_STATUS_META[ev.status].label}
                    </span>
                    <span className="tabular-nums">
                      {new Date(ev.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-zinc-400">{ev.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
