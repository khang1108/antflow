import { useState } from 'react';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PREVIEW_INCIDENT_ID, type FeedbackVerdict, type ReviewResult } from '../model/reviewWorkspace';
import { useReviewWorkspace } from './ReviewWorkspaceProvider';
import { ReviewReceipt, ReviewUnavailable } from './ReviewWorkspaceBar';

const VERDICTS: Record<FeedbackVerdict, string> = { true_positive: 'True positive', false_positive: 'False positive', accepted_risk: 'Accepted risk', duplicate: 'Duplicate' };
export function FindingFeedbackEntry({ incidentId }: { incidentId: string }) {
  const review = useReviewWorkspace();
  const setRoute = useWorkforceStore((state) => state.setRoute);
  return <section className="af-island review-ui review-section" aria-label="Finding feedback not connected"><h2>Finding feedback</h2><p>Backend feedback is not connected for {incidentId}. A local preview never changes this Incident or its evidence.</p><Button size="sm" variant="secondary" onClick={() => { review.enable(); setRoute('incident-preview'); }}>Open feedback preview</Button></section>;
}
export function IncidentFeedbackPreviewPage() {
  const review = useReviewWorkspace();
  const setRoute = useWorkforceStore((state) => state.setRoute);
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  if (!review.state) return <ReviewUnavailable title="Incident feedback preview" description="Enable the isolated review workspace to inspect a confirmed sample issue. No real Incident is selected or created." />;
  return <div className="review-ui"><PageHeader title="Incident feedback · Synthetic" subtitle="A sample confirmed finding for engineer review. Not an execution or remediation result." actions={<Button size="sm" variant="secondary" onClick={() => setRoute('incidents')}>Back to real Incidents</Button>} />
    <section className="af-island review-section"><h2>{review.state.incidents.find((incident) => incident.id === PREVIEW_INCIDENT_ID)?.title}</h2><p className="review-meta">{PREVIEW_INCIDENT_ID} · {review.state.target.name}</p><InlineAlert tone="info">The sample's confirmation is illustrative. Feedback does not alter the Arbiter verdict, Trust Gate, containment, approval, or real Incident state.</InlineAlert><div className="review-actions"><Button size="sm" variant="ghost" onClick={() => openCampaign({ preview: true })}>Open sample Campaigns →</Button></div></section>
    <FindingFeedbackPanel />
  </div>;
}
export function FindingFeedbackPanel() {
  const review = useReviewWorkspace();
  const [verdict, setVerdict] = useState<FeedbackVerdict>('true_positive');
  const [reason, setReason] = useState('');
  const [duplicate, setDuplicate] = useState('');
  const [result, setResult] = useState<ReviewResult | null>(null);
  const state = review.state;
  if (!state) return null;
  const history = state.feedback.filter((item) => item.incidentId === PREVIEW_INCIDENT_ID);
  return <section className="af-island review-section" aria-label="Sample finding feedback"><h2>Engineer feedback</h2><p>Choose a verdict and explain it. Duplicate reports must reference a different confirmed sample incident in this target. Do not include credentials.</p>
    <ReviewReceipt result={result} />
    <form className="review-form" onSubmit={(event) => {
      event.preventDefault();
      const response = review.apply({ type: 'feedback', targetId: state.target.id, incidentId: PREVIEW_INCIDENT_ID, verdict, reason, ...(verdict === 'duplicate' ? { duplicateIncidentId: duplicate } : {}) });
      setResult(response);
      if (!response.error) { setReason(''); setDuplicate(''); }
    }}>
      <label htmlFor="finding-feedback-verdict">Feedback verdict</label><select id="finding-feedback-verdict" className="af-capsule-select" value={verdict} disabled={!review.canWrite} onChange={(event) => { setVerdict(event.target.value as FeedbackVerdict); setDuplicate(''); }}>{Object.entries(VERDICTS).map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select>
      {verdict === 'duplicate' && <><label htmlFor="duplicate-destination">Duplicate of sample incident</label><select id="duplicate-destination" className="af-capsule-select" value={duplicate} disabled={!review.canWrite} onChange={(event) => setDuplicate(event.target.value)} required><option value="">Choose a different confirmed incident</option>{state.incidents.filter((item) => item.id !== PREVIEW_INCIDENT_ID && item.targetId === state.target.id && item.confirmed).map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></>}
      <label htmlFor="finding-feedback-reason">Feedback reason</label><textarea id="finding-feedback-reason" className="af-capsule-input" value={reason} onChange={(event) => setReason(event.target.value)} required maxLength={1000} disabled={!review.canWrite} />
      <div className="review-actions"><Button type="submit" size="sm" disabled={!review.canWrite || !reason.trim() || (verdict === 'duplicate' && !duplicate)}>Save sample feedback</Button><Button size="sm" variant="ghost" onClick={() => { setVerdict('true_positive'); setReason(''); setDuplicate(''); setResult(null); }}>Reset feedback draft</Button></div>
    </form>
    <h3>Sample feedback history</h3>{history.length ? history.map((item) => <article className="review-card" key={item.id}><strong>{VERDICTS[item.verdict]}</strong><p>{item.reason}</p>{item.duplicateIncidentId && <p>Duplicate of {item.duplicateIncidentId}</p>}<p className="review-meta">{item.actor} · {new Date(item.recordedAt).toLocaleString()} · session preview only</p></article>) : <p>No feedback recorded in this preview.</p>}
  </section>;
}
