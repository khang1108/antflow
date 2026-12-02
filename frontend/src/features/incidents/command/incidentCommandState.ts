import { type IncidentStreamEvent } from '@/shared/api/incidentsApi';

/** Statuses with no outgoing transitions in the incident state machine. */
export const TERMINAL_STATUSES: ReadonlySet<string> = new Set([
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'not_exploitable',
  'inconclusive',
  'resolved',
  'failed',
  'cancelled',
]);

export const EMPTY_EVENTS: IncidentStreamEvent[] = [];

export const THINKING_TTL_MS = 5 * 60 * 1000;

export type CommandTab = 'summary' | 'shield' | 'evidence' | 'trace';

/** Events that change containment, rollouts or metrics: reload the shield panel immediately. */
export const SHIELD_EVENT_PREFIXES = ['CONTAINMENT_', 'ROLLOUT_', 'APPROVAL_', 'PR_MERGED', 'INCIDENT_RESOLVED', 'TRUST_GATE_RESULT', 'EXPLOIT_CONFIRMED'];
