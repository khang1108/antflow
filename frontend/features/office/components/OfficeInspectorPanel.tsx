import { UserCheck, UserMinus, X } from 'lucide-react';
import { Avatar } from '@/shared/ui/Avatar';
import { OFFICE_ANCHORS_BY_ID } from '../simulation/floorPlan';
import { OFFICE_STATUS_META, ZONE_LABELS } from '../model/tokens';
import type { ConnectionState, OfficeWorker } from '../model/types';

interface OfficeInspectorPanelProps {
  worker: OfficeWorker;
  connectionState: ConnectionState;
  onClose: () => void;
  onRemoveFromOffice: (workerId: string) => void;
  onOpenWorkerProfile: (workerId: string) => void;
}

export function OfficeInspectorPanel({
  worker,
  connectionState,
  onClose,
  onRemoveFromOffice,
  onOpenWorkerProfile,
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
      aria-label="Worker inspector"
      className="pointer-events-auto absolute bottom-16 right-3 top-14 z-10 flex w-80 flex-col overflow-hidden rounded-xl border border-[#26344c] bg-[#0e1729]/95 text-[#edf3ff] shadow-2xl backdrop-blur sm:w-96"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-[#1c2a42] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar
            initials={worker.initials}
            src={worker.avatarUrl}
            color="blue"
            size="md"
            className="border border-[#2b3f61]"
          />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-[#edf3ff]">
              {worker.displayName}
            </h2>
            <p className="truncate text-[11px] font-medium text-[#8898b3]">
              {worker.role} · {worker.department}
            </p>
            <p className="truncate font-mono text-[10px] text-[#8898b3]">
              id: {worker.workerId}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#8898b3] hover:bg-[#17243a] hover:text-[#edf3ff]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
        {/* Status + location */}
        <div className="rounded-lg border border-[#1e2e49] bg-[#121e34]/85 p-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold"
              style={{
                color: statusMeta.color,
                backgroundColor: statusMeta.bg,
                borderColor: statusMeta.border,
              }}
            >
              {statusMeta.label}
            </span>
            <span className="text-[10px] font-medium text-[#8898b3]">
              Updated {formattedUpdated}
            </span>
          </div>
          {isOffline && (
            <p className="mt-1.5 text-[10px] font-semibold text-[#f87171]">
              Connection offline — status shown above may be stale.
            </p>
          )}
          <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#1e2e49] pt-2 text-[11px]">
            <div>
              <span className="block text-[10px] text-[#8898b3]">Home Desk</span>
              <span className="font-mono font-semibold text-[#edf3ff]">
                {worker.deskAnchorId}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-[#8898b3]">Home Zone</span>
              <span className="font-semibold text-[#edf3ff]">
                {deskAnchor ? ZONE_LABELS[deskAnchor.zoneId] : 'Workstations'}
              </span>
            </div>
          </div>
          {worker.accountableHumanName && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#8898b3]">
              <UserCheck className="h-3.5 w-3.5 text-[#60a5fa]" />
              <span>Owner: {worker.accountableHumanName}</span>
            </div>
          )}
        </div>

        {/* Active Task card */}
        <div className="rounded-lg border border-[#1e2e49] bg-[#121e34]/85 p-3">
          <span className="text-[10px] font-bold tracking-wide text-[#8898b3] uppercase">
            Current Activity
          </span>
          {worker.activeTaskTitle ? (
            <div className="mt-1.5">
              <p className="text-xs font-semibold text-[#edf3ff]">
                {worker.activeTaskTitle}
              </p>
              {worker.activeTaskId && (
                <p className="mt-0.5 font-mono text-[10px] text-[#8898b3]">
                  {worker.activeTaskId}
                </p>
              )}
              {worker.activityLabel && (
                <p className="mt-1 text-[11px] text-[#8898b3]">{worker.activityLabel}</p>
              )}
            </div>
          ) : (
            <p className="mt-1.5 text-[11px] text-[#8898b3]">
              {worker.activityLabel || 'No recent activity.'}
            </p>
          )}
          {worker.errorMessage && (
            <p className="mt-2 rounded border border-[#f87171]/40 bg-[#2c141b] px-2 py-1 text-[11px] font-medium text-[#fecaca]">
              {worker.errorMessage}
            </p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onOpenWorkerProfile(worker.workerId)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#2b3e5e] bg-[#121e34] px-2.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#1a2b48]"
          >
            Profile
          </button>

          <button
            type="button"
            onClick={() => onRemoveFromOffice(worker.workerId)}
            title="Remove worker from 3D office (keeps worker in Studio)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#f87171]/40 bg-[#2c141b]/85 px-2.5 py-2 text-xs font-semibold text-[#fecaca] transition-colors hover:border-[#f87171] hover:bg-[#3f1c26]"
          >
            <UserMinus className="h-3.5 w-3.5" />
            <span>Remove from Office</span>
          </button>
        </div>

        {/* Recent worker timeline */}
        <div className="rounded-lg border border-[#1e2e49] bg-[#121e34]/85 p-3">
          <h3 className="text-[10px] font-bold tracking-wide text-[#8898b3] uppercase">
            Recent Activity ({worker.recentEvents.length})
          </h3>
          {worker.recentEvents.length === 0 ? (
            <p className="mt-2 text-[11px] text-[#8898b3]">
              No runtime events recorded yet. Status changes appear here when delivered.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {worker.recentEvents.slice(0, 8).map((ev) => (
                <li
                  key={ev.id}
                  className="border-l-2 border-[#60a5fa] pl-2 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1 text-[10px] text-[#8898b3]">
                    <span className="font-semibold text-[#edf3ff]">
                      {OFFICE_STATUS_META[ev.status].label}
                    </span>
                    <span>
                      {new Date(ev.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-[#c7d3e4]">{ev.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
