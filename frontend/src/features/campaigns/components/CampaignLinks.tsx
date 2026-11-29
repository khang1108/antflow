import { Button } from '@/shared/ui/Button';
import { resolveCampaignLinks, type CampaignNavigationContext, type CampaignNavigationPort } from '../model/campaignNavigation';
import type { CampaignRecord } from '../model/campaignWorkspace';

export function CampaignLinks({ campaign, sequence, context, onNavigate }: {
  campaign: CampaignRecord;
  sequence: number;
  context?: CampaignNavigationContext;
  onNavigate?: CampaignNavigationPort;
}) {
  const links = resolveCampaignLinks(campaign, sequence, context);
  const reason = links.reason || (!onNavigate ? 'Navigation adapter unavailable; real destination binding is not connected.' : '');
  return (
    <section className="campaign-destination-links" aria-label="Related authorized destinations">
      <Button size="xs" variant="secondary" disabled={Boolean(reason) || !links.targetId} title={reason || 'Open Signal Sources for this registered target'} onClick={() => {
        if (!reason && links.targetId) onNavigate?.({ kind: 'signal-sources', targetId: links.targetId });
      }}>Open Signal Sources</Button>
      {links.incidentIds.length === 0 && <Button size="xs" variant="ghost" disabled title={reason || 'No authorized Incident destination recorded at this cursor'}>Incident Command unavailable</Button>}
      {links.incidentIds.map((id) => <Button key={id} size="xs" variant="secondary" disabled={Boolean(reason)} onClick={() => {
        if (!reason && links.targetId) onNavigate?.({ kind: 'incident', incidentId: id, targetId: links.targetId });
      }}>Open Incident {id}</Button>)}
      <p className="campaign-muted">{reason || 'Read-only navigation; backend authorization still applies. No approval or publication occurs here.'}</p>
      {links.missingIncidentIds.map((id) => <p className="campaign-muted" key={id}>Incident destination unavailable: {id}</p>)}
    </section>
  );
}
