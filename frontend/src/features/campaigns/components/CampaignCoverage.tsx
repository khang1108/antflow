import { Button } from '@/shared/ui/Button';
import type { projectCampaign } from '../model/campaignWorkspace';

type Snapshot = ReturnType<typeof projectCampaign>;

export function CoverageSummary({ snapshot, onInspect }: { snapshot: Snapshot; onInspect: () => void }) {
  const summary = snapshot.coverageSummary;
  const label = !summary.inventoryKnown
    ? 'Inventory unavailable'
    : snapshot.coverage.length === 0
      ? 'No coverage records'
      : summary.applicable === 0
        ? `0 applicable · ${summary.unknown} unknown`
        : `${summary.completed}/${summary.applicable} complete · ${summary.unknown} unknown`;
  return (
    <button className="campaign-coverage-button" aria-label="Inspect coverage" onClick={onInspect}>
      <strong>Coverage</strong>
      <span>{label}</span>
    </button>
  );
}

export function CoverageInspector({ snapshot, onClose }: { snapshot: Snapshot; onClose: () => void }) {
  const summary = snapshot.coverageSummary;
  return (
    <>
      <div className="campaign-feed campaign-coverage-detail">
        <div className="campaign-coverage-banner">
          <strong>{summary.inventoryKnown
            ? `${summary.completed} of ${summary.applicable} applicable playbooks completed; ${summary.unknown} applicability unknown.`
            : 'Coverage inventory unavailable in this snapshot. No complete-coverage claim can be made.'}</strong>
          <p className="campaign-muted">No finding does not mean all playbooks ran.</p>
        </div>
        {snapshot.coverage.length === 0 && <p className="campaign-muted">No playbook coverage records supplied.</p>}
        <div className="campaign-coverage-cards">
          {snapshot.coverage.map((row) => {
            const result = row.results.at(-1);
            const runOutcome = result?.result ?? 'not_run';
            return (
              <article className="campaign-coverage-card" key={row.id}>
                <div className="campaign-coverage-card-top">
                  <strong>{row.id}</strong>
                  <span className="campaign-mono-tag">{row.version || 'Version unavailable'}</span>
                </div>
                <div className="campaign-coverage-pills">
                  <span className="campaign-status-chip" data-tone={row.applicability === 'applicable' ? 'sky' : row.applicability === 'unknown' ? 'amber' : 'zinc'}>
                    {row.applicability}
                  </span>
                  <span className="campaign-status-chip" data-tone={runOutcome === 'passed' ? 'emerald' : runOutcome === 'incomplete' ? 'amber' : 'zinc'}>
                    {runOutcome}
                  </span>
                </div>
                <p>{row.reason || 'Applicability reason unavailable.'}</p>
                {result?.reason && <p className="campaign-muted">{result.reason}</p>}
                {result?.evidenceIds.map((id) => {
                  const evidence = snapshot.evidence.find((item) => item.id === id);
                  return <span className="campaign-evidence-tag" key={id}>{evidence?.label ?? `Evidence unavailable: ${id}`}</span>;
                })}
              </article>
            );
          })}
        </div>
      </div>
      <div className="campaign-communication-footer"><Button variant="secondary" size="xs" onClick={onClose}>Back to Communication</Button></div>
    </>
  );
}
