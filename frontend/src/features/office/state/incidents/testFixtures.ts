import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';

export const T0 = Date.parse('2026-11-23T16:39:00.000Z');

export function event(second: number, eventType: string, payload: Record<string, unknown> = {}): IncidentStreamEvent {
  return { sequenceNumber: second, eventType, payload, occurredAt: new Date(T0 + second * 1000).toISOString() };
}

// Shape of a real run: intel + red LLM turns, then deterministic sandbox work with no workerId.
export const run: IncidentStreamEvent[] = [
  event(0, 'AGENT_THINKING_STARTED', { role: 'threat-intel-analyst' }),
  event(5, 'AGENT_THINKING_FINISHED', { role: 'threat-intel-analyst' }),
  event(6, 'AGENT_THINKING_STARTED', { role: 'red-team-verifier' }),
  event(18, 'AGENT_THINKING_FINISHED', { role: 'red-team-verifier' }),
  event(31, 'COST_RECORDED', { role: 'arbiter', sandboxRuns: 1 }),
];

export const at = (second: number) => T0 + second * 1000;
