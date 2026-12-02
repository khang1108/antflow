import { Layers } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import type { projectCampaign } from '../model/campaignWorkspace';
import type { CampaignFocusKind } from '../model/campaignFocus';

type Snapshot = ReturnType<typeof projectCampaign>;

export function CampaignBlackboard({ snapshot, selectedId, onInspect, relatedIds = [] }: {
  snapshot: Snapshot;
  selectedId: string | null;
  onInspect: (id: string) => void;
  relatedIds?: readonly string[];
}) {
  return (
    <div className="campaign-blackboard">
      <div className="campaign-blackboard-head">
        <Layers size={14} />
        <strong>Blackboard</strong>
        <span>{snapshot.observations.length} published</span>
      </div>
      {snapshot.observations.length === 0 ? <p className="campaign-muted">No observation in this snapshot.</p> : (
        <div className="campaign-observation-list">
          {snapshot.observations.map((observation) => (
            <button key={observation.id} data-related={relatedIds.includes(observation.id)} aria-pressed={selectedId === observation.id} onClick={() => onInspect(observation.id)}>
              <strong>{observation.summary}</strong>
              <span>{observation.consumers.length} recorded consumers →</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ObservationInspector({ snapshot, selectedId, onClose, onFocus }: {
  snapshot: Snapshot;
  selectedId: string;
  onClose: () => void;
  onFocus?: (kind: CampaignFocusKind, id: string) => void;
}) {
  const observation = snapshot.observations.find((item) => item.id === selectedId);
  const publisher = snapshot.sessions.find((session) => session.id === observation?.publisherSessionId);
  return (
    <>
      <div className="campaign-panel-heading"><h2>Observation provenance</h2></div>
      <div className="campaign-feed">
        {!observation ? <p role="status">Selected observation unavailable in this snapshot. No fallback was selected.</p> : (
          <>
            <p>{observation.summary}</p>
            <dl className="campaign-evidence-meta">
              <div><dt>Observation ID</dt><dd>{observation.id}</dd></div>
              <div><dt>Published by</dt><dd>{onFocus ? <button className="campaign-ref-button" onClick={() => onFocus('session', observation.publisherSessionId)}>{publisher?.role ?? 'Session unavailable'}</button> : publisher?.role ?? 'Session unavailable'}</dd></div>
              <div><dt>Publication record</dt><dd>{observation.publishedAt + 1}</dd></div>
            </dl>
            <h3>Recorded consumers</h3>
            {observation.consumers.length === 0 ? <p>No recorded consumers. Reading or publication does not imply consumption.</p> : observation.consumers.map((consumer) => (
              <article key={`${consumer.sessionId}:${consumer.taskId}:${consumer.recordedAt}`}>
                <strong>{snapshot.sessions.find((session) => session.id === consumer.sessionId)?.role ?? 'Consumer session unavailable'}</strong>
                {onFocus ? <button className="campaign-ref-button" onClick={() => onFocus('task', consumer.taskId)}>Focus task: {snapshot.tasks.find((task) => task.id === consumer.taskId)?.purpose ?? 'Task unavailable'}</button> : <p>{snapshot.tasks.find((task) => task.id === consumer.taskId)?.purpose ?? 'Task unavailable'}</p>}
                <span className="campaign-muted">Recorded consumption · event {consumer.recordedAt + 1}</span>
              </article>
            ))}
            <h3>Evidence references</h3>
            {observation.evidenceIds.length === 0 && <p>Evidence unavailable in this snapshot.</p>}
            {observation.evidenceIds.map((id) => {
              const evidence = snapshot.evidence.find((item) => item.id === id);
              return <article key={id}>{onFocus ? <button className="campaign-ref-button" onClick={() => onFocus('evidence', id)}>Inspect evidence: {evidence?.label ?? `Evidence unavailable: ${id}`}</button> : <strong>{evidence?.label ?? `Evidence unavailable: ${id}`}</strong>}<p>{evidence?.summary ?? 'No authorized evidence content supplied.'}</p></article>;
            })}
          </>
        )}
      </div>
      <div className="campaign-communication-footer"><Button size="xs" variant="secondary" onClick={onClose}>Back to Communication</Button></div>
    </>
  );
}
