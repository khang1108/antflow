import type { ThreatHuntRunDto } from '@/shared/api/securityApi';

/**
 * One line for the toast after a bulletin hunt. A match starts a focused campaign (an incident
 * opens only once the Arbiter confirms an exploit), so the count that matters is campaigns started.
 */
export function huntSummary(label: string, runs: readonly Pick<ThreatHuntRunDto, 'outcome'>[]): string {
  const started = runs.filter((r) => r.outcome === 'campaign_started').length;
  const tracked = runs.filter((r) => r.outcome === 'already_open').length;
  const parts = [`${started} campaign(s) started`];
  if (tracked > 0) parts.push(`${tracked} already tracked`);
  return `Hunted ${label} across ${runs.length} service(s): ${parts.join(', ')}.`;
}
