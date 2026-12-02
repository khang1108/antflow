import { it, expect, describe } from 'vitest';
import { deriveRoleTimeline, roleActivityKey, deriveIncidentActivity } from '../incidentActivity';
import { event, at } from './testFixtures';

describe('deriveIncidentActivity', () => {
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
