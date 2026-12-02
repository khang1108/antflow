import { ScanSearch } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { useActiveCampaigns } from '../data/useActiveCampaigns';

/** Office strip: how many campaigns are running, and a jump into the latest one's Swarm view. */
export function CampaignOfficeLink() {
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  const active = useActiveCampaigns();
  const latest = active.status === 'ready' ? active.campaigns[0] : undefined;
  return (
    <nav aria-label="Office campaign activity" className="flex shrink-0 items-center gap-3 border-b border-[#24242c] px-4 py-2 text-xs text-zinc-400">
      <Button variant="secondary" size="xs" onClick={() => openCampaign({})}>
        <ScanSearch size={14} /> Campaigns
      </Button>
      <span>
        {active.status === 'loading'
          ? 'Loading campaign activity…'
          : active.status === 'error'
            ? 'Campaign activity unavailable'
            : `${active.campaigns.length} running campaign${active.campaigns.length === 1 ? '' : 's'}`}
      </span>
      {latest && (
        <Button variant="ghost" size="xs" onClick={() => openCampaign({ campaignId: latest.id, view: 'swarm' })}>
          Inspect latest →
        </Button>
      )}
    </nav>
  );
}
