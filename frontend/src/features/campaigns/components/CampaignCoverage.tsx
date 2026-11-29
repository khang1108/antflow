import { Button } from '@/shared/ui/Button';
import type { projectCampaign } from '../model/campaignWorkspace';

type Snapshot = ReturnType<typeof projectCampaign>;

export function CoverageSummary({ snapshot, onInspect }: { snapshot: Snapshot; onInspect: () => void }) {
  const summary = snapshot.coverageSummary;
  return (
    <button className="campaign-coverage-button" aria-label="Inspect coverage" onClick={onInspect}>
      <strong>Inspect coverage</strong>
      <span>{!summary.inventoryKnown ? 'Inventory unavailable'
        : snapshot.coverage.length === 0 ? 'No coverage records'
          : summary.applicable === 0 ? `No applicable runs · ${summary.unknown} unknown`
            : `${summary.completed}/${summary.applicable} complete · ${summary.unknown} unknown`}</span>
    </button>
  );
}

export function CoverageInspector({ snapshot, onClose }: { snapshot: Snapshot; onClose: () => void }) {
  const summary = snapshot.coverageSummary;
  return (
    <>
      <div className="campaign-panel-heading"><h2>Playbook coverage · Demo</h2></div>
      <div className="campaign-feed campaign-coverage-detail">
        <p className="campaign-quiet-note">{summary.inventoryKnown
          ? `${summary.completed} of ${summary.applicable} applicable playbooks completed; ${summary.unknown} applicability unknown.`
          : 'Coverage inventory unavailable in this snapshot. No complete-coverage claim can be made.'}</p>
        <p>No finding does not mean all playbooks ran. Results below are recorded sample outcomes only.</p>
        {snapshot.coverage.length === 0 && <p>No playbook coverage records supplied.</p>}
        {snapshot.coverage.map((row) => {
          const result = row.results.at(-1);
          return (
            <article key={row.id}>
              <strong>{row.id} · {row.version || 'Version unavailable'}</strong>
              <dl className="campaign-evidence-meta">
                <div><dt>Applicability</dt><dd>{row.applicability}</dd></div>
                <div><dt>Run / result</dt><dd>{result?.result ?? 'not_run'}</dd></div>
              </dl>
              <p>{row.reason || 'Applicability reason unavailable.'}</p>
              <p>{result?.reason ?? 'No run result recorded.'}</p>
              {result?.evidenceIds.map((id) => {
                const evidence = snapshot.evidence.find((item) => item.id === id);
                return <p className="campaign-muted" key={id}>{evidence?.label ?? `Evidence unavailable: ${id}`}</p>;
              })}
            </article>
          );
        })}
      </div>
      <div className="campaign-communication-footer"><Button variant="secondary" size="xs" onClick={onClose}>Back to Communication</Button></div>
    </>
  );
}
