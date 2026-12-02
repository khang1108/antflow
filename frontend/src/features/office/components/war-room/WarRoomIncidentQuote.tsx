import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { WarRoomMessage } from '../../state/warRoomChat';
import { shortIncidentRef, TONE_QUOTE_ACCENT } from './warRoomPresentation';

export function WarRoomIncidentQuote({ msg, onOpenIncident }: { msg: WarRoomMessage; onOpenIncident: (id: string) => void; }) {
  const quoteAccent = TONE_QUOTE_ACCENT[msg.tone];
  return (
    <button
      type="button"
      onClick={() => onOpenIncident(msg.incidentId)}
      className="war-room-quote-btn relative mb-1 flex w-full items-center justify-between gap-2 overflow-hidden rounded-[10px] border border-[#24242c] bg-[#1c1c23]/90 py-1 pr-2 pl-3 text-left transition-colors hover:border-[#32323d] hover:bg-[#22222b] active:scale-[0.99]"
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute inset-y-1 left-0 w-[2.5px] rounded-full',
          quoteAccent.bar,
        )}
      />
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            'block truncate text-[0.65rem] leading-tight font-semibold',
            quoteAccent.title,
          )}
        >
          {msg.incidentTitle || shortIncidentRef(msg.incidentId)}
        </span>
        <span className="block truncate font-mono text-[0.6rem] leading-tight text-zinc-400">
          {shortIncidentRef(msg.incidentId)}
          {msg.modelId ? ` · ${msg.modelId}` : ''}
          {msg.tokens ? ` · ${msg.tokens.toLocaleString()} tok` : ''}
        </span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-0.5 text-[0.625rem] font-medium text-zinc-300">
        Inspect
        <ArrowUpRight className="war-room-quote-arrow h-3 w-3 transition-transform duration-150" />
      </span>
    </button>
  );
}
