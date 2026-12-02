import { cn } from '@/shared/lib/cn';
import { STAGE_ROOM_META, STAGE_ROOM_ORDER } from '../model/tokens';
import type { StageRoomId } from '../model/types';
import type { WorkflowStagePlan } from '../state/departmentRoster';

interface OfficeCameraSwitcherProps {
  activeRoomId: 'all' | StageRoomId;
  stagePlan: WorkflowStagePlan;
  setActiveRoomId: (roomId: 'all' | StageRoomId) => void;
}

export function OfficeCameraSwitcher({
  activeRoomId,
  stagePlan,
  setActiveRoomId,
}: OfficeCameraSwitcherProps) {
  return (
    <div className="af-island pointer-events-auto absolute top-3 right-3 z-20 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-1 rounded-full border border-[rgba(63,63,70,0.55)] bg-[rgba(17,17,21,0.92)] p-1.5 md:max-w-[calc(100%-324px)]">
      <button
        type="button"
        onClick={() => setActiveRoomId('all')}
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] transition-colors',
          activeRoomId === 'all'
            ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
            : 'font-medium text-zinc-400 hover:bg-[#1c1c24] hover:text-zinc-100',
        )}
      >
        <span>Campus</span>
      </button>

      {STAGE_ROOM_ORDER.map((roomId) => {
        const meta = STAGE_ROOM_META[roomId];
        const summary = stagePlan.summaryByRoomId.get(roomId);
        const isActive = summary?.active ?? false;
        const isSelected = activeRoomId === roomId;
        const dotClass =
          summary?.tone === 'rose'
            ? 'bg-rose-400'
            : summary?.tone === 'amber'
              ? 'bg-amber-400 animate-pulse'
              : summary?.tone === 'sky'
                ? 'bg-sky-400'
                : isActive
                  ? 'bg-emerald-400'
                  : 'bg-zinc-600';

        return (
          <button
            key={roomId}
            type="button"
            title={`${meta.label} — ${meta.subtitle}`}
            onClick={() => setActiveRoomId(roomId)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors',
              isSelected
                ? 'border-emerald-400/45 bg-emerald-400/12 font-semibold text-zinc-50'
                : 'border-transparent font-medium text-zinc-300 hover:border-[#2c2c35] hover:bg-[#1c1c24] hover:text-zinc-100',
            )}
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', dotClass)} />
            <span>{meta.shortLabel}</span>
          </button>
        );
      })}
    </div>
  );
}
