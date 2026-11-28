import { UserCheck, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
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
  const isHolo = Boolean(worker.isHoloRelay || worker.deploymentMode === 'holo_relay');
  const isField = !isHolo && worker.deploymentMode === 'field';
  const podTarget = worker.assignedTargetId ?? worker.department;
  const currentLocationLabel = isHolo || isField ? `Service Pod · ${podTarget}` : 'Security HQ';
  const deploymentBadge = isHolo
    ? {
        label: 'Holo-Relay',
        className: 'border-sky-400/35 bg-sky-400/12 text-sky-300',
      }
    : isField
      ? {
          label: 'Physical Field',
          className: 'border-emerald-400/35 bg-emerald-400/12 text-emerald-300',
        }
      : {
          label: 'HQ',
          className: 'border-[#2c2c35] bg-[#1d1d25] text-zinc-300',
        };

  const formattedUpdated = (() => {
    const dt = new Date(worker.lastUpdatedAt);
    return Number.isNaN(dt.getTime())
      ? worker.lastUpdatedAt
      : dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  })();

  return (
    <aside
      aria-label="Agent inspector"
      className="af-island pointer-events-auto absolute top-14 right-3 bottom-16 z-10 flex w-80 flex-col overflow-hidden text-zinc-100 sm:w-96"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-dashed border-[#26262f] px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar
            initials={worker.initials}
            src={worker.avatarUrl}
            size="md"
          />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-zinc-100">
              {worker.displayName}
            </h2>
            <p className="truncate text-[0.75rem] text-zinc-400">
              {worker.role}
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
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-[#1e1e26] hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
        {/* Status + location */}
        <div className="af-subcard p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.72rem] font-medium"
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
          <div className="mt-3 space-y-2.5 border-t border-dashed border-[#26262f] pt-3 text-[0.75rem]">
            <div>
              <span className="block text-[0.6875rem] text-zinc-500">Team</span>
              <span className="font-medium text-zinc-200">
                Response Team · Security HQ
              </span>
            </div>

            <div>
              <span className="block text-[0.6875rem] text-zinc-500">Current Location</span>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-zinc-100">{currentLocationLabel}</span>
                <span
                  className={cn(
                    'inline-flex items-center rounded-full border px-2 py-px text-[0.65rem] font-medium',
                    deploymentBadge.className,
                  )}
                >
                  {deploymentBadge.label}
                </span>
              </div>
              {!isField && !isHolo && worker.assignedTargetId && (
                <p className="mt-0.5 font-mono text-[0.6875rem] text-zinc-400">
                  Coordinating target {worker.assignedTargetId}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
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
          </div>
          {worker.accountableHumanName && (
            <div className="mt-2.5 flex items-center gap-1.5 border-t border-dashed border-[#26262f] pt-2.5 text-[0.75rem] text-zinc-400">
              <UserCheck className="h-3.5 w-3.5 text-zinc-500" />
              <span>Owner: {worker.accountableHumanName}</span>
            </div>
          )}
        </div>

        {/* Active Task card */}
        <div className="af-subcard p-3.5">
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
            <p className="mt-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[0.75rem] text-rose-300">
              {worker.errorMessage}
            </p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => onOpenWorkerProfile(worker.baseWorkerId ?? worker.workerId)}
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
        <div className="af-subcard p-3.5">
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
                  className="border-l-2 border-[#2b2b34] pl-2.5 text-[0.75rem]"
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
