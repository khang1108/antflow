import { useState, type FormEvent } from 'react';
import { Button } from '@/shared/ui/Button';
import { useReviewWorkspace } from './ReviewWorkspaceProvider';
import { ReviewReceipt } from './ReviewWorkspaceBar';
import type { PreviewInvariant, ReviewCommand, ReviewResult } from '../model/reviewWorkspace';

export function InvariantPanel() {
  const review = useReviewWorkspace();
  const [statement, setStatement] = useState('');
  const [result, setResult] = useState<ReviewResult | null>(null);
  const state = review.state;
  if (!state) return null;
  function declare(event: FormEvent) {
    event.preventDefault();
    const response = review.apply({ type: 'invariant_declare', targetId: state!.target.id, statement });
    setResult(response);
    if (!response.error) setStatement('');
  }
  const command = (input: ReviewCommand) => setResult(review.apply(input));
  return <section className="review-panel" aria-label="Business invariants">
    <h2>Business invariants</h2>
    <p>Describe a business rule in plain language. The preview walks through declaration, sample operationalization, and exact-version review; it does not run an agent or freeze a real check.</p>
    <form className="review-form" onSubmit={declare}>
      <label htmlFor="invariant-statement">New business rule</label>
      <textarea id="invariant-statement" className="af-capsule-input" value={statement} onChange={(event) => setStatement(event.target.value)} maxLength={1000} required disabled={!review.canWrite} placeholder="A user can read only their own private records." />
      <Button type="submit" size="sm" disabled={!review.canWrite || !statement.trim()}>Declare sample invariant</Button>
    </form>
    <ReviewReceipt result={result} />
    {!state.invariants.length && <p>No sample invariants declared.</p>}
    {state.invariants.map((item) => <InvariantCard key={`${item.id}:${item.revision}`} item={item} canWrite={review.canWrite} onCommand={command} />)}
  </section>;
}
function InvariantCard({ item, canWrite, onCommand }: { item: PreviewInvariant; canWrite: boolean; onCommand: (input: ReviewCommand) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.statement);
  const [deleting, setDeleting] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [reason, setReason] = useState('');
  const subject = { id: item.id, targetId: item.targetId, expectedRevision: item.revision };
  const statuses = { declared: 'Declared · no check yet', operationalizing: 'Operationalizing · simulated pending', awaiting_review: 'Sample frozen · awaiting review', reviewed: 'Reviewed in preview only', failed: 'Sample operationalization failed · retry available' };
  return <article className="review-card">
    <div className="review-row"><strong>{item.statement}</strong><span className="review-chip" data-tone={item.status === 'failed' || item.status === 'awaiting_review' ? 'warning' : 'neutral'}>{statuses[item.status]}</span></div>
    <p className="review-meta">Statement v{item.contentVersion} · revision {item.revision} · {item.id}</p>
    {item.explanation && <div className="af-subcard review-explanation"><h3>Frozen sample explanation</h3><p>{item.explanation}</p><p>Example check shape: normal-use control → no violation; violating scenario → violation. No runnable script or observed result is supplied.</p></div>}
    {item.status === 'reviewed' && <p>Sample reviewed by {item.reviewedBy} for statement v{item.reviewedVersion}. {item.reviewReason} No real campaign uses this record.</p>}
    {editing ? <form className="review-form" onSubmit={(event) => { event.preventDefault(); onCommand({ type: 'invariant_edit', ...subject, statement: draft }); }}>
      <label htmlFor={`edit-${item.id}`}>Edit business rule</label><textarea id={`edit-${item.id}`} className="af-capsule-input" value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={1000} required disabled={!canWrite} />
      <p>Saving a new statement version clears the previous sample check and review.</p>
      <div className="review-actions"><Button type="submit" size="sm" disabled={!canWrite || !draft.trim()}>Save new sample version</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel edit</Button></div>
    </form> : <div className="review-actions">
      <Button size="xs" variant="secondary" disabled={!canWrite || item.status === 'operationalizing'} onClick={() => setEditing(true)}>Edit statement</Button>
      <Button size="xs" variant="ghost" disabled={!canWrite} onClick={() => setDeleting(true)}>Delete sample</Button>
      {['declared', 'failed'].includes(item.status) && <Button size="xs" disabled={!canWrite} onClick={() => onCommand({ type: 'invariant_operationalize', ...subject })}>{item.status === 'failed' ? 'Retry sample operationalization' : 'Simulate operationalize'}</Button>}
    </div>}
    {deleting && <div className="review-confirm" role="group" aria-label="Confirm sample invariant deletion"><p>Delete this sample invariant from session memory?</p><Button size="xs" variant="danger" disabled={!canWrite} onClick={() => onCommand({ type: 'invariant_remove', ...subject })}>Confirm delete sample</Button><Button size="xs" variant="ghost" onClick={() => setDeleting(false)}>Cancel delete</Button></div>}
    {item.status === 'operationalizing' && <div className="review-confirm"><p>Choose a deterministic example outcome. This is not an agent response or a verifier run.</p><div className="review-actions"><Button size="sm" variant="secondary" disabled={!canWrite} onClick={() => onCommand({ type: 'invariant_complete', ...subject, outcome: 'frozen' })}>Complete sample check</Button><Button size="sm" variant="ghost" disabled={!canWrite} onClick={() => onCommand({ type: 'invariant_complete', ...subject, outcome: 'failed' })}>Simulate operationalization failure</Button></div></div>}
    {item.status === 'awaiting_review' && !editing && <form className="review-form" onSubmit={(event) => { event.preventDefault(); onCommand({ type: 'invariant_review', ...subject, acknowledged, reason }); }}>
      <label className="review-check"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} disabled={!canWrite} />I reviewed the sample explanation for statement v{item.contentVersion}.</label>
      <label htmlFor={`review-${item.id}`}>Review reason</label><textarea id={`review-${item.id}`} className="af-capsule-input" value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={1000} disabled={!canWrite} />
      <Button type="submit" size="sm" disabled={!canWrite || !acknowledged || !reason.trim()}>Simulate invariant review</Button>
    </form>}
  </article>;
}
