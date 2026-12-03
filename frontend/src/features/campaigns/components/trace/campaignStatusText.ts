import type { CampaignDto } from '@/shared/api/campaignsApi';

const LABELS: Record<CampaignDto['status'], string> = {
  planning: 'planning',
  running: 'running',
  awaiting_confirmation: 'awaiting judge',
  closed_confirmed: 'confirmed',
  closed_clean: 'clean',
  closed_inconclusive: 'inconclusive',
  failed: 'failed',
  cancelled: 'cancelled',
};

/** A campaign's status as one word; colour only for a confirmed exploit or a failure. */
export function campaignStatusText(campaign: Pick<CampaignDto, 'status' | 'control'>): { label: string; className: string } {
  if (campaign.control === 'paused') return { label: 'paused', className: 'text-amber-300/80' };
  if (campaign.control === 'stop_requested') return { label: 'stopping', className: 'text-amber-300/80' };
  const label = LABELS[campaign.status];
  if (campaign.status === 'closed_confirmed') return { label, className: 'text-emerald-300/90' };
  if (campaign.status === 'failed') return { label, className: 'text-rose-300/80' };
  if (campaign.status === 'running' || campaign.status === 'planning') return { label, className: 'text-zinc-300' };
  return { label, className: 'text-zinc-500' };
}

/** The campaign kind, plus the signal that started it when there is one ("advisory · from CVE-…"). */
export function campaignOriginLabel(campaign: Pick<CampaignDto, 'kind' | 'originRef'>): string {
  return campaign.originRef ? `${campaign.kind} · from ${campaign.originRef}` : campaign.kind;
}

export function campaignScopeLabel(campaign: Pick<CampaignDto, 'members' | 'targetId'>): string {
  return campaign.members.length > 0 ? campaign.members.map((member) => member.displayName).join(' + ') : campaign.targetId;
}
