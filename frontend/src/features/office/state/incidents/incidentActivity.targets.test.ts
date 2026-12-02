import { it, expect, describe } from 'vitest';
import {
  deriveIncidentActivity,
  roleActivityKey,
  mergeIncidentActivities,
  groupIncidentActivitiesByTarget,
} from '../incidentActivity';
import { event, at } from './testFixtures';

describe('deriveIncidentActivity', () => {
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
});
