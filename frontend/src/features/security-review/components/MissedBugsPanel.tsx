import { useState, type FormEvent } from 'react';
import { Button } from '@/shared/ui/Button';
import { useReviewWorkspace } from './ReviewWorkspaceProvider';
import { ReviewReceipt } from './ReviewWorkspaceBar';
import type { ReviewResult } from '../model/reviewWorkspace';

export function MissedBugsPanel() {
  const review = useReviewWorkspace();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [vulnClass, setVulnClass] = useState('');
  const [route, setRoute] = useState('');
  const [description, setDescription] = useState('');
  const [result, setResult] = useState<ReviewResult | null>(null);
  if (!review.state) return null;
  const targetId = review.state.target.id;
  function submit(event: FormEvent) {
    event.preventDefault();
    const response = review.apply({ type: 'missed_bug', targetId, title, vulnClass, route, description });
    setResult(response);
    if (!response.error) { setTitle(''); setVulnClass(''); setRoute(''); setDescription(''); setOpen(false); }
  }
  return <section className="review-panel" aria-label="Missed bugs">
    <div className="review-row"><h2>Missed bugs</h2><Button size="sm" variant="secondary" disabled={!review.canWrite} onClick={() => { setOpen(true); setResult(null); }}>Report missed bug</Button></div>
    <p>Human-reported gaps stay unverified. Reporting does not create a confirmed finding or activate a skill. Do not include credentials or personal data.</p>
    <ReviewReceipt result={result} />
    {open && <form className="review-form" onSubmit={submit}>
      <label htmlFor="miss-title">Bug title</label><input id="miss-title" className="af-capsule-input" value={title} maxLength={240} onChange={(event) => setTitle(event.target.value)} required disabled={!review.canWrite} />
      <label htmlFor="miss-class">Vulnerability class</label><input id="miss-class" className="af-capsule-input" value={vulnClass} maxLength={80} onChange={(event) => setVulnClass(event.target.value)} required disabled={!review.canWrite} placeholder="CWE-639 or object access control" />
      <label htmlFor="miss-route">Route (optional)</label><input id="miss-route" className="af-capsule-input" value={route} maxLength={240} onChange={(event) => setRoute(event.target.value)} disabled={!review.canWrite} placeholder="GET /records/:id" />
      <label htmlFor="miss-description">How could it be exploited?</label><textarea id="miss-description" className="af-capsule-input" value={description} maxLength={2000} onChange={(event) => setDescription(event.target.value)} required disabled={!review.canWrite} />
      <div className="review-actions"><Button type="submit" size="sm" disabled={!review.canWrite || !title.trim() || !vulnClass.trim() || !description.trim()}>Save sample report</Button><Button size="sm" variant="ghost" onClick={() => { setOpen(false); setTitle(''); setVulnClass(''); setRoute(''); setDescription(''); }}>Cancel report</Button></div>
    </form>}
    {!review.state.missedBugs.length && <p>No missed-bug reports in this preview.</p>}
    {review.state.missedBugs.map((bug) => <article className="review-card" key={bug.id}><div className="review-row"><h3>{bug.title}</h3><span className="review-chip" data-tone="warning">Unverified sample report</span></div><p>{bug.vulnClass} · {bug.route || 'Route not supplied'}</p><p>{bug.description}</p><p className="review-meta">{bug.id} · {new Date(bug.reportedAt).toLocaleString()}</p></article>)}
  </section>;
}
