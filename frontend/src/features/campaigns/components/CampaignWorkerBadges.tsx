import { Button } from '@/shared/ui/Button';
import type { CampaignSourceSnapshot } from '../data/campaignSource';
import { campaignWorkerActivity } from '../model/campaignWorkers';
import '../styles/campaigns.css';

export function CampaignWorkerBadges({ source, onFocus }: { source: CampaignSourceSnapshot; onFocus: (campaignId: string, sessionId: string) => void }) {
  const available = source.status === 'ready';
  const activity = campaignWorkerActivity(source.campaigns, source.workers ?? []);
  return <details className="campaign-ui campaign-worker-badges"><summary>Campaign sessions · Demo {available ? `(${activity.workers.length} workers)` : '(unavailable)'}</summary>
    {!available && <p>Source not ready.</p>}
    {available && activity.workers.length === 0 && <p>No mapped workers in this sample.</p>}
    {available && activity.workers.map((worker) => <article key={worker.id}><h3>{worker.label} · {worker.sessions.length} sessions / {worker.sessions.filter((session) => session.active).length} active</h3>{worker.sessions.map((session) => <div key={JSON.stringify([session.campaignId, session.sessionId])}><p>{session.active ? 'Current task' : 'Recorded task'}: {session.task}</p><Button size="xs" variant="secondary" onClick={() => onFocus(session.campaignId, session.sessionId)}>Open Swarm session · {session.role}</Button></div>)}</article>)}
    {available && activity.unmappedCount > 0 && <p>{activity.unmappedCount} unmapped sessions hidden.</p>}
  </details>;
}
