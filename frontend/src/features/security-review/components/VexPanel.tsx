import { useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { useReviewWorkspace } from './ReviewWorkspaceProvider';
import { ReviewReceipt, ReviewUnavailable } from './ReviewWorkspaceBar';
import { buildPreviewOpenVex, previewVexExportStatus, type PreviewVex, type ReviewResult } from '../model/reviewWorkspace';

const VEX_LABELS = {
  not_present: 'Package not present', present_not_reachable: 'Present, not reachable',
  reachable_not_triggerable: 'Reachable, not triggerable', exploitable: 'Exploitable', under_investigation: 'Under investigation',
};
export function VexPanel() {
  const review = useReviewWorkspace();
  if (!review.state) return <ReviewUnavailable title="Advisory verification & VEX" description="The VEX review/export frontend is ready for preview. No live statements or negative security conclusions are supplied until backend integration is connected." />;
  return <VexPreview />;
}
function VexPreview() {
  const review = useReviewWorkspace();
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [exportJson, setExportJson] = useState('');
  if (!review.state) return <ReviewUnavailable title="Advisory verification & VEX" description="The VEX review/export frontend is ready for preview. No live statements or negative security conclusions are supplied until backend integration is connected." />;
  const state = review.state;
  const visible = state.vex.filter((statement) => !filter || statement.status === filter);
  const selected = selectedId ? visible.find((statement) => statement.id === selectedId) : visible[0];
  function exportSample() {
    const json = JSON.stringify(buildPreviewOpenVex(state, new Date().toISOString()), null, 2);
    setExportJson(json);
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'antflow-vex-SYNTHETIC-PREVIEW.json'; link.click();
    URL.revokeObjectURL(url);
  }
  return <section className="af-island review-ui review-section" aria-label="Advisory verification & VEX">
    <div className="review-row"><div><h2>Advisory verification & VEX</h2><p>Synthetic statements for {state.target.name}. Unreviewed negatives export as under_investigation.</p></div><Button size="sm" variant="secondary" onClick={exportSample}>Export sample OpenVEX</Button></div>
    <div className="review-actions"><label className="review-label">Classification<select aria-label="VEX classification" className="af-capsule-select" value={filter} onChange={(event) => { setFilter(event.target.value); setSelectedId(''); }}>{[['', 'All classifications'], ...Object.entries(VEX_LABELS)].map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><span className="review-meta">Target: {state.target.id} · preview records only</span></div>
    <div className="review-split">
      <div className="review-select-list" aria-label="VEX statements">{visible.length ? visible.map((statement) => <button key={statement.id} className="review-select-row" aria-pressed={selected?.id === statement.id} onClick={() => setSelectedId(statement.id)}><strong>{statement.advisoryId}</strong><span>{VEX_LABELS[statement.status]}</span><small>Export: {previewVexExportStatus(statement)} · {statement.reviewedBy ? 'reviewed in preview' : 'not reviewed'}</small></button>) : <p>No statements match this filter.</p>}</div>
      {selected ? <VexStatement key={`${selected.id}:${selected.revision}`} statement={selected} /> : <p>Selected statement unavailable in this filter.</p>}
    </div>
    {exportJson && <details className="review-card" open><summary>Generated synthetic OpenVEX JSON</summary><p>Last generated snapshot, watermarked synthetic. Review changes require a new export. No real compliance or security attestation.</p><pre className="review-code">{exportJson}</pre></details>}
  </section>;
}
function VexStatement({ statement }: { statement: PreviewVex }) {
  const review = useReviewWorkspace();
  const [acknowledged, setAcknowledged] = useState(false);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<ReviewResult | null>(null);
  return <article className="review-card">
    <div className="review-row"><h3>{statement.advisoryId}</h3><span className="review-chip" data-tone={statement.status === 'exploitable' ? 'danger' : 'warning'}>{VEX_LABELS[statement.status]}</span></div>
    <ol className="review-vex-chain">{['Installed?', 'Reachable?', 'Triggerable?', 'Exploitable?'].map((step, index) => <li key={step} data-exit={index === statement.evidence.length - 1}><strong>{step}</strong><span>{statement.evidence[index] ? 'Sample evidence supplied' : 'Not evaluated in this example'}</span></li>)}</ol>
    {statement.evidence.map((evidence) => <details key={evidence.step}><summary>{evidence.step} evidence</summary><p>{evidence.detail}</p></details>)}
    <p>Export status: <strong>{previewVexExportStatus(statement)}</strong>. No Incident is inferred from a missing or failed verification step.</p>
    {statement.reviewedBy ? <p>Reviewed in preview by {statement.reviewedBy}: {statement.reviewReason}</p> : <form className="review-form" onSubmit={(event) => { event.preventDefault(); setResult(review.apply({ type: 'vex_review', targetId: statement.targetId, id: statement.id, expectedRevision: statement.revision, acknowledged, reason })); }}>
      <label className="review-check"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} disabled={!review.canWrite} />I reviewed this sample statement and its supplied evidence.</label>
      <label htmlFor={`vex-reason-${statement.id}`}>VEX review reason</label><textarea id={`vex-reason-${statement.id}`} className="af-capsule-input" value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={1000} disabled={!review.canWrite} />
      <Button type="submit" size="sm" disabled={!review.canWrite || !acknowledged || !reason.trim()}>Simulate VEX review</Button>
    </form>}
    <ReviewReceipt result={result} />
  </article>;
}
