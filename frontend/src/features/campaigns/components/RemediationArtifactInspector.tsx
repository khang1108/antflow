import { Button } from '@/shared/ui/Button';
import { ARTIFACT_GATE_IDS, ARTIFACT_GATE_LABELS, verifiedFixDisplayIssue } from '../model/campaignArtifacts';
import type { projectCampaign } from '../model/campaignWorkspace';

type Snapshot = ReturnType<typeof projectCampaign>;
export function RemediationArtifactInspector({ artifactId, snapshot, onClose, closeLabel = 'Back to Communication' }: { artifactId: string | null; snapshot: Snapshot; onClose: () => void; closeLabel?: string }) {
  const branch = snapshot.remediation.find((item) => item.artifacts.some((artifact) => artifact.id === artifactId));
  const artifact = branch?.artifacts.find((item) => item.id === artifactId);
  const issue = branch ? verifiedFixDisplayIssue(branch) : 'Branch/finding mapping unavailable.';
  return <>
    <div className="campaign-panel-heading"><h2>Public artifact inspector · Demo</h2></div>
    <div className="campaign-feed campaign-artifact-inspector">
      {!artifact || !branch ? <p role="status">Selected artifact unavailable at this cursor. No fallback, global lookup or remote read was performed.</p> : <>
        <h3>{artifact.label}</h3><p>{artifact.kind} · {artifact.id}</p>
        <p>Finding {branch.findingId} · Incident {branch.incident?.id ?? 'Unavailable'} · worktree {branch.worktree?.ref ?? 'Unavailable'}</p>
        <p>{issue ? `Verified-fix display withheld: ${issue}` : 'Current branch: recorded verified fix · synthetic report. Selected artifacts may be historical; this is not publication, approval, merge or deployment.'}</p>
        {artifact.kind === 'diff_summary' && (artifact.diff ? <><h4>Redacted diff summary</h4><p>Patch reference: {artifact.diff.patchRef} (opaque sample ref, not a real digest)</p><p>{artifact.diff.summary}</p>{artifact.diff.files.map((file) => <article key={file.path}><strong>{file.path}</strong><p>{file.summary}</p></article>)}</> : <p>Redacted diff payload not supplied at this cursor.</p>)}
        {artifact.kind === 'regression' && (artifact.regression ? <><h4>Functional regression · {artifact.regression.outcome}</h4><p>{artifact.regression.summary}</p><p>{artifact.regression.findingId} / {artifact.regression.patchRef} · {artifact.regression.sourceRef}</p></> : <p>Regression result unavailable; absence is not pass.</p>)}
        {artifact.kind === 'trust_report' && <>
          <h4>Recorded Trust verdict: {artifact.trust?.verdict ?? 'Unavailable'}</h4>
          {ARTIFACT_GATE_IDS.map((id) => { const gate = artifact.trust?.gates.find((item) => item.id === id); return <article key={id}><strong>{id} · {ARTIFACT_GATE_LABELS[id]}</strong><p>{!gate ? 'Unavailable / not recorded' : gate.passed === true ? 'Passed · synthetic recorded result' : gate.passed === false ? 'Failed · synthetic recorded result' : 'Unavailable / unknown result'}</p>{gate && <p>{gate.detail}</p>}</article>; })}
          <p>No frontend Trust Gate is executed; incomplete/failed gates never become a verified-fix badge.</p>
        </>}
        {artifact.kind === 'heldout_summary' && (artifact.heldout ? <><h4>Permitted held-out summary · {artifact.heldout.outcome}</h4><p>{artifact.heldout.publicSummary}</p><p>{artifact.heldout.sourceRef}</p></> : <p>Permitted summary unavailable; not the same as a failed held-out run.</p>)}
        <p>No raw private variants, seeds, protected payloads, private Red reasoning or editable patch contents are exposed by this model.</p>
      </>}
    </div>
    <div className="campaign-communication-footer"><Button size="xs" variant="secondary" onClick={onClose}>{closeLabel}</Button></div>
  </>;
}
