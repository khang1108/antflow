import { MessageSquare, Plus } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { SessionChat } from './SessionChat';
import { SessionInspector } from './SessionInspector';
import { SessionList } from './SessionList';

interface SessionsPageProps {
  onOpenNewSession: () => void;
}

export function SessionsPage({ onOpenNewSession }: SessionsPageProps) {
  const sessions = useWorkforceStore((s) => s.sessions);
  const workers = useWorkforceStore((s) => s.workers);
  const selectedSessionId = useWorkforceStore((s) => s.selectedSessionId);
  const selectSession = useWorkforceStore((s) => s.selectSession);
  const sendSessionMessage = useWorkforceStore((s) => s.sendSessionMessage);

  const selected = sessions.find((s) => s.id === selectedSessionId) ?? sessions[0];
  const selectedWorker = selected
    ? workers.find((w) => w.id === selected.workerId)
    : undefined;

  return (
    <div>
      <PageHeader
        title="Sessions"
        subtitle="Chat with workers, monitor execution and inspect outputs."
        actions={
          <button
            type="button"
            onClick={onOpenNewSession}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3.5 py-2 text-xs font-semibold text-[#0a1020] hover:bg-[#fb923c]"
          >
            <Plus className="h-4 w-4" />
            New session
          </button>
        }
      />

      {selected ? (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[270px_minmax(0,1fr)_260px]">
          <SessionList
            sessions={sessions}
            workers={workers}
            selectedSessionId={selected.id}
            onSelectSession={selectSession}
          />
          <SessionChat
            session={selected}
            worker={selectedWorker}
            onSendMessage={sendSessionMessage}
          />
          <div>
            <SessionInspector session={selected} worker={selectedWorker} />
          </div>
        </div>
      ) : (
        <EmptyState
          icon={<MessageSquare className="h-8 w-8" />}
          title="No sessions yet"
          description="Start a session from a digital worker profile."
        />
      )}
    </div>
  );
}
