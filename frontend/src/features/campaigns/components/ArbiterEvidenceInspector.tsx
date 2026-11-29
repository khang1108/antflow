import type { VerifierRecord } from '../model/campaignModels';
import { confirmationDisplayIssue } from '../model/campaignVerification';
import type { CampaignRecord, projectCampaign } from '../model/campaignWorkspace';

export function ArbiterEvidenceInspector({ runs, snapshot, tier, onFocusEvidence }: {
  runs: readonly VerifierRecord[];
  snapshot: ReturnType<typeof projectCampaign>;
  tier: CampaignRecord['tier'];
  onFocusEvidence?: (id: string) => void;
}) {
  return (
    <section className="campaign-arbiter" aria-label="Independent Arbiter evidence">
      <h3>Deterministic Arbiter · Demo</h3>
      <p>The Arbiter is not another LLM. These are recorded sample outcomes, not frontend confirmations or real security findings.</p>
      <p className="campaign-muted">Oracle preference: reviewed/frozen invariant → playbook → Red-authored with independent controls and lower confidence.</p>
      {runs.length === 0 && <p className="campaign-quiet-note">No verifier run in this snapshot. Exploration alone is unverified.</p>}
      {runs.map((run, index) => {
        const issue = confirmationDisplayIssue(run, tier);
        const displayableFinding = run.verdict?.outcome === 'confirmed' && !issue;
        return (
          <details key={run.id} open={index === runs.length - 1}>
            <summary>{run.id} · {run.verdict?.outcome ?? 'pending'} · Demo</summary>
            <dl className="campaign-evidence-meta">
              <div><dt>Instance</dt><dd>{run.instance} · {tier ?? 'Tier unavailable'}</dd></div>
              <div><dt>Clean reset ref</dt><dd>{run.reset?.ref ?? 'Unavailable'}</dd></div>
              <div><dt>Oracle source / ref</dt><dd>{run.oracle ? `${run.oracle.source} / ${run.oracle.ref}` : 'Unavailable'}</dd></div>
              <div><dt>Oracle hash</dt><dd>{run.oracle?.hash ?? 'Unavailable'}</dd></div>
              <div><dt>Confidence</dt><dd>{run.oracle?.confidence ?? 'Unavailable'}</dd></div>
              {run.oracle?.source === 'reviewed_invariant' && <div><dt>Invariant review</dt><dd>{run.oracle.invariantReview ?? 'Unavailable'}</dd></div>}
            </dl>
            <table className="campaign-verifier-table">
              <caption>Recorded clean / exploit / independent controls</caption>
              <thead><tr><th>Check</th><th>Outcome</th><th>Provenance</th></tr></thead>
              <tbody>
                {(['clean', 'exploit', 'control'] as const).map((kind) => {
                  const checks = run.checks.filter((check) => check.kind === kind);
                  return checks.length === 0
                    ? <tr key={kind}><th>{kind}</th><td>Unavailable / not recorded</td><td>Unknown</td></tr>
                    : checks.map((check) => (
                      <tr key={check.id}>
                        <th>{check.label}<span className="campaign-muted">{kind}</span></th>
                        <td>{check.outcome}</td>
                        <td>{check.independent ? 'Independent' : 'Not independent'}
                          {check.evidenceIds.length === 0 && <span className="campaign-muted">Evidence ref unavailable</span>}
                          {check.evidenceIds.map((id) => {
                            const label = snapshot.evidence.find((evidence) => evidence.id === id)?.label ?? `Evidence unavailable: ${id}`;
                            return onFocusEvidence ? <button className="campaign-ref-button" key={id} aria-label={`Inspect evidence: ${label}`} onClick={() => onFocusEvidence(id)}>{label}</button> : <span className="campaign-muted" key={id}>{label}</span>;
                          })}
                        </td>
                      </tr>
                    ));
                })}
              </tbody>
            </table>
            <p className="campaign-quiet-note" role="status">{run.verdict?.outcome === 'confirmed' && issue
              ? `Unverified recorded claim: ${issue}`
              : run.verdict ? `Arbiter result: ${run.verdict.outcome} · Demo. ${run.verdict.reason}`
                : `Unverified: ${issue ?? 'Awaiting recorded Arbiter verdict.'}`}</p>
            {displayableFinding && <p>Recorded sample finding ref: {run.verdict?.findingId ?? 'Unavailable'}. No real Incident has been created.</p>}
          </details>
        );
      })}
    </section>
  );
}
