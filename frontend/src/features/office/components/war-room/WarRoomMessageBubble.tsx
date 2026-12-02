import type { CSSProperties } from 'react';
import { CheckCheck } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import type { OfficeWorker } from '../../model/types';
import type { WarRoomMessage } from '../../state/warRoomChat';
import {
  ROLE_NAME_COLOR,
  ROLE_FALLBACK_INITIALS,
  TONE_QUOTE_ACCENT,
  formatBubbleTime,
} from './warRoomPresentation';
import { WarRoomIncidentQuote } from './WarRoomIncidentQuote';

interface WarRoomMessageBubbleProps {
  msg: WarRoomMessage;
  workerByRole: ReadonlyMap<string, OfficeWorker>;
  isFirstInRun: boolean;
  showAvatarAndTail: boolean;
  showIncidentQuote: boolean;
  staggerMs: number;
  handleToggleRole: (roleTitle: string) => void;
  onOpenIncident: (id: string) => void;
}

export function WarRoomMessageBubble({
  msg,
  workerByRole,
  isFirstInRun,
  showAvatarAndTail,
  showIncidentQuote,
  staggerMs,
  handleToggleRole,
  onOpenIncident,
}: WarRoomMessageBubbleProps) {
  const worker = workerByRole.get(msg.roleTitle);
  const nameColor = ROLE_NAME_COLOR[msg.roleTitle] ?? '#38bdf8';
  const initials =
    worker?.initials ??
    ROLE_FALLBACK_INITIALS[msg.roleTitle] ??
    msg.roleTitle.slice(0, 2).toUpperCase();
  const quoteAccent = TONE_QUOTE_ACCENT[msg.tone];

  // Asymmetric speech bubble border-radius stack
  const bubbleRadius =
    isFirstInRun && showAvatarAndTail
      ? 'rounded-[16px] rounded-bl-[4px]'
      : isFirstInRun
        ? 'rounded-[16px] rounded-bl-[5px]'
        : showAvatarAndTail
          ? 'rounded-[16px] rounded-tl-[5px] rounded-bl-[4px]'
          : 'rounded-[16px] rounded-tl-[5px] rounded-bl-[5px]';

  return (
    <div
      style={{ '--stagger-ms': `${staggerMs}ms` } as CSSProperties}
      className={cn(
        'war-room-bubble-enter flex items-end gap-2',
        isFirstInRun ? 'mt-2.5 first:mt-1' : 'mt-[3px]',
      )}
    >
      {/* Left Avatar Column (28px, anchored only on last bubble of run) */}
      <div className="w-7 shrink-0 self-end">
        {showAvatarAndTail && (
          <button
            type="button"
            onClick={() => handleToggleRole(msg.roleTitle)}
            title={`Filter by ${msg.roleTitle}`}
            className="group relative block h-7 w-7 overflow-hidden rounded-full bg-[#1c1c24] ring-1 ring-[#2c2c35] transition-transform duration-150 hover:scale-105 active:scale-95"
          >
            {worker?.avatarUrl ? (
              <img
                src={worker.avatarUrl}
                alt={msg.roleTitle}
                className="h-full w-full object-cover"
              />
            ) : (
              <span
                className="grid h-full w-full place-items-center text-[0.625rem] font-bold"
                style={{ color: nameColor }}
              >
                {initials}
              </span>
            )}
          </button>
        )}
      </div>

      {/* Obsidian Speech Bubble */}
      <div
        className={cn(
          'relative max-w-[calc(100%-2.5rem)] min-w-[9.5rem] border border-[#25252d] bg-[#16161c]/95 px-2.5 py-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.35)]',
          bubbleRadius,
        )}
      >
        {/* Subtle SVG speech tail on the final bubble of a consecutive run */}
        {showAvatarAndTail && (
          <svg
            aria-hidden="true"
            viewBox="0 0 8 11"
            className="pointer-events-none absolute -left-[6px] bottom-0 h-[11px] w-[8px] text-[#16161c]"
          >
            <path
              d="M8 0v11H0C3.2 10.2 6.2 7.2 8 0Z"
              fill="currentColor"
            />
          </svg>
        )}

        {/* Colored Sender Name (first bubble of run only) */}
        {isFirstInRun && (
          <div className="mb-0.5 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => handleToggleRole(msg.roleTitle)}
              className="truncate text-left text-[0.72rem] leading-snug font-semibold hover:underline"
              style={{ color: nameColor }}
            >
              {msg.roleTitle}
            </button>
          </div>
        )}

        {/* Reply-Style Incident Context Quote */}
        {showIncidentQuote && <WarRoomIncidentQuote
          msg={msg}
          onOpenIncident={onOpenIncident} />}

        {/* Message Copy + Inline Floated Timestamp & Checkmarks */}
        <div className="flow-root text-[0.76rem] leading-[1.42] break-words text-zinc-100">
          <span>{msg.text}</span>
          <span className="float-right mt-1 ml-2.5 inline-flex items-center gap-0.5 text-[0.625rem] leading-none text-zinc-400/90 tabular-nums select-none">
            <span>{formatBubbleTime(msg.timestamp)}</span>
            <CheckCheck
              aria-hidden="true"
              className={cn('h-3 w-3 shrink-0', quoteAccent.tick)}
            />
          </span>
        </div>
      </div>
    </div>
  );
}
