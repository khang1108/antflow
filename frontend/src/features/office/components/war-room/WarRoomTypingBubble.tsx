import { cn } from '@/shared/lib/cn';
import type { OfficeWorker } from '../../model/types';
import type { WarRoomMessage } from '../../state/warRoomChat';
import { ROLE_FALLBACK_INITIALS } from './warRoomPresentation';

interface WarRoomTypingBubbleProps {
  activeWorkingAgents: { roleTitle: string; label: string; }[];
  workerByRole: ReadonlyMap<string, OfficeWorker>;
  visibleMessages: readonly WarRoomMessage[];
}

export function WarRoomTypingBubble({
  activeWorkingAgents,
  workerByRole,
  visibleMessages,
}: WarRoomTypingBubbleProps) {
  return (
    <>
      {/* Live Typing / Analyzing Bubble when an agent is working */}
      {activeWorkingAgents.length > 0 && (
        <div
          className={cn(
            'war-room-bubble-enter flex items-end gap-2',
            visibleMessages[visibleMessages.length - 1]?.roleTitle ===
              activeWorkingAgents[0]!.roleTitle
              ? 'mt-[3px]'
              : 'mt-2.5',
          )}
        >
          <div className="w-7 shrink-0">
            {(() => {
              const lead = activeWorkingAgents[0]!;
              const w = workerByRole.get(lead.roleTitle);
              return (
                <span className="block h-7 w-7 overflow-hidden rounded-full bg-[#1c1c24] ring-1 ring-sky-400/40">
                  {w?.avatarUrl ? (
                    <img
                      src={w.avatarUrl}
                      alt={lead.roleTitle}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="grid h-full w-full place-items-center text-[0.6rem] font-bold text-sky-300">
                      {ROLE_FALLBACK_INITIALS[lead.roleTitle] ?? 'AI'}
                    </span>
                  )}
                </span>
              );
            })()}
          </div>
          <div className="inline-flex items-center gap-2 rounded-[16px] rounded-bl-[4px] border border-[#25252d] bg-[#16161c]/95 px-3 py-2 text-[0.6875rem] text-zinc-300">
            <span className="max-w-[13rem] truncate text-zinc-400">
              {activeWorkingAgents[0]!.roleTitle}
            </span>
            <span className="inline-flex items-center gap-1" aria-label="Agent working">
              <span
                className="war-room-typing-dot h-1.5 w-1.5 rounded-full bg-sky-400"
                style={{ animationDelay: '0ms' }}
              />
              <span
                className="war-room-typing-dot h-1.5 w-1.5 rounded-full bg-sky-400"
                style={{ animationDelay: '160ms' }}
              />
              <span
                className="war-room-typing-dot h-1.5 w-1.5 rounded-full bg-sky-400"
                style={{ animationDelay: '320ms' }}
              />
            </span>
          </div>
        </div>
      )}
    </>
  );
}
