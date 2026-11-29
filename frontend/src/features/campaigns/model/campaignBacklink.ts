import type { CampaignRecord } from './campaignWorkspace';
import type { CampaignNavigationContext } from './campaignNavigation';

export interface IncidentCampaignReference { campaignId: string; incidentId: string; orgId: string; targetId: string }
// UI consistency only, not authorization. Never searches by labels or falls back to another record.
export function resolveIncidentCampaign(reference: IncidentCampaignReference | undefined, records: readonly CampaignRecord[], context?: CampaignNavigationContext) {
  if (!reference || !context || context.mode !== 'connected') return { campaignId: null, reason: 'Campaign back-link unavailable: authorized Campaign integration is not connected.' };
  if (reference.orgId !== context.orgId || !context.targetIds.includes(reference.targetId) || !context.incidents.some((incident) => incident.id === reference.incidentId && incident.orgId === reference.orgId && incident.targetId === reference.targetId)) return { campaignId: null, reason: 'Incident organization/target mapping unavailable.' };
  const record = records.find((item) => item.id === reference.campaignId && item.scope?.orgId === reference.orgId && item.scope.targetId === reference.targetId && item.links?.incidentIds.includes(reference.incidentId));
  return record ? { campaignId: record.id, reason: '' } : { campaignId: null, reason: 'Linked Campaign not retained or unavailable; no fallback was selected.' };
}
