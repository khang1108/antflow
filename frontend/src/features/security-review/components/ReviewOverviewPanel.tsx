import { Button } from '@/shared/ui/Button';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { CAMPAIGN_STATES } from '@/features/campaigns/model/redTeamView';
import { reviewCampaignMetrics } from '../model/reviewWorkspace';
import { useReviewWorkspace } from './ReviewWorkspaceProvider';
import { ReviewUnavailable } from './ReviewWorkspaceBar';

export function ReviewOverviewPanel() {
  const review = useReviewWorkspace();
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  if (!review.state) return <ReviewUnavailable title="Campaign activity" description="Campaign summary telemetry is not connected. Missing data is not zero activity or a clean security result. The isolated review preview is available." />;
  const metrics = reviewCampaignMetrics(review.state);
  return <section className="af-island review-ui review-section" aria-label="Synthetic campaign summary">
    <div className="review-row"><div><h2>Campaign activity · Synthetic</h2><p>{review.state.target.name}. Independent sample scope; dashboard repository/time filters do not apply to this panel.</p></div><Button size="sm" variant="secondary" onClick={() => openCampaign({ preview: true })}>Open sample Campaigns →</Button></div>
    <dl className="review-metrics"><div><dt>Active sample campaigns</dt><dd>{metrics.active}</dd></div><div><dt>Campaigns with confirmed findings</dt><dd>{metrics.confirmedCampaigns}</dd></div><div><dt>Inconclusive among closed campaigns</dt><dd>{metrics.inconclusiveRate === null ? '—' : `${metrics.inconclusiveRate.toFixed(1)}%`}<small>{metrics.inconclusive} / {metrics.closed} closed sample campaigns</small></dd></div><div><dt>MTTR / spend</dt><dd>—<small>No measured timing or cost in this preview</small></dd></div></dl>
    <h3>Sample investigations</h3><div className="review-operation-list">{review.state.campaigns.map((campaign) => <div className="review-row" key={campaign.id}><span>{campaign.kind} · {campaign.id}</span><span className="review-chip" data-tone={campaign.status === 'closed_inconclusive' ? 'warning' : campaign.status === 'closed_confirmed' ? 'danger' : 'neutral'}>{CAMPAIGN_STATES[campaign.status].label}</span></div>)}</div>
    <p className="review-meta">Numbers are computed from the displayed synthetic campaign set, not production or lifetime totals. Feedback and skill decisions do not rewrite campaign verdicts.</p>
  </section>;
}
