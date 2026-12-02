import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';

export const ROLE_TITLES: Readonly<Record<string, string>> = {
  'threat-intel-analyst': 'threat-intel-digest',
  intel: 'threat-intel-digest',
  'triage-hunt-analyst': 'anomaly-triage',
  triage: 'anomaly-triage',
  'recon-threat-modeler': 'surface-mapper',
  recon: 'surface-mapper',
  arbiter: 'Arbiter',
  'trust-gate': 'gatekeeper-reviewer',
  'security-gatekeeper': 'gatekeeper-reviewer',
  gatekeeper: 'gatekeeper-reviewer',
  'red-team-verifier': 'Red Team',
  red: 'Red Team',
  'patch-engineer': 'Blue Team',
  'blue-team-engineer': 'Blue Team',
  blue: 'Blue Team',
  'containment-officer': 'containment-reviewer',
  containment: 'containment-reviewer',
};

export function str(payload: Record<string, unknown> | undefined, key: string): string | undefined {
  const v = payload?.[key];
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

export function num(payload: Record<string, unknown> | undefined, key: string): number | undefined {
  const v = payload?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

export function eventIso(event: IncidentStreamEvent): string {
  return event.occurredAt ?? event.createdAt ?? new Date(0).toISOString();
}
