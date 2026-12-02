import { describe, expect, it } from 'vitest';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import {
  ACTIVE_TTL_MS,
  FAILURE_VISIBLE_MS,
  deriveIncidentActivity,
  deriveRoleTimeline,
  groupIncidentActivitiesByTarget,
  mergeIncidentActivities,
  roleActivityKey,
} from './incidentActivity';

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

  it('puts Security Gatekeeper into waiting when incident is awaiting_approval', () => {
    const activity = deriveIncidentActivity(
      [event(10, 'TRUST_GATE_RESULT', { verdict: 'verified' })],
      at(20),
      {
        incidentId: 'inc-1',
        incidentTitle: 'Prototype Pollution in lodash',
        incidentStatus: 'awaiting_approval',
        updatedAt: new Date(at(15)).toISOString(),
      },
    );

    expect(activity[roleActivityKey('gatekeeper-reviewer')]).toEqual({
      status: 'waiting',
      label: 'Awaiting human approval for Draft PR',
      stageRoom: 'arbiter',
      preferredAnchorId: 'arbiter-vault-01',
      incidentId: 'inc-1',
      incidentTitle: 'Prototype Pollution in lodash',
    });
  });

  it('preserves higher-priority active states when merging multiple incidents', () => {
    const merged = mergeIncidentActivities([
      {
        [roleActivityKey('Red Team')]: { status: 'working', label: 'Proving exploitability' },
      },
      {
        [roleActivityKey('Red Team')]: { status: 'completed', label: 'Exploit confirmed' },
      },
    ]);

    expect(merged[roleActivityKey('Red Team')]?.status).toBe('working');
  });

  it('derives chronological per-role timeline entries for the office inspector', () => {
    const timeline = deriveRoleTimeline(
      [
        event(1, 'ADVISORY_RECEIVED'),
        event(2, 'ENGAGEMENT_ROUND_STARTED', { round: 1 }),
        event(3, 'TRUST_GATE_RESULT', { verdict: 'verified' }),
      ],
      'inc-42',
    );

    expect(timeline[roleActivityKey('threat-intel-digest')]?.length).toBe(1);
    expect(timeline[roleActivityKey('Blue Team')]?.[0]?.status).toBe('collaborating');
    expect(timeline[roleActivityKey('gatekeeper-reviewer')]?.[0]?.status).toBe('completed');
  });

  it('propagates targetId through deriveIncidentActivity and mergeIncidentActivities', () => {
    const derived = deriveIncidentActivity(
      [event(5, 'NODE_STARTED', { step: 'exploit' })],
      at(10),
      {
        incidentId: 'inc-fin',
        incidentTitle: 'Finledger Race',
        targetId: 't-finledger',
      },
    );

    expect(derived[roleActivityKey('Red Team')]).toEqual({
      status: 'working',
      label: 'Preparing exploit proof',
      stageRoom: 'red',
      preferredAnchorId: 'red-console-01',
      incidentId: 'inc-fin',
      incidentTitle: 'Finledger Race',
      targetId: 't-finledger',
    });

    const merged = mergeIncidentActivities([
      {
        [roleActivityKey('Red Team')]: {
          status: 'completed',
          label: 'Done on old target',
          targetId: 't-old',
        },
      },
      derived,
    ]);

    expect(merged[roleActivityKey('Red Team')]?.targetId).toBe('t-finledger');
    expect(merged[roleActivityKey('Red Team')]?.status).toBe('working');
  });

  it('groups activitiesByTarget cleanly per targetId without cross-target bleed', () => {
    const byTarget = groupIncidentActivitiesByTarget(
      [
        {
          meta: {
            incidentId: 'inc-1',
            incidentTitle: 'Finledger SQLi',
            incidentStatus: 'exploiting',
            targetId: 't-finledger',
            updatedAt: new Date(at(20)).toISOString(),
          },
          events: [event(12, 'NODE_STARTED', { step: 'exploit' })],
        },
        {
          meta: {
            incidentId: 'inc-2',
            incidentTitle: 'Finledger Gate Failure',
            incidentStatus: 'contained_remediating',
            targetId: 't-finledger',
            updatedAt: new Date(at(25)).toISOString(),
          },
          events: [event(22, 'ROLLOUT_ROLLED_BACK', { reason: 'p99 spike' })],
        },
        {
          meta: {
            incidentId: 'inc-3',
            incidentTitle: 'Minibank Redirect',
            incidentStatus: 'contained_remediating',
            targetId: 't-minibank',
            updatedAt: new Date(at(30)).toISOString(),
          },
          events: [event(28, 'ENGAGEMENT_ROUND_STARTED', { round: 2 })],
        },
      ],
      at(40),
    );

    expect(Object.keys(byTarget).sort()).toEqual(['t-finledger', 't-minibank']);

    expect(byTarget['t-finledger']?.[roleActivityKey('Red Team')]?.targetId).toBe('t-finledger');
    expect(byTarget['t-finledger']?.[roleActivityKey('Red Team')]?.status).toBe('working');
    expect(byTarget['t-finledger']?.[roleActivityKey('gatekeeper-reviewer')]?.status).toBe('error');
    expect(byTarget['t-finledger']?.[roleActivityKey('Blue Team')]).toBeUndefined();

    expect(byTarget['t-minibank']?.[roleActivityKey('Blue Team')]?.status).toBe('collaborating');
    expect(byTarget['t-minibank']?.[roleActivityKey('Blue Team')]?.targetId).toBe('t-minibank');
    expect(byTarget['t-minibank']?.[roleActivityKey('Red Team')]?.status).toBe('collaborating');
    expect(byTarget['t-minibank']?.[roleActivityKey('Red Team')]?.updatedAt).toBe(
      new Date(at(28)).toISOString(),
    );
    expect(byTarget['t-minibank']?.[roleActivityKey('gatekeeper-reviewer')]).toBeUndefined();
  });

  it('routes every stage of the response to the room of the team doing it', () => {
    const cases: Array<[string, string, string]> = [
      ['RUNTIME_DETECTION', 'anomaly-triage', 'intel'],
      ['INCIDENT_OPENED', 'Arbiter', 'arbiter'],
      ['THREAT_MODEL_READY', 'surface-mapper', 'red'],
      ['CONTAINMENT_ACTIVATED', 'containment-reviewer', 'blue'],
      ['REMEDIATION_PLAN_READY', 'Blue Team', 'blue'],
      ['ROLLOUT_STARTED', 'gatekeeper-reviewer', 'arbiter'],
      ['IMPACT_ORACLE_FROZEN', 'Arbiter', 'arbiter'],
      ['DRAFT_PR_CREATED', 'gatekeeper-reviewer', 'arbiter'],
    ];
    for (const [eventType, bucket, room] of cases) {
      const activity = deriveIncidentActivity([event(1, eventType)], at(5));
      expect(activity[roleActivityKey(bucket)]?.stageRoom, eventType).toBe(room);
    }
  });
});
