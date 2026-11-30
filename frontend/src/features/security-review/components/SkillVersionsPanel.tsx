import { useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { useReviewWorkspace } from './ReviewWorkspaceProvider';
import { ReviewReceipt, ReviewUnavailable } from './ReviewWorkspaceBar';
import type { PreviewSkill, ReviewResult } from '../model/reviewWorkspace';

export function SkillVersionsPanel() {
  const review = useReviewWorkspace();
  if (!review.state) return <ReviewUnavailable title="Skill upgrade reviews" description="Skill proposals, sample regression states, and human decisions are available in the isolated FE preview. No real skill can be activated before backend integration." />;
  return <SkillVersionsPreview />;
}
function SkillVersionsPreview() {
  const review = useReviewWorkspace();
  const [filter, setFilter] = useState('');
  const state = review.state;
  if (!state) return null;
  const visible = state.skills.filter((skill) => !filter || skill.status === filter);
  return <section className="af-island review-ui review-section" aria-label="Skill upgrade reviews"><div className="review-row"><div><h2>Skill upgrade reviews · Synthetic</h2><p>Proposals require a passed, exact-version sample regression before simulated approval. No worker skill, model, IAM grant, or real deployment changes.</p></div><label className="review-label">Proposal status<select aria-label="Skill proposal status" className="af-capsule-select" value={filter} onChange={(event) => setFilter(event.target.value)}>{['', 'proposed', 'approved', 'rejected', 'superseded'].map((status) => <option key={status} value={status}>{status || 'All proposals'}</option>)}</select></label></div>
    {!visible.length && <p>No proposals match this filter.</p>}
    {visible.map((skill) => <SkillCard key={`${skill.id}:${skill.revision}`} skill={skill} />)}
  </section>;
}
function SkillCard({ skill }: { skill: PreviewSkill }) {
  const review = useReviewWorkspace();
  const [acknowledged, setAcknowledged] = useState(false);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<ReviewResult | null>(null);
  const subject = { targetId: skill.targetId, id: skill.id, expectedRevision: skill.revision };
  const passed = skill.regression === 'passed' && skill.regressionVersion === skill.version;
  const terminal = skill.status !== 'proposed';
  const decide = (decision: 'approved' | 'rejected') => setResult(review.apply({ type: 'skill_decide', ...subject, decision, acknowledged, reason }));
  return <article className="review-card">
    <div className="review-row"><h3>{skill.name} · v{skill.version}</h3><span className="review-chip" data-tone={skill.status === 'rejected' ? 'warning' : 'neutral'}>{skill.status} · preview only</span></div>
    <p className="review-meta">Trigger: {skill.trigger} · revision {skill.revision} · target {skill.targetId}</p>
    <div className="review-two-columns"><section><h4>Before</h4><pre className="review-code">{skill.before}</pre></section><section><h4>Proposed change</h4><pre className="review-code">{skill.after}</pre></section></div>
    <div className="review-explanation af-subcard"><strong>Sample regression: {skill.regression}</strong><p>{passed ? `A passed example report for content v${skill.regressionVersion}. No tests were executed; no catch-rate or accuracy is measured.` : skill.regression === 'running' ? 'Sample request pending. Choose an explicit example outcome below; no verifier or benchmark is running.' : 'A passed sample report for this exact version is required for simulated approval.'}</p></div>
    {!terminal && <div className="review-actions"><Button size="sm" variant="secondary" disabled={!review.canWrite || skill.regression === 'running'} onClick={() => setResult(review.apply({ type: 'skill_regression', ...subject }))}>Start sample regression</Button>
      {skill.regression === 'running' && <>{(['passed', 'failed', 'error'] as const).map((outcome) => <Button key={outcome} size="xs" variant="ghost" disabled={!review.canWrite} onClick={() => setResult(review.apply({ type: 'skill_regression_complete', ...subject, outcome }))}>Complete sample: {outcome}</Button>)}</>}
    </div>}
    {terminal ? <p>Sample decision by {skill.decidedBy ?? '—'}: {skill.decisionReason ?? 'No reason supplied.'} No real activation or publication occurred.</p> : <div className="review-form">
      <label className="review-check"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} disabled={!review.canWrite} />I reviewed this exact v{skill.version} proposal and its sample regression state.</label>
      <label htmlFor={`skill-reason-${skill.id}`}>Skill decision reason</label><textarea id={`skill-reason-${skill.id}`} className="af-capsule-input" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={1000} disabled={!review.canWrite} />
      <div className="review-actions"><Button size="sm" disabled={!review.canWrite || !passed || !acknowledged || !reason.trim()} onClick={() => decide('approved')}>Simulate skill approval</Button><Button size="sm" variant="ghost" disabled={!review.canWrite || !acknowledged || !reason.trim()} onClick={() => decide('rejected')}>Simulate skill rejection</Button></div>
      {!passed && <p className="review-meta">Approval is unavailable until a matching passed sample report exists.</p>}
    </div>}
    <ReviewReceipt result={result} />
  </article>;
}
