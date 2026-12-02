import { useRef } from 'react';
import type { projectCampaign } from '../model/campaignWorkspace';

type Snapshot = ReturnType<typeof projectCampaign>;

export function CompletedAgents({ snapshot, open, onToggle, onFocus }: {
  snapshot: Snapshot;
  open: boolean;
  onToggle: () => void;
  onFocus: (id: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const completed = snapshot.sessions.filter((session) => session.finishedAt !== undefined);
  return (
    <div className="campaign-completed-agents">
      <button ref={trigger} className="campaign-disclosure-button" aria-expanded={open} onClick={onToggle}>Completed Agents ({completed.length})</button>
      {open && (
        <div className="campaign-completed-list" aria-label="Completed agent sessions" onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onToggle(); trigger.current?.focus(); } }}>
          {completed.length === 0 && <p>No completed sessions in this snapshot.</p>}
          {completed.map((session) => <button key={session.id} onClick={() => onFocus(session.id)}><strong>{session.role}</strong><span>{session.task}</span></button>)}
        </div>
      )}
    </div>
  );
}
