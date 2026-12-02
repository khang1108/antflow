import type { RefObject } from 'react';
import { ArrowDown } from 'lucide-react';
import type { OfficeWorker } from '../../model/types';
import type { groupWarRoomMessages, WarRoomMessage } from '../../state/warRoomChat';
import { WarRoomMessageBubble } from './WarRoomMessageBubble';
import { WarRoomTypingBubble } from './WarRoomTypingBubble';

interface WarRoomMessageStreamProps {
  scrollRef: RefObject<HTMLDivElement | null>;
  handleScroll: () => void;
  sections: ReturnType<typeof groupWarRoomMessages>;
  searchQuery: string;
  roleFilter: string | null;
  incidentFilter: string;
  activeWorkingAgents: { roleTitle: string; label: string; }[];
  workerByRole: ReadonlyMap<string, OfficeWorker>;
  handleToggleRole: (roleTitle: string) => void;
  onOpenIncident: (id: string) => void;
  visibleMessages: readonly WarRoomMessage[];
  atBottom: boolean;
  scrollToBottom: (behavior?: ScrollBehavior) => void;
  unreadCount: number;
}

export function WarRoomMessageStream({
  scrollRef,
  handleScroll,
  sections,
  searchQuery,
  roleFilter,
  incidentFilter,
  activeWorkingAgents,
  workerByRole,
  handleToggleRole,
  onOpenIncident,
  visibleMessages,
  atBottom,
  scrollToBottom,
  unreadCount,
}: WarRoomMessageStreamProps) {
  let runningAnimIdx = 0;
  return (
    <div className="war-room-chat-wallpaper relative min-h-0 flex-1">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-2.5 pt-2.5 pb-3"
      >
        {sections.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center px-4 text-center">
            <span className="rounded-full border border-[var(--border-subtle-strong)] bg-[#16161c]/95 px-3 py-1 text-[0.72rem] font-medium text-zinc-300 shadow-sm">
              No messages yet
            </span>
            <p className="mt-2 max-w-[16rem] text-[0.6875rem] leading-relaxed text-zinc-400">
              {searchQuery || roleFilter || incidentFilter !== 'all'
                ? 'No War Room events match the current filter.'
                : 'Live agent handoffs, exploit checks, and judge verdicts stream here automatically.'}
            </p>
          </div>
        ) : (
          sections.map((section, sectionIdx) => (
            <div key={section.dayKey} className="mb-2">
              {/* Inline Date Pill */}
              <div className="my-2 flex justify-center">
                <span className="rounded-full border border-[var(--border-subtle-strong)] bg-[#16161c]/95 px-2.5 py-0.5 text-[0.65rem] font-medium text-zinc-300 shadow-sm">
                  {section.dayLabel}
                </span>
              </div>

              {section.items.map((item, itemIdx) => {
                const { message: msg, isFirstInRun, isLastInRun, showIncidentQuote } = item;
                const isVeryLastMessage =
                  sectionIdx === sections.length - 1 &&
                  itemIdx === section.items.length - 1;
                const typingFollowsSameSender =
                  isVeryLastMessage &&
                  activeWorkingAgents.length > 0 &&
                  activeWorkingAgents[0]?.roleTitle === msg.roleTitle;
                const showAvatarAndTail = isLastInRun && !typingFollowsSameSender;
                const staggerMs = Math.min(runningAnimIdx * 22, 132);
                runningAnimIdx += 1;
                return (
                  <WarRoomMessageBubble
                    key={msg.id}
                    msg={msg}
                    workerByRole={workerByRole}
                    isFirstInRun={isFirstInRun}
                    showAvatarAndTail={showAvatarAndTail}
                    showIncidentQuote={showIncidentQuote}
                    staggerMs={staggerMs}
                    handleToggleRole={handleToggleRole}
                    onOpenIncident={onOpenIncident}
                  />
                );
              })}
            </div>
          ))
        )}

        <WarRoomTypingBubble
          activeWorkingAgents={activeWorkingAgents}
          workerByRole={workerByRole}
          visibleMessages={visibleMessages}
        />
      </div>

      {/* Floating Jump-to-Latest Button */}
      <button
        type="button"
        data-visible={!atBottom}
        aria-label="Scroll to latest messages"
        onClick={() => scrollToBottom('smooth')}
        className="war-room-fab absolute right-3 bottom-3 z-20 grid h-8 w-8 place-items-center rounded-full border border-[#2e2e38] bg-[#18181f]/95 text-zinc-200 shadow-lg backdrop-blur hover:border-zinc-500 hover:bg-[#22222b] active:scale-95"
      >
        <ArrowDown className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-2 -right-1 rounded-full bg-sky-400 px-1.5 py-px font-mono text-[0.6rem] font-bold text-zinc-950 tabular-nums">
            {unreadCount}
          </span>
        )}
      </button>
    </div>
  );
}
