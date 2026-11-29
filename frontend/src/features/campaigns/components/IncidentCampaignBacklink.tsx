import { Button } from '@/shared/ui/Button';
import { resolveIncidentCampaign, type IncidentCampaignReference } from '../model/campaignBacklink';
import type { CampaignRecord } from '../model/campaignWorkspace';
import type { CampaignNavigationContext } from '../model/campaignNavigation';

export function IncidentCampaignBacklink({ reference, records = [], context, onOpen }: { reference?: IncidentCampaignReference; records?: readonly CampaignRecord[]; context?: CampaignNavigationContext; onOpen?: (campaignId: string) => void }) {
  const destination = resolveIncidentCampaign(reference, records, context);
  return <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500"><Button size="xs" variant="secondary" disabled={!destination.campaignId || !onOpen} onClick={() => { if (destination.campaignId && onOpen) onOpen(destination.campaignId); }}>Open source Campaign / History</Button><span>{destination.reason || (!onOpen ? 'Campaign navigation adapter unavailable.' : 'Discovery history is separate from remediation status.')}</span></div>;
}
