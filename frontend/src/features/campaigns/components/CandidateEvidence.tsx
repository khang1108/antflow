import { Button } from '@/shared/ui/Button';
import { confirmationDisplayIssue } from '../model/campaignVerification';
import { ArbiterEvidenceInspector } from './ArbiterEvidenceInspector';
import { CandidateAttempts } from './CampaignAttempts';
import type { CampaignGroup, CampaignRecord, projectCampaign } from '../model/campaignWorkspace';

export function CandidateEvidence({ snapshot, selectedId, onSelect, tier, expandedGroups, onToggleGroup, relatedCandidateIds, onFocusEvidence }: {
  snapshot: ReturnType<typeof projectCampaign>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  tier: CampaignRecord['tier'];
  expandedGroups: readonly CampaignGroup[];
  onToggleGroup: (id: CampaignGroup) => void;
  relatedCandidateIds: readonly string[];
  onFocusEvidence: (id: string) => void;
}) {
  const selected = snapshot.candidates.find((candidate) => candidate.id === selectedId);
  const verifier = selected
    ? snapshot.verifiers.filter((run) => run.candidateId === selected.id).at(-1)
    : undefined;
  const issue = verifier ? confirmationDisplayIssue(verifier, tier) : 'Independent confirmation unavailable.';
  return (
    <section className="campaign-candidate-evidence campaign-bento-card">
      <div className="campaign-section-subhead">
        <h3>Candidate evidence</h3>
        <span className="campaign-muted">Only Arbiter confirms findings</span>
      </div>
      <div className="campaign-candidate-list" aria-label="Candidate selection">
        {snapshot.candidates.map((candidate) => {
          const incomplete = candidate.updates.at(-1)?.state === 'confirmed' && !snapshot.confirmedCandidates.some((item) => item.id === candidate.id);
          const stateText = incomplete
            ? 'record incomplete · unverified'
            : candidate.updates.at(-1)?.state ?? 'State unavailable';
          const tone = incomplete ? 'amber' : stateText === 'confirmed' ? 'emerald' : 'zinc';
          return (
            <button key={candidate.id} data-related={relatedCandidateIds.includes(candidate.id)} aria-pressed={selectedId === candidate.id} onClick={() => onSelect(candidate.id)}>
              <strong>{candidate.title}</strong>
              <span className="campaign-status-chip" data-tone={tone}>{stateText}</span>
            </button>
          );
        })}
      </div>
      {selectedId && !selected ? (
        <p className="campaign-quiet-note" role="status">Selected candidate unavailable in this snapshot. No other candidate was selected automatically.</p>
      ) : selected ? (
        <section aria-label="Selected candidate evidence">
          <h3>{selected.title}</h3>
          <p>{selected.vulnerabilityClass} · {selected.playbookIds.join(', ') || 'Playbook unavailable'}</p>
          <p className="campaign-quiet-note">{verifier?.verdict && (verifier.verdict.outcome !== 'confirmed' || !issue)
            ? `Recorded Arbiter: ${verifier.verdict.outcome}. ${verifier.verdict.reason}`
            : `Unverified: ${issue ?? 'Awaiting recorded Arbiter verdict.'}`}</p>
          <p>{selected.updates.at(-1)?.summary ?? 'No candidate status recorded.'}</p>
          <Button size="xs" variant="ghost" onClick={() => onSelect(null)}>Clear candidate focus</Button>
          <CandidateAttempts candidate={selected} snapshot={snapshot} open={expandedGroups.includes(`attempts:${selected.id}`)} onToggle={() => onToggleGroup(`attempts:${selected.id}`)} />
          <ArbiterEvidenceInspector runs={snapshot.verifiers.filter((run) => run.candidateId === selected.id)} snapshot={snapshot} tier={tier} onFocusEvidence={onFocusEvidence} />
        </section>
      ) : <p className="campaign-quiet-note">{snapshot.candidates.length ? 'Select a candidate to inspect its evidence.' : 'No candidate in this snapshot.'}</p>}
      {verifier?.oracle?.hash && (
        <div className="campaign-evidence-meta campaign-meta-strip">
          <div><dt>Oracle hash</dt><dd>{verifier.oracle.hash}</dd></div>
        </div>
      )}
    </section>
  );
}
