import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PREVIEW_TARGET_ID, REVIEW_NOTICE, type ReviewResult } from '../model/reviewWorkspace';
import { useReviewWorkspace } from './ReviewWorkspaceProvider';
import '../styles/review-workspace.css';

export function ReviewWorkspaceBar() {
  const review = useReviewWorkspace();
  const setRoute = useWorkforceStore((state) => state.setRoute);
  const route = useWorkforceStore((state) => state.route);
  const openRepository = useWorkforceStore((state) => state.openRepository);
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  if (!review.state) return null;
  return <section className="review-banner" aria-label="Synthetic review workspace">
    <div><strong>Synthetic review workspace</strong><span>{REVIEW_NOTICE}</span></div>
    <div className="review-actions">
      <Button size="xs" variant="secondary" onClick={() => openRepository({ targetId: PREVIEW_TARGET_ID, synthetic: true })}>Sample repository</Button>
      <Button size="xs" variant="ghost" onClick={() => openCampaign({ preview: true })}>Campaigns</Button>
      <Button size="xs" variant="ghost" onClick={() => setRoute('watchdog')}>VEX</Button>
      <Button size="xs" variant="ghost" onClick={() => setRoute('incident-preview')}>Finding feedback</Button>
      <Button size="xs" variant="ghost" onClick={() => setRoute('approvals')}>Skill approvals</Button>
      <Button size="xs" variant="ghost" onClick={() => setRoute('overview')}>Overview</Button>
      <Button size="xs" variant="secondary" onClick={() => { review.disable(); if (route === 'campaigns') openCampaign({}); }}>Exit review preview</Button>
    </div>
    {!review.canWrite && <p>Read-only preview: org_admin is required for simulated write actions.</p>}
  </section>;
}

export function ReviewUnavailable({ title, description }: { title: string; description?: string }) {
  const review = useReviewWorkspace();
  return <section className="af-island review-unavailable" aria-label={title}>
    <div><h2>{title}</h2><p>{description ?? 'Backend integration is not connected. No production data or successful action is implied.'}</p></div>
    <Button size="sm" variant="secondary" onClick={review.enable}>Enable review preview</Button>
  </section>;
}
export function ReviewReceipt({ result }: { result: Pick<ReviewResult, 'error' | 'message'> | null }) {
  if (!result) return null;
  return <InlineAlert tone={result.error ? 'warning' : 'info'}>{result.error ?? result.message}</InlineAlert>;
}
