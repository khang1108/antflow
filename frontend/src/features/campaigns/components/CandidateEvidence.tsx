import { Button } from '@/shared/ui/Button';
import { confirmationDisplayIssue } from '../model/campaignVerification';
import { ArbiterEvidenceInspector } from './ArbiterEvidenceInspector';
import { CandidateAttempts } from './CampaignAttempts';
import { FindingFeedback } from './FindingFeedback';
import type { CampaignCommandPort, CampaignCommandScope } from '../model/campaignCommands';
import type { DemoCampaignCommandPort } from '../data/demoCampaignCommands';
import type { CampaignGroup, CampaignRecord, projectCampaign } from '../model/campaignWorkspace';

export function CandidateEvidence({ snapshot, selectedId, onSelect, tier, expandedGroups, onToggleGroup, relatedCandidateIds, onFocusEvidence, feedback }: {
  snapshot: ReturnType<typeof projectCampaign>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  tier: CampaignRecord['tier'];
  expandedGroups: readonly CampaignGroup[];
  onToggleGroup: (id: CampaignGroup) => void;
  relatedCandidateIds: readonly string[];
  onFocusEvidence: (id: string) => void;
  feedback?: { scope: CampaignCommandScope | null; replay: boolean; port?: CampaignCommandPort; demoControls?: DemoCampaignCommandPort };
}) {
  const selected = snapshot.candidates.find((candidate) => candidate.id === selectedId);
  const verifier = selected
    ? snapshot.verifiers.filter((run) => run.candidateId === selected.id).at(-1)
    : undefined;
  const issue = verifier ? confirmationDisplayIssue(verifier, tier) : 'Independent confirmation unavailable.';
  const findingId = verifier?.verdict?.outcome === 'confirmed' && !issue ? verifier.verdict.findingId : undefined;
  return (
    <section className="campaign-candidate-evidence">
      <h3>Candidate evidence · Demo</h3>
      <p>Candidates and attempts are discovery records, not Incidents. Only a recorded independent Arbiter verdict can confirm a finding.</p>
      <div className="campaign-candidate-list" aria-label="Candidate selection">
        {snapshot.candidates.map((candidate) => (
          <button key={candidate.id} data-related={relatedCandidateIds.includes(candidate.id)} aria-pressed={selectedId === candidate.id} onClick={() => onSelect(candidate.id)}>
            <strong>{candidate.title}</strong>
            <span>{candidate.updates.at(-1)?.state === 'confirmed' && !snapshot.confirmedCandidates.some((item) => item.id === candidate.id)
              ? 'record incomplete · unverified'
              : candidate.updates.at(-1)?.state ?? 'State unavailable'} · Demo</span>
          </button>
        ))}
      </div>
      {selectedId && !selected ? (
        <p className="campaign-quiet-note" role="status">Selected candidate unavailable in this snapshot. No other candidate was selected automatically.</p>
      ) : selected ? (
        <section aria-label="Selected candidate evidence">
          <h3>{selected.title}</h3>
          <p>{selected.vulnerabilityClass} · {selected.playbookIds.join(', ') || 'Playbook unavailable'}</p>
          <p className="campaign-quiet-note">{verifier?.verdict && (verifier.verdict.outcome !== 'confirmed' || !issue)
            ? `Recorded Arbiter: ${verifier.verdict.outcome} · Demo. ${verifier.verdict.reason}`
            : `Unverified: ${issue ?? 'Awaiting recorded Arbiter verdict.'}`}</p>
          <p>{selected.updates.at(-1)?.summary ?? 'No candidate status recorded.'}</p>
          <Button size="xs" variant="ghost" onClick={() => onSelect(null)}>Clear candidate focus</Button>
          <CandidateAttempts candidate={selected} snapshot={snapshot} open={expandedGroups.includes(`attempts:${selected.id}`)} onToggle={() => onToggleGroup(`attempts:${selected.id}`)} />
          <ArbiterEvidenceInspector runs={snapshot.verifiers.filter((run) => run.candidateId === selected.id)} snapshot={snapshot} tier={tier} onFocusEvidence={onFocusEvidence} />
          {findingId && <FindingFeedback key={`${feedback?.scope?.campaignId}:${findingId}`} incomingScope={feedback?.scope ?? null} findings={[{ id: findingId, label: `${selected.title} · ${findingId}` }]} initialFindingId={findingId} replay={feedback?.replay ?? false} port={feedback?.port} demoControls={feedback?.demoControls} />}
        </section>
      ) : <p className="campaign-quiet-note">{snapshot.candidates.length ? 'Select a candidate to inspect its own evidence.' : 'No candidate in this snapshot. Unverified; missing evidence is not a safe verdict.'}</p>}
      <dl className="campaign-evidence-meta">
        <div><dt>Oracle hash / artifacts</dt><dd>{verifier?.oracle?.hash ?? 'Unavailable'}</dd></div>
        <div><dt>Real Incident / Draft PR</dt><dd>Not created</dd></div>
        <div><dt>Held-out payload</dt><dd>Not exposed</dd></div>
      </dl>
    </section>
  );
}
