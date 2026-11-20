import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import type { DigitalWorker, WorkSession } from '@domain/index';
import { Avatar } from '@/shared/ui/Avatar';
import { StatusPill } from '@/shared/ui/StatusPill';
import { cn } from '@/shared/lib/cn';

interface SessionChatProps {
  session: WorkSession;
  worker?: DigitalWorker;
  onSendMessage: (sessionId: string, body: string) => void;
}

export function SessionChat({
  session,
  worker,
  onSendMessage,
}: SessionChatProps) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [session.id, session.messages.length]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(session.id, trimmed);
    setDraft('');
  };

  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-[13px] border border-[#26344c] bg-[#0e1729]">
      <div className="flex items-center justify-between border-b border-[#1c2a42] px-4 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-[#edf3ff]">{session.title}</h2>
          <span className="mt-1 block text-[11px] text-[#8898b3]">
            {worker?.name ?? 'Unknown worker'} · {worker?.role ?? 'Digital Worker'} ·{' '}
            {session.project}
          </span>
        </div>
        <StatusPill status={session.status} />
      </div>

      <div
        ref={listRef}
        className="flex min-h-[380px] max-h-[520px] flex-1 flex-col gap-4 overflow-y-auto px-5 py-5"
      >
        {session.messages.map((msg) => {
          const isHuman = msg.sender === 'human';
          return (
            <div
              key={msg.id}
              className={cn(
                'flex max-w-[92%] gap-2.5',
                isHuman && 'flex-row-reverse self-end',
              )}
            >
              <Avatar
                initials={
                  isHuman ? 'YOU' : msg.sender === 'system' ? 'CP' : (worker?.initials ?? 'DW')
                }
                color={isHuman ? 'blue' : (worker?.accentColor ?? 'purple')}
                size="sm"
              />
              <div className="max-w-[640px]">
                <div
                  className={cn(
                    'mb-1.5 text-[10px] text-[#9aabc4]',
                    isHuman && 'text-right',
                  )}
                >
                  {msg.authorName}
                </div>
                <div
                  className={cn(
                    'rounded-[11px] border px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap',
                    isHuman
                      ? 'border-[#4d4378] bg-[#2e2851] text-[#eeeaff]'
                      : 'border-[#20334d] bg-[#152339] text-[#cfdaea]',
                  )}
                >
                  {msg.body}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <form onSubmit={handleSubmit} className="border-t border-[#1c2a42] p-3.5">
        <div className="flex gap-2.5">
          <textarea
            required
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Send a task or instruction to this worker..."
            className="min-h-[44px] max-h-[140px] flex-1 resize-y rounded-lg border border-[#26344c] bg-[#142138] px-3 py-2.5 text-xs text-[#e5ecf9] placeholder:text-[#72849f]"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 self-end rounded-lg border border-[#a28cff] bg-[#a28cff] px-3.5 py-2.5 text-xs font-semibold text-[#141329] hover:bg-[#b4a4ff]"
          >
            Send
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="mt-2 text-[10px] text-[#71839e]">
          Demo sends messages to local session history. No AI runtime is connected.
        </div>
      </form>
    </div>
  );
}
