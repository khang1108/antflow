import { cn } from '@/shared/lib/cn';
import { Avatar } from '@/shared/ui/Avatar';
import { OFFICE_ANCHORS_BY_ID } from '../../simulation/floorPlan';
import { OFFICE_STATUS_META, STAGE_ROOM_META, ZONE_LABELS } from '../../model/tokens';
import type { OfficeWorker } from '../../model/types';

function getDeploymentModeFlags(worker: OfficeWorker) {
  const isHolo = Boolean(worker.isHoloRelay || worker.deploymentMode === 'holo_relay');
  const isField = !isHolo && worker.deploymentMode === 'field';
  return { isHolo, isField };
}

interface RosterWorkerRowProps {
  worker: OfficeWorker;
  selectedWorkerId: string | null;
  onSelectWorker: (workerId: string) => void;
}

export function RosterWorkerRow({
  worker,
  selectedWorkerId,
  onSelectWorker,
}: RosterWorkerRowProps) {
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

  const deploymentTag = worker.assignedTargetId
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
        text: 'Standby',
        className: 'border-[#2c2c35] bg-[#18181f] text-zinc-400',
        title: 'Agent run standby',
      };

  const deploymentBadge = isHolo
    ? 'holo_relay'
    : isField
      ? 'field'
      : null;

  return (
    <button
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
}
