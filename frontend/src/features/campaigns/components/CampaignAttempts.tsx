import { useRef } from 'react';
import type { CandidateRecord } from '../model/campaignModels';
import type { projectCampaign } from '../model/campaignWorkspace';

type Snapshot = ReturnType<typeof projectCampaign>;

export function CandidateAttempts({ candidate, snapshot, open, onToggle }: {
  candidate: CandidateRecord;
  snapshot: Snapshot;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="campaign-attempts" aria-label="Candidate attempts">
      <button className="campaign-disclosure-button" aria-expanded={open} onClick={onToggle}>Attempts ({candidate.attemptIds.length})</button>
      {open && <div className="campaign-attempt-list">
        {candidate.attemptIds.length === 0 && <p>No attempt record in this snapshot.</p>}
        {candidate.attemptIds.map((id) => {
          const attempt = snapshot.attempts.find((item) => item.id === id && item.candidateId === candidate.id);
          if (!attempt) return <p key={id}>Attempt unavailable: {id}</p>;
          const session = snapshot.sessions.find((item) => item.id === attempt.sessionId);
          return (
            <article key={id}>
              <h4>{attempt.id} · {attempt.kind} · Demo</h4>
              <p>Session: {session?.role ?? 'Unavailable'} · Worker: {session?.owner ?? 'Unavailable'}</p>
              <p>{attempt.result ? `${attempt.result.outcome}: ${attempt.result.summary}` : 'In progress · no result recorded in this snapshot.'}</p>
              {attempt.result?.evidenceIds.map((ref) => <span key={ref} className="campaign-muted">{snapshot.evidence.find((item) => item.id === ref)?.label ?? `Evidence unavailable: ${ref}`}</span>)}
            </article>
          );
        })}
      </div>}
    </section>
  );
}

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
          <p>The disclosure changes this list only; delegation nodes and lineage remain available in the graph.</p>
          {completed.length === 0 && <p>No completed sessions in this snapshot.</p>}
          {completed.map((session) => <button key={session.id} onClick={() => onFocus(session.id)}><strong>{session.role}</strong><span>{session.task}</span></button>)}
        </div>
      )}
    </div>
  );
}
