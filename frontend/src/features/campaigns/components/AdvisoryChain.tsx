import type { AdvisoryAssessment, AdvisoryStageId, EvidenceRef } from '../model/campaignModels';

const STAGES: readonly { id: AdvisoryStageId; label: string }[] = [
  { id: 'installed', label: 'Installed' },
  { id: 'reachable', label: 'Reachable' },
  { id: 'triggerable', label: 'Triggerable' },
  { id: 'independently_exploitable', label: 'Independently exploitable' },
];

export function AdvisoryChain({ assessment, evidence, onFocusEvidence }: {
  assessment: AdvisoryAssessment | null;
  evidence: readonly EvidenceRef[];
  onFocusEvidence: (id: string) => void;
}) {
  return (
    <section className="campaign-advisory-chain" aria-label="Advisory evidence chain">
      <h3>Advisory evidence chain · Demo</h3>
      {!assessment ? <p role="status">Advisory assessment unavailable in this snapshot. No negative conclusion is inferred.</p> : <>
        <p>{assessment.advisoryRef} · target ref {assessment.targetRef}</p>
        <p className="campaign-muted">Recorded stages are not frontend verdicts. Missing evidence, HTTP 200 or unrun checks never imply independent exploitation.</p>
        <ol>
          {STAGES.map(({ id, label }) => {
            const stage = assessment.stages.find((item) => item.id === id);
            return (
              <li key={id} data-stage={id} data-state={stage?.state ?? 'unavailable'}>
                <div><strong>{label}</strong><span>{stage ? `${stage.state} · recorded` : 'Unavailable · not recorded'}</span></div>
                <p>{stage?.reason ?? 'No stage record at the selected cursor.'}</p>
                {!stage?.evidenceIds.length && <p className="campaign-muted">Evidence unavailable; no supported reference supplied.</p>}
                {stage?.evidenceIds.map((ref) => <button className="campaign-ref-button" key={ref} onClick={() => onFocusEvidence(ref)}>Inspect evidence: {evidence.find((item) => item.id === ref)?.label ?? `Evidence unavailable: ${ref}`}</button>)}
              </li>
            );
          })}
        </ol>
      </>}
    </section>
  );
}
