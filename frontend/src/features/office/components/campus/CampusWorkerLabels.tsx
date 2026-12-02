import type { RefObject } from 'react';
import { cn } from '@/shared/lib/cn';
import { OFFICE_STATUS_META } from '../../model/tokens';
import type { CampusViewport3DProps } from './types';
import { isRedTeam } from './presentation';

interface CampusWorkerLabelsProps extends Pick<CampusViewport3DProps, 'stagePlan' | 'selectedWorkerId' | 'hoveredWorkerId' | 'onSelectWorker' | 'onHoverWorker'> {
  labelNodesRef: RefObject<Map<string, HTMLButtonElement>>;
  hoveredIdRef: RefObject<string | null>;
  focusWorkerById: (id: string) => boolean;
}

export function CampusWorkerLabels({
  stagePlan,
  selectedWorkerId,
  hoveredWorkerId,
  onSelectWorker,
  onHoverWorker,
  labelNodesRef,
  hoveredIdRef,
  focusWorkerById,
}: CampusWorkerLabelsProps) {
  return (
    <>
      {stagePlan.workers.map((worker) => {
        const meta = OFFICE_STATUS_META[worker.status];
        const isSelected = worker.workerId === selectedWorkerId;
        const isHovered = worker.workerId === hoveredWorkerId;
        const showTargetTag = Boolean(worker.assignedTargetId);

        return (
          <button
            key={worker.workerId}
            type="button"
            ref={(el) => {
              if (el) {
                if (!el.dataset.projectedReady) {
                  el.dataset.projectedReady = '1';
                  el.style.display = 'none';
                }
                labelNodesRef.current.set(worker.workerId, el);
              } else {
                labelNodesRef.current.delete(worker.workerId);
              }
            }}
            onPointerEnter={() => onHoverWorker(worker.workerId)}
            onPointerLeave={() => {
              if (hoveredIdRef.current === worker.workerId) {
                onHoverWorker(null);
              }
            }}
            onClick={() => {
              onSelectWorker(worker.workerId);
              focusWorkerById(worker.workerId);
            }}
            style={{ left: 0, top: 0 }}
            className={cn(
              'pointer-events-auto absolute items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold shadow-md transition-shadow select-none',
              isRedTeam(worker.role)
                ? isSelected
                  ? 'z-10 border-[#fb7185] bg-[#291319] text-[#f4f4f5] ring-2 ring-[#fb7185]/35'
                  : isHovered
                    ? 'z-10 border-[#fb7185]/80 bg-[#1f1216] text-[#f4f4f5] shadow-lg'
                    : 'border-[#fb7185]/45 bg-[#111115]/92 text-[#f4f4f5]'
                : isSelected
                  ? 'z-10 border-[#f4f4f5] bg-[#f4f4f5] text-[#09090b] ring-2 ring-[#f4f4f5]/25'
                  : isHovered
                    ? 'z-10 border-[#a1a1aa] bg-[#1c1c24] text-[#f4f4f5] shadow-lg'
                    : 'border-[#27272e] bg-[#111115]/92 text-[#f4f4f5]',
            )}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full border border-[#09090b]/70"
              style={{
                backgroundColor:
                  worker.status === 'error'
                    ? '#fb7185'
                    : worker.status === 'waiting'
                      ? '#fbbf24'
                      : worker.status === 'completed' || worker.status === 'working'
                        ? meta.color
                        : worker.status === 'collaborating'
                          ? '#38bdf8'
                          : worker.status === 'meeting'
                            ? '#e4e4e7'
                            : '#a1a1aa',
              }}
            />
            <span className="max-w-[96px] truncate">{worker.displayName}</span>
            {showTargetTag && (
              <span
                className={cn(
                  'max-w-[74px] truncate rounded-full px-1 py-[1px] font-mono text-[11px] font-semibold',
                  isSelected && !isRedTeam(worker.role)
                    ? 'bg-[var(--bg-canvas)]/15 text-[#09090b]'
                    : 'bg-emerald-400/15 text-emerald-300',
                )}
              >
                {worker.assignedTargetId}
              </span>
            )}
          </button>
        );
      })}
    </>
  );
}
