import { InspectorCurrentActivity, InspectorRecentActivity } from './inspector/InspectorActivity';
import { UserCheck, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { OFFICE_ANCHORS_BY_ID } from '../simulation/floorPlan';
import { OFFICE_STATUS_META, STAGE_ROOM_META, ZONE_LABELS } from '../model/tokens';
import type { ConnectionState, OfficeWorker } from '../model/types';

interface OfficeInspectorPanelProps {
  worker: OfficeWorker;
  connectionState: ConnectionState;
  onClose: () => void;
  onFilterWarRoom?: (roleTitle: string) => void;
}

export function OfficeInspectorPanel({
  worker,
  connectionState,
  onClose,
  onFilterWarRoom,
}: OfficeInspectorPanelProps) {
  const statusMeta = OFFICE_STATUS_META[worker.status];
  const deskAnchor = OFFICE_ANCHORS_BY_ID.get(worker.deskAnchorId);
  const isOffline = connectionState === 'disconnected' || connectionState === 'reconnecting';
  const stageMeta = worker.stageRoom ? STAGE_ROOM_META[worker.stageRoom] : STAGE_ROOM_META.red;
  const currentLocationLabel = stageMeta.label;
  const deploymentBadge = worker.assignedTargetId
    ? {
        label: worker.assignedTargetId,
        className:
          worker.status === 'waiting'
            ? 'border-amber-400/35 bg-amber-400/12 text-amber-300'
            : worker.status === 'error'
              ? 'border-rose-400/35 bg-rose-400/12 text-rose-300'
              : 'border-emerald-400/35 bg-emerald-400/12 text-emerald-300',
      }
    : {
        label: stageMeta.shortLabel,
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
      <div className="flex items-start justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] px-4 py-3.5">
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
            <p className="truncate font-mono text-[0.6875rem] text-zinc-400">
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
            <span className="text-[0.6875rem] text-zinc-400 tabular-nums">
              Updated {formattedUpdated}
            </span>
          </div>
          {isOffline && (
            <p className="mt-1.5 text-[0.6875rem] font-medium text-amber-400">
              Stream {connectionState} — retrying automatically.
            </p>
          )}
          <div className="mt-3 space-y-2.5 border-t border-dashed border-[var(--border-subtle-strong)] pt-3 text-[0.75rem]">
            <div>
              <span className="block text-[0.6875rem] text-zinc-400">Team</span>
              <span className="font-medium text-zinc-200">
                Response Team · Security HQ
              </span>
            </div>

            <div>
              <span className="block text-[0.6875rem] text-zinc-400">Current Location</span>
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
              <p className="mt-0.5 text-[0.6875rem] text-zinc-400">
                {stageMeta.subtitle}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <div>
                <span className="block text-[0.6875rem] text-zinc-400">Home Desk</span>
                <span className="font-mono font-medium text-zinc-200">
                  {worker.deskAnchorId}
                </span>
              </div>
              <div>
                <span className="block text-[0.6875rem] text-zinc-400">Home Zone</span>
                <span className="font-medium text-zinc-200">
                  {deskAnchor ? ZONE_LABELS[deskAnchor.zoneId] : 'Workstations'}
                </span>
              </div>
            </div>
          </div>
          {worker.accountableHumanName && (
            <div className="mt-2.5 flex items-center gap-1.5 border-t border-dashed border-[var(--border-subtle-strong)] pt-2.5 text-[0.75rem] text-zinc-400">
              <UserCheck className="h-3.5 w-3.5 text-zinc-400" />
              <span>Owner: {worker.accountableHumanName}</span>
            </div>
          )}
        </div>

        <InspectorCurrentActivity worker={worker} />

        {/* Action buttons */}
        {onFilterWarRoom && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onFilterWarRoom(worker.displayName)}
            >
              Filter War Room
            </Button>
          </div>
        )}

        <InspectorRecentActivity worker={worker} />
      </div>
    </aside>
  );
}
