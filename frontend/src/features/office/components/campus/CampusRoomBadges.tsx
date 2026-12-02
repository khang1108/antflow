import type { RefObject } from 'react';
import { cn } from '@/shared/lib/cn';
import { STAGE_ROOM_META } from '../../model/tokens';
import { CAMPUS_ROOMS } from '../../simulation/campusLayout';
import type { StageRoomId } from '../../model/types';
import type { CampusViewport3DProps } from './types';
import { getToneDotClass } from './presentation';

interface CampusRoomBadgesProps extends Pick<CampusViewport3DProps, 'stagePlan' | 'activeRoomId' | 'onSelectRoom'> {
  roomBadgeNodesRef: RefObject<Map<StageRoomId, HTMLButtonElement>>;
}

export function CampusRoomBadges({
  stagePlan,
  activeRoomId,
  onSelectRoom,
  roomBadgeNodesRef,
}: CampusRoomBadgesProps) {
  return (
    <>
      {CAMPUS_ROOMS.map((room) => {
        const meta = STAGE_ROOM_META[room.id];
        const summary = stagePlan.summaryByRoomId.get(room.id);
        const count = summary?.workerCount ?? 0;
        const active = summary?.active ?? false;
        const isSelected = activeRoomId === room.id;
        const dotClass = getToneDotClass(
          summary?.tone ?? 'idle',
          active,
          false,
        );

        return (
          <button
            key={room.id}
            type="button"
            title={`${meta.label} — ${meta.subtitle}`}
            ref={(el) => {
              if (el) {
                if (!el.dataset.projectedReady) {
                  el.dataset.projectedReady = '1';
                  el.style.display = 'none';
                }
                roomBadgeNodesRef.current.set(room.id, el);
              } else {
                roomBadgeNodesRef.current.delete(room.id);
              }
            }}
            onClick={() => onSelectRoom(room.id)}
            style={{ left: 0, top: 0 }}
            className={cn(
              'pointer-events-auto absolute z-10 max-w-[220px] items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold shadow-lg backdrop-blur transition-colors select-none',
              isSelected
                ? 'border-[#f4f4f5] bg-[#181820]/95 text-[#f4f4f5] ring-2 ring-[#f4f4f5]/25'
                : active
                  ? 'border-[var(--border-strong)] bg-[#111115]/94 text-[#f4f4f5] hover:border-[#34d399]'
                  : 'border-[#27272e] bg-[#111115]/88 text-zinc-300 hover:border-[var(--border-strong)] hover:text-[#f4f4f5]',
            )}
          >
            <span className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)} />
            <span className="truncate">{meta.shortLabel}</span>
            {count > 0 && (
              <span className="rounded-full bg-[#22222b] px-1.5 py-px text-[11px] font-semibold text-zinc-200 tabular-nums">
                {count}
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}
