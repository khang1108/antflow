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
      <h3>Measured impact</h3>
      {!assessment ? (
        <p role="status" className="campaign-muted">Impact unavailable: no measurement supplied.</p>
      ) : (
        <>
          {severity?.sourceRef && (
            <dl className="campaign-evidence-meta">
              <div><dt>Severity</dt><dd>{severity.label}</dd></div>
              {severity.rationale && <div><dt>Rationale</dt><dd>{severity.rationale}</dd></div>}
            </dl>
          )}
          {(() => {
            const populated = DIMENSIONS.filter(([dimension]) => assessment.facts.some((fact) => fact.dimension === dimension));
            const empty = DIMENSIONS.filter(([dimension]) => !assessment.facts.some((fact) => fact.dimension === dimension));
            return (
              <>
                {populated.map(([dimension, label]) => {
                  const facts = assessment.facts.filter((fact) => fact.dimension === dimension);
                  return (
                    <div className="campaign-impact-dimension" key={dimension}>
                      <h4>{label}</h4>
                      {facts.map((fact) => (
                        <article key={fact.id}>
                          <p>{fact.label}</p>
                          <strong className="campaign-impact-value">{displayImpactValue(fact)}</strong>
                          <dl className="campaign-evidence-meta">
                            {fact.unit && <div><dt>Unit</dt><dd>{fact.unit}</dd></div>}
                            {fact.method && <div><dt>Method</dt><dd>{fact.method}</dd></div>}
                            {fact.sampleSize !== undefined && <div><dt>Sample size</dt><dd>{fact.sampleSize}</dd></div>}
                            {fact.sourceRef && (
                              <div>
                                <dt>Source</dt>
                                <dd>
                                  {evidence.some((item) => item.id === fact.sourceRef) ? (
                                    <button className="campaign-ref-button" onClick={() => { if (fact.sourceRef) onFocusEvidence(fact.sourceRef); }}>
                                      {fact.sourceRef}
                                    </button>
                                  ) : (
                                    fact.sourceRef
                                  )}
                                </dd>
                              </div>
                            )}
                          </dl>
                        </article>
                      ))}
                    </div>
                  );
                })}
                {empty.length > 0 && (
                  <p className="campaign-muted campaign-impact-empty">
                    Unmeasured: {empty.map(([, label]) => label).join(' · ')}
                  </p>
                )}
              </>
            );
          })()}
        </>
      )}
    </section>
  );
}
