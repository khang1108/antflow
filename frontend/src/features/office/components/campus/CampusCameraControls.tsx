import type { Dispatch, SetStateAction } from 'react';
import { Minus, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { CampusViewport3DProps } from './types';

interface CampusCameraControlsProps extends Pick<CampusViewport3DProps, 'activeRoomId' | 'onSelectRoom'> {
  handleZoomBy: (factor: number) => void;
  resetCameraToOverview: (instant?: boolean) => void;
  setBloomEnabled: Dispatch<SetStateAction<boolean>>;
  bloomEnabled: boolean;
}

export function CampusCameraControls({
  activeRoomId,
  onSelectRoom,
  handleZoomBy,
  resetCameraToOverview,
  setBloomEnabled,
  bloomEnabled,
}: CampusCameraControlsProps) {
  return (
    <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex items-center gap-1 rounded-full border border-[#27272e] bg-[#111115]/92 p-1 text-[#f4f4f5] shadow-xl backdrop-blur">
      <button
        type="button"
        onClick={() => handleZoomBy(1.18)}
        title="Zoom in"
        aria-label="Zoom in"
        className="grid h-7 w-7 place-items-center rounded-full text-[#f4f4f5] transition-colors hover:bg-[#1c1c24]"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={() => handleZoomBy(0.85)}
        title="Zoom out"
        aria-label="Zoom out"
        className="grid h-7 w-7 place-items-center rounded-full text-[#f4f4f5] transition-colors hover:bg-[#1c1c24]"
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="h-4 w-px bg-[#27272e]" />
      <button
        type="button"
        onClick={() => {
          if (activeRoomId !== 'all') {
            onSelectRoom('all');
          }
          resetCameraToOverview(false);
        }}
        title="Reset campus overview (R)"
        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition-colors hover:bg-[#1c1c24] hover:text-[#f4f4f5]"
      >
        <RotateCcw className="h-3 w-3" />
        <span className="hidden sm:inline">Overview</span>
      </button>
      <span className="h-4 w-px bg-[#27272e]" />
      <button
        type="button"
        onClick={() => setBloomEnabled((prev) => !prev)}
        aria-pressed={bloomEnabled}
        title={bloomEnabled ? 'Disable Bloom FX' : 'Enable Bloom FX'}
        className={cn(
          'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors',
          bloomEnabled
            ? 'bg-[#f4f4f5] text-[#09090b]'
            : 'text-zinc-300 hover:bg-[#1c1c24] hover:text-[#f4f4f5]',
        )}
      >
        <Sparkles className="h-3 w-3" />
        <span>FX</span>
      </button>
    </div>
  );
}
