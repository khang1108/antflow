import type { AdvisoryOutcome } from './campaignModels';
import type { CampaignRecord } from './campaignWorkspace';
import { projectCampaign } from './campaignWorkspace';
import { describeAdvisory } from './campaignAssessment';

export const HISTORY_OUTCOMES = [
  'All', 'Running', 'Completed', 'Failed', 'Cancelled', 'not_present', 'present_not_reachable',
  'reachable_not_triggerable', 'exploitable', 'inconclusive', 'infrastructure_error', 'budget_exhausted', 'unsupported', 'pending', 'unavailable',
] as const;
export interface CampaignHistoryFilter {
  source: 'All' | CampaignRecord['source'];
  outcome: typeof HISTORY_OUTCOMES[number];
}

export function campaignHistoryOutcome(campaign: CampaignRecord): AdvisoryOutcome | typeof HISTORY_OUTCOMES[number] {
  if (campaign.source !== 'Advisory') return campaign.status;
  const display = describeAdvisory(projectCampaign(campaign, null), campaign.tier);
  if (display.kind === 'vex' || display.kind === 'exploitable') return display.outcome ?? 'unsupported';
  return display.kind;
}

export function filterCampaignHistory(campaigns: readonly CampaignRecord[], filter: CampaignHistoryFilter) {
  return campaigns.filter((campaign) => (filter.source === 'All' || campaign.source === filter.source) &&
    (filter.outcome === 'All' || (['Running', 'Completed', 'Failed', 'Cancelled'].includes(filter.outcome)
      ? campaign.status === filter.outcome : campaignHistoryOutcome(campaign) === filter.outcome)));
}
