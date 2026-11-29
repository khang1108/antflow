import type { CampaignRecord } from './campaignWorkspace';

export interface CampaignNavigationContext {
  mode: 'demo' | 'connected';
  orgId: string;
  targetIds: readonly string[];
  incidents: readonly { id: string; orgId: string; targetId: string }[];
}
export type CampaignDestination = { kind: 'signal-sources'; targetId: string } | { kind: 'incident'; incidentId: string; targetId: string };
export type CampaignNavigationPort = (destination: CampaignDestination) => void;

// A UI consistency guard, NOT server authorization. Context must come from authorized server data.
// No arbitrary URLs or guessed destinations are accepted by this navigation port.
export function resolveCampaignLinks(record: CampaignRecord, sequence: number, context?: CampaignNavigationContext) {
  const unavailable = (reason: string) => ({ reason, targetId: null, incidentIds: [] as string[], missingIncidentIds: [] as string[] });
  if (!context || context.mode === 'demo') return unavailable('Real destinations unavailable in Demo; no live org/target mapping is connected.');
  const scope = record.scope;
  if (!scope || scope.orgId !== context.orgId) return unavailable('Campaign organization mapping unavailable or does not match the current workspace.');
  if (!context.targetIds.includes(scope.targetId)) return unavailable('Registered target destination unavailable in the current authorized catalog.');
  const refs = record.links && record.links.recordedAt <= sequence ? record.links.incidentIds : [];
  const incidentIds = refs.filter((id) => context.incidents.some((incident) => incident.id === id && incident.orgId === scope.orgId && incident.targetId === scope.targetId));
  return { reason: '', targetId: scope.targetId, incidentIds, missingIncidentIds: refs.filter((id) => !incidentIds.includes(id)) };
}
