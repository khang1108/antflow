import { it, expect, describe } from 'vitest';
import { event, at, run } from './incidents/testFixtures';
import {
  deriveIncidentActivity,
  roleActivityKey,
  deriveRoleTimeline,
  FAILURE_VISIBLE_MS,
  ACTIVE_TTL_MS,
} from './incidentActivity';

describe('deriveIncidentActivity', () => {
  it('maps agent events to the team bucket of the agent named in the event', () => {
    const start = event(1, 'AGENT_THINKING_STARTED', { role: 'authz-prober', team: 'red' });
    const started = deriveIncidentActivity([start], at(2));
    expect(started[roleActivityKey('Red Team')]).toMatchObject({ status: 'working', label: 'authz-prober' });
    const trace = event(3, 'AGENT_ATTEMPT_TRACE', { role: 'authz-prober', team: 'red' });
    const ended = deriveIncidentActivity([start, trace], at(4));
    expect(ended[roleActivityKey('Red Team')]).toMatchObject({ status: 'completed', label: 'authz-prober: run recorded' });
    expect(ended['authz-prober']).toBeUndefined();
    expect(deriveRoleTimeline([trace], 'incident-1')[roleActivityKey('Red Team')]).toEqual([expect.objectContaining({ summary: 'authz-prober: run recorded' })]);
    // An agent the office does not know is not attributed to anyone.
    expect(deriveIncidentActivity([event(3, 'AGENT_ATTEMPT_TRACE', { role: 'unknown-agent' })], at(4))).toEqual({});
  });

  it('shows the Arbiter replaying in the sandbox even though no LLM is thinking', () => {
    expect(deriveIncidentActivity(run, at(40))).toEqual({
      [roleActivityKey('Arbiter')]: {
        status: 'working',
        label: 'Replaying the exploit in the sandbox',
        stageRoom: 'arbiter',
        preferredAnchorId: 'arbiter-holo-01',
      },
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

    expect(activity[roleActivityKey('gatekeeper-reviewer')]).toEqual({
      status: 'error',
      label: 'Draft PR blocked',
      stageRoom: 'arbiter',
      preferredAnchorId: 'arbiter-vault-01',
      message: 'Registered GitHub target is not connected',
    });
    expect(activity[roleActivityKey('Red Team')]?.status).toBe('completed');
    expect(Object.values(activity).some((entry) => entry.status === 'working')).toBe(false);
  });

  it('expires stale work and old outcomes', () => {
    const events = [...run, event(49, 'EXPLOIT_CONFIRMED')];
    expect(deriveIncidentActivity(events, at(49) + FAILURE_VISIBLE_MS + 1)).toEqual({});
    expect(deriveIncidentActivity(run, at(31) + ACTIVE_TTL_MS + 1)).toEqual({});
  });

  it('moves Red and Blue into collaborating status concurrently during engagement rounds', () => {
    const events = [event(1, 'ENGAGEMENT_ROUND_STARTED', { round: 1 })];
    const activity = deriveIncidentActivity(events, at(10));

    expect(activity[roleActivityKey('Blue Team')]).toEqual({
      status: 'collaborating',
      label: 'Patching (round 1)',
      stageRoom: 'blue',
      preferredAnchorId: 'blue-seat-01',
    });
    expect(activity[roleActivityKey('Red Team')]).toEqual({
      status: 'collaborating',
      label: 'Testing bypasses (round 1)',
      stageRoom: 'red',
      preferredAnchorId: 'red-console-01',
    });
    expect(activity[roleActivityKey('Arbiter')]).toEqual({
      status: 'meeting',
      label: 'Adjudicating round (round 1)',
      stageRoom: 'arbiter',
      preferredAnchorId: 'arbiter-holo-01',
    });
  });

  it('activates Triage and Recon roles on intake and reachability events', () => {
    const triageActivity = deriveIncidentActivity(
      [event(1, 'ADVISORY_RECEIVED'), event(2, 'EXPOSURE_ASSESSED', { affected: true })],
      at(5),
    );
    expect(triageActivity[roleActivityKey('threat-intel-digest')]?.stageRoom).toBe('intel');
    expect(triageActivity[roleActivityKey('anomaly-triage')]?.status).toBe('meeting');
    expect(triageActivity[roleActivityKey('anomaly-triage')]?.stageRoom).toBe('intel');

    const reconActivity = deriveIncidentActivity(
      [
        event(1, 'ADVISORY_RECEIVED'),
        event(2, 'EXPOSURE_ASSESSED', { affected: true }),
        event(4, 'REACHABILITY_ASSESSED'),
      ],
      at(6),
    );
    expect(reconActivity[roleActivityKey('surface-mapper')]?.status).toBe('completed');
    expect(reconActivity[roleActivityKey('surface-mapper')]?.stageRoom).toBe('red');
    expect(reconActivity[roleActivityKey('anomaly-triage')]).toBeUndefined();
  });
});
