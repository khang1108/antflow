import { Pause, Play } from 'lucide-react';
import type { ReplayEvent } from '../../model/campaignRecordedEvents';

/**
 * Replay over the campaign's recorded events. It only moves a cursor over records already loaded;
 * it never calls the backend.
 */
export function TraceReplay({
  events,
  cursor,
  playing,
  onSeek,
  onTogglePlay,
  onLive,
  live,
}: {
  events: readonly ReplayEvent[];
  /** Null = the latest state. */
  cursor: number | null;
  playing: boolean;
  onSeek: (cursor: number) => void;
  onTogglePlay: () => void;
  onLive: () => void;
  live: boolean;
}) {
  if (events.length < 2) return null;
  const position = cursor ?? events.length - 1;
  const current = events[position];
  return (
    <div className="flex h-10 items-center gap-3 border-t border-[#202028] px-3 text-[0.6875rem] text-zinc-500">
      <button
        type="button"
        aria-label={playing ? 'Pause replay' : 'Replay campaign'}
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100"
        onClick={onTogglePlay}
      >
        {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
      </button>
      <label htmlFor="trace-replay" className="sr-only">
        Replay position
      </label>
      <input
        id="trace-replay"
        type="range"
        min={0}
        max={events.length - 1}
        value={position}
        onChange={(event) => onSeek(Number(event.target.value))}
        className="h-1 w-40 shrink-0 cursor-pointer accent-zinc-400 xl:w-56"
      />
      <span className="min-w-0 truncate">
        <span className="tabular-nums">{current?.time}</span>
        <span className="text-zinc-400"> · {current?.title}</span>
      </span>
      {cursor !== null && (
        <button type="button" className="ml-auto shrink-0 text-zinc-400 hover:text-zinc-100" onClick={onLive}>
          {live ? 'Back to live' : 'Back to latest'}
        </button>
      )}
    </div>
  );
}
