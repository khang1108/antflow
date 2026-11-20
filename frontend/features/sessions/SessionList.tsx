import type { DigitalWorker, WorkSession } from '@domain/index';
import { Avatar } from '@/shared/ui/Avatar';
import { cn } from '@/shared/lib/cn';
import { formatElapsed } from '@/shared/lib/format';

interface SessionListProps {
  sessions: WorkSession[];
  workers: DigitalWorker[];
  selectedSessionId: string;
  onSelectSession: (sessionId: string) => void;
}

export function SessionList({
  sessions,
  workers,
  selectedSessionId,
  onSelectSession,
}: SessionListProps) {
  return (
    <div className="overflow-hidden rounded-[13px] border border-[#26344c] bg-[#0e1729]">
      <div className="border-b border-[#1c2a42] px-4 py-3.5">
        <h3 className="text-xs font-semibold text-[#edf3ff]">
          All sessions <span className="text-[#8898b3]">({sessions.length})</span>
        </h3>
      </div>

      <div className="max-h-[580px] overflow-y-auto">
        {sessions.map((session) => {
          const worker = workers.find((w) => w.id === session.workerId);
          const isSelected = session.id === selectedSessionId;
          return (
            <button
              key={session.id}
              type="button"
              onClick={() => onSelectSession(session.id)}
              className={cn(
                'flex w-full items-start gap-2.5 border-b border-[#1a2941] px-3.5 py-3 text-left transition-colors hover:bg-[#16243a]',
                isSelected && 'border-l-[3px] border-l-[#a28cff] bg-[#252445] pl-[11px]',
              )}
            >
              <Avatar
                initials={worker?.initials ?? 'DW'}
                color={worker?.accentColor ?? 'purple'}
                size="sm"
              />
              <span className="min-w-0 flex-1">
                <strong className="block truncate text-xs font-semibold text-[#edf3ff]">
                  {session.title}
                </strong>
                <span className="mt-1 block text-[10px] text-[#8898b3]">
                  {worker?.name ?? 'Worker'} · {session.project}
                </span>
                <span className="mt-0.5 block text-[10px] text-[#72849f]">
                  {formatElapsed(session.updatedAt)}
                </span>
              </span>
              <span
                className={cn(
                  'mt-1.5 h-2 w-2 flex-none rounded-full',
                  session.status === 'awaiting_approval'
                    ? 'bg-[#f4be69]'
                    : session.status === 'running'
                      ? 'bg-[#4bd4ac]'
                      : 'bg-[#647794]',
                )}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}
