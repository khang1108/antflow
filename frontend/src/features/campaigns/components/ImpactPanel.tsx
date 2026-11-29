import type { EvidenceRef, ImpactAssessment } from '../model/campaignModels';
import { displayImpactValue } from '../model/campaignAssessment';

const DIMENSIONS = [
  ['breadth', 'Breadth'], ['depth', 'Depth / chaining'], ['quantification', 'Quantification'],
  ['auth', 'Authentication requirements'], ['scope', 'Measurement scope'], ['data_class', 'Data classes'], ['money', 'Monetary exposure'],
] as const;

export function ImpactPanel({ assessment, evidence, onFocusEvidence }: {
  assessment: ImpactAssessment | null;
  evidence: readonly EvidenceRef[];
  onFocusEvidence: (id: string) => void;
}) {
  const severity = assessment?.severity;
  return (
    <section className="campaign-impact-panel" aria-label="Measured impact">
      <h3>Measured impact · Demo</h3>
      <p className="campaign-muted">Recorded sample facts only. No extrapolation, aggregation or frontend severity scoring.</p>
      {!assessment && <p role="status">Impact unavailable: no authorized measurement supplied.</p>}
      <dl className="campaign-evidence-meta">
        <div><dt>Supplied severity</dt><dd>{severity?.sourceRef ? severity.label : 'Unavailable'}</dd></div>
        {severity?.sourceRef && <><div><dt>Rationale</dt><dd>{severity.rationale || 'Unavailable'}</dd></div><div><dt>Source ref</dt><dd>{severity.sourceRef}</dd></div></>}
      </dl>
      {assessment && DIMENSIONS.map(([dimension, label]) => {
        const facts = assessment.facts.filter((fact) => fact.dimension === dimension);
        return <div className="campaign-impact-dimension" key={dimension}>
          <h4>{label}</h4>
          {facts.length === 0 ? <p className="campaign-muted">Unavailable in this snapshot</p> : facts.map((fact) => <article key={fact.id}>
            <p>{fact.label}</p>
            <strong className="campaign-impact-value">{displayImpactValue(fact)}</strong>
            <dl className="campaign-evidence-meta">
              <div><dt>Unit</dt><dd>{fact.unit ?? 'Unavailable'}</dd></div>
              <div><dt>Method</dt><dd>{fact.method ?? 'Unavailable'}</dd></div>
              <div><dt>Sample size</dt><dd>{fact.sampleSize ?? 'Unknown'}</dd></div>
              <div><dt>Recorded measurement time</dt><dd>{fact.measuredAt ?? 'Unavailable'}</dd></div>
              <div><dt>Source ref</dt><dd>{fact.sourceRef && evidence.some((item) => item.id === fact.sourceRef)
                ? <button className="campaign-ref-button" onClick={() => { if (fact.sourceRef) onFocusEvidence(fact.sourceRef); }}>{fact.sourceRef}</button>
                : fact.sourceRef ? `${fact.sourceRef} · content unavailable` : 'Unavailable'}</dd></div>
              <div><dt>Conditions</dt><dd>{fact.conditions ?? 'Unavailable'}</dd></div>
            </dl>
          </article>)}
        </div>;
      })}
    </section>
  );
}
