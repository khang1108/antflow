import { describe, expect, it } from 'vitest';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { ACTIVE_TTL_MS, FAILURE_VISIBLE_MS, deriveIncidentActivity, roleActivityKey } from './incidentActivity';

const T0 = Date.parse('2026-11-23T16:39:00.000Z');

function event(second: number, eventType: string, payload: Record<string, unknown> = {}): IncidentStreamEvent {
  return { sequenceNumber: second, eventType, payload, occurredAt: new Date(T0 + second * 1000).toISOString() };
}

// Shape of a real run: intel + red LLM turns, then deterministic sandbox work with no workerId.
const run: IncidentStreamEvent[] = [
  event(0, 'AGENT_THINKING_STARTED', { role: 'threat-intel-analyst' }),
  event(5, 'AGENT_THINKING_FINISHED', { role: 'threat-intel-analyst' }),
  event(6, 'AGENT_THINKING_STARTED', { role: 'red-team-verifier' }),
  event(18, 'AGENT_THINKING_FINISHED', { role: 'red-team-verifier' }),
  event(31, 'COST_RECORDED', { role: 'arbiter', sandboxRuns: 1 }),
];

const at = (second: number) => T0 + second * 1000;

describe('deriveIncidentActivity', () => {
  it('shows the Arbiter replaying in the sandbox even though no LLM is thinking', () => {
    expect(deriveIncidentActivity(run, at(40))).toEqual({
      [roleActivityKey('Arbiter')]: { status: 'working', label: 'Replaying the exploit in the sandbox' },
    });
  });

  it('blames a publish failure on the Gatekeeper, not on the last LLM worker', () => {
    const events = [
      ...run,
      event(49, 'EXPLOIT_CONFIRMED', { toStatus: 'contained_remediating' }),
      event(55, 'COST_RECORDED', { role: 'trust-gate', sandboxRuns: 4 }),
      event(80, 'TRUST_GATE_RESULT', { verdict: 'verified' }),
      event(81, 'ROUND_HELD', { round: 0, strategy: 'dependency_upgrade' }),
      event(83, 'AUDIT_FAILED', { stage: 'publish', reason: 'Registered GitHub target is not connected' }),
    ];
    const activity = deriveIncidentActivity(events, at(90));

    expect(activity[roleActivityKey('Security Gatekeeper')]).toEqual({
      status: 'error',
      label: 'Draft PR blocked',
      message: 'Registered GitHub target is not connected',
    });
    expect(activity[roleActivityKey('Red Team Operator')]?.status).toBe('completed');
    expect(Object.values(activity).some((entry) => entry.status === 'working')).toBe(false);
  });

  it('expires stale work and old outcomes', () => {
    const events = [...run, event(49, 'EXPLOIT_CONFIRMED')];
    expect(deriveIncidentActivity(events, at(49) + FAILURE_VISIBLE_MS + 1)).toEqual({});
    expect(deriveIncidentActivity(run, at(31) + ACTIVE_TTL_MS + 1)).toEqual({});
  });
});
