import type { CampaignFocusKind, deriveCampaignFocus } from '../model/campaignFocus';
import type { projectCampaign } from '../model/campaignWorkspace';

export function CampaignFocusContext({ focus, snapshot, onFocus }: {
  focus: ReturnType<typeof deriveCampaignFocus>;
  snapshot: ReturnType<typeof projectCampaign>;
  onFocus: (kind: CampaignFocusKind, id: string) => void;
}) {
  if (!focus) return null;
  const links: { kind: CampaignFocusKind; id: string; label: string }[] = [
    ...focus.sessionIds.map((id) => ({ kind: 'session' as const, id, label: snapshot.sessions.find((item) => item.id === id)?.role ?? `Session unavailable: ${id}` })),
    ...focus.taskIds.map((id) => ({ kind: 'task' as const, id, label: snapshot.tasks.find((item) => item.id === id)?.purpose ?? `Task unavailable: ${id}` })),
    ...focus.candidateIds.map((id) => ({ kind: 'candidate' as const, id, label: snapshot.candidates.find((item) => item.id === id)?.title ?? `Candidate unavailable: ${id}` })),
    ...focus.observationIds.map((id) => ({ kind: 'observation' as const, id, label: snapshot.observations.find((item) => item.id === id)?.id ?? `Observation unavailable: ${id}` })),
    ...focus.evidenceIds.map((id) => ({ kind: 'evidence' as const, id, label: snapshot.evidence.find((item) => item.id === id)?.label ?? `Evidence unavailable: ${id}` })),
  ];
  const selectedEvidence = focus.kind === 'evidence' ? snapshot.evidence.find((item) => item.id === focus.id) : undefined;
  return (
    <div className="campaign-focus-note campaign-focus-context" aria-label="Investigation focus">
      <div className="campaign-focus-header">
        <span className="campaign-chip-kind">{focus.kind}</span>
        <strong>{focus.label}</strong>
      </div>
      {!focus.available ? <p role="status">No fallback or cross-campaign lookup was performed.</p> : <>
        {selectedEvidence && <p>{selectedEvidence.summary ?? 'Authorized evidence summary unavailable.'}</p>}
        <div className="campaign-focus-relations" aria-label="Related investigation records">
          {links.filter((link) => link.kind !== focus.kind || link.id !== focus.id).map((link) => (
            <button key={`${link.kind}:${link.id}`} onClick={() => onFocus(link.kind, link.id)} aria-label={`Focus ${link.kind}: ${link.label}`}>
              <span className="campaign-chip-kind">{link.kind}</span>
              <span>{link.label}</span>
            </button>
          ))}
        </div>
      </>}
    </div>
  );
}
