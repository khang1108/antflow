import { ScanSearch } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { useCampaignIndex } from '../data/useCampaignRead';
import { isActiveCampaign } from '../model/redTeamView';

export function CampaignOfficeLink() {
  const orgId = useWorkforceStore((state) => state.authSession?.organization.id ?? '');
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  const index = useCampaignIndex(orgId);
  const active = index.data?.campaigns.filter(isActiveCampaign) ?? [];
  const incomplete = Boolean(index.error || index.data?.unavailableTargets.length);
  return <nav aria-label="Office campaign activity" className="flex shrink-0 items-center gap-3 border-b border-[#24242c] px-4 py-2 text-xs text-zinc-400">
    <Button variant="secondary" size="xs" onClick={() => openCampaign({})}><ScanSearch size={14} /> Campaigns</Button>
    <span>{index.loading ? 'Loading campaign activity…' : incomplete ? 'Campaign activity unavailable or partial' : `${active.length} active campaigns in recent records`}</span>
    {active[0] && <Button variant="ghost" size="xs" onClick={() => openCampaign({ campaignId: active[0]!.id })}>Inspect latest →</Button>}
    <span className="ml-auto text-[11px]">Agent live status unavailable · avatars follow incident events</span>
  </nav>;
}
