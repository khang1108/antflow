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
  it('maps agent events to the worker that owns them through the event workerId', () => {
    const workerRoles = new Map([['persistent-red-worker', 'Red Team Operator']]);
    const start = event(1, 'AGENT_THINKING_STARTED', { role: 'authz-prober', workerId: 'persistent-red-worker' });
    const started = deriveIncidentActivity([start], at(2), undefined, workerRoles);
    expect(started[roleActivityKey('Red Team Operator')]).toMatchObject({ status: 'working', label: 'authz-prober' });
    const trace = event(3, 'AGENT_ATTEMPT_TRACE', { role: 'authz-prober', workerId: 'persistent-red-worker' });
    const ended = deriveIncidentActivity([start, trace], at(4), undefined, workerRoles);
    expect(ended[roleActivityKey('Red Team Operator')]).toMatchObject({ status: 'completed', label: 'authz-prober: run recorded' });
    expect(ended['authz-prober']).toBeUndefined();
    expect(deriveRoleTimeline([trace], 'incident-1', workerRoles)[roleActivityKey('Red Team Operator')]).toEqual([expect.objectContaining({ summary: 'authz-prober: run recorded' })]);
    // No known worker: the event is not attributed to anyone.
    expect(deriveIncidentActivity([event(3, 'AGENT_ATTEMPT_TRACE', { role: 'unknown-agent', workerId: 'w_unknown' })], at(4), undefined, workerRoles)).toEqual({});
  });
  it('shows the Arbiter replaying in the sandbox even though no LLM is thinking', () => {
    expect(deriveIncidentActivity(run, at(40))).toEqual({
      [roleActivityKey('Arbiter')]: {
        status: 'working',
        label: 'Replaying the exploit in the sandbox',
        stageRoom: 'docker_station',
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

    expect(activity[roleActivityKey('Security Gatekeeper')]).toEqual({
      status: 'error',
      label: 'Draft PR blocked',
      stageRoom: 'approval_hub',
      preferredAnchorId: 'approval-sign-01',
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

  it('moves Red and Blue into collaborating status concurrently during engagement rounds', () => {
    const events = [event(1, 'ENGAGEMENT_ROUND_STARTED', { round: 1 })];
    const activity = deriveIncidentActivity(events, at(10));

    expect(activity[roleActivityKey('Blue Team Engineer')]).toEqual({
      status: 'collaborating',
      label: 'Patching (round 1)',
      stageRoom: 'duel_arena',
      preferredAnchorId: 'arena-blue-duelist',
    });
    expect(activity[roleActivityKey('Red Team Operator')]).toEqual({
      status: 'collaborating',
      label: 'Testing bypasses (round 1)',
      stageRoom: 'duel_arena',
      preferredAnchorId: 'arena-red-duelist',
    });
    expect(activity[roleActivityKey('Arbiter')]).toEqual({
      status: 'meeting',
      label: 'Adjudicating round (round 1)',
      stageRoom: 'duel_arena',
      preferredAnchorId: 'arena-referee-arbiter',
    });
  });

  it('activates Triage and Recon roles on intake and reachability events', () => {
    const triageActivity = deriveIncidentActivity(
      [event(1, 'ADVISORY_RECEIVED'), event(2, 'EXPOSURE_ASSESSED', { affected: true })],
      at(5),
    );
    expect(triageActivity[roleActivityKey('Threat Intel Analyst')]?.stageRoom).toBe('radar_tower');
    expect(triageActivity[roleActivityKey('Triage & Hunt Analyst')]?.status).toBe('meeting');
    expect(triageActivity[roleActivityKey('Triage & Hunt Analyst')]?.stageRoom).toBe('briefing_room');

    const reconActivity = deriveIncidentActivity(
      [
        event(1, 'ADVISORY_RECEIVED'),
        event(2, 'EXPOSURE_ASSESSED', { affected: true }),
        event(4, 'REACHABILITY_ASSESSED'),
      ],
      at(6),
    );
    expect(reconActivity[roleActivityKey('Recon & Threat Modeler')]?.status).toBe('completed');
    expect(reconActivity[roleActivityKey('Recon & Threat Modeler')]?.stageRoom).toBe('knowledge_lab');
    expect(reconActivity[roleActivityKey('Triage & Hunt Analyst')]).toBeUndefined();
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

    expect(activity[roleActivityKey('Security Gatekeeper')]).toEqual({
      status: 'waiting',
      label: 'Awaiting human approval for Draft PR',
      stageRoom: 'approval_hub',
      preferredAnchorId: 'approval-sign-01',
      incidentId: 'inc-1',
      incidentTitle: 'Prototype Pollution in lodash',
    });
  });

  it('preserves higher-priority active states when merging multiple incidents', () => {
    const merged = mergeIncidentActivities([
      {
        [roleActivityKey('Red Team Operator')]: { status: 'working', label: 'Proving exploitability' },
      },
      {
        [roleActivityKey('Red Team Operator')]: { status: 'completed', label: 'Exploit confirmed' },
      },
    ]);

    expect(merged[roleActivityKey('Red Team Operator')]?.status).toBe('working');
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

    expect(timeline[roleActivityKey('Threat Intel Analyst')]?.length).toBe(1);
    expect(timeline[roleActivityKey('Blue Team Engineer')]?.[0]?.status).toBe('collaborating');
    expect(timeline[roleActivityKey('Security Gatekeeper')]?.[0]?.status).toBe('completed');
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

    expect(derived[roleActivityKey('Red Team Operator')]).toEqual({
      status: 'working',
      label: 'Preparing exploit proof',
      stageRoom: 'docker_station',
      incidentId: 'inc-fin',
      incidentTitle: 'Finledger Race',
      targetId: 't-finledger',
    });

    const merged = mergeIncidentActivities([
      {
        [roleActivityKey('Red Team Operator')]: {
          status: 'completed',
          label: 'Done on old target',
          targetId: 't-old',
        },
      },
      derived,
    ]);

    expect(merged[roleActivityKey('Red Team Operator')]?.targetId).toBe('t-finledger');
    expect(merged[roleActivityKey('Red Team Operator')]?.status).toBe('working');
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

    expect(byTarget['t-finledger']?.[roleActivityKey('Red Team Operator')]?.targetId).toBe('t-finledger');
    expect(byTarget['t-finledger']?.[roleActivityKey('Red Team Operator')]?.status).toBe('working');
    expect(byTarget['t-finledger']?.[roleActivityKey('Security Gatekeeper')]?.status).toBe('error');
    expect(byTarget['t-finledger']?.[roleActivityKey('Blue Team Engineer')]).toBeUndefined();

    expect(byTarget['t-minibank']?.[roleActivityKey('Blue Team Engineer')]?.status).toBe('collaborating');
    expect(byTarget['t-minibank']?.[roleActivityKey('Blue Team Engineer')]?.targetId).toBe('t-minibank');
    expect(byTarget['t-minibank']?.[roleActivityKey('Red Team Operator')]?.status).toBe('collaborating');
    expect(byTarget['t-minibank']?.[roleActivityKey('Red Team Operator')]?.updatedAt).toBe(
      new Date(at(28)).toISOString(),
    );
    expect(byTarget['t-minibank']?.[roleActivityKey('Security Gatekeeper')]).toBeUndefined();
  });

  it('routes events across all 8 workflow stage rooms cleanly', () => {
    const radar = deriveIncidentActivity([event(1, 'RUNTIME_DETECTION')], at(5));
    expect(radar[roleActivityKey('Triage & Hunt Analyst')]?.stageRoom).toBe('radar_tower');

    const briefing = deriveIncidentActivity([event(1, 'INCIDENT_OPENED')], at(5));
    expect(briefing[roleActivityKey('Arbiter')]?.stageRoom).toBe('briefing_room');
    expect(briefing[roleActivityKey('Arbiter')]?.preferredAnchorId).toBe('briefing-lead-01');

    const knowledge = deriveIncidentActivity([event(1, 'THREAT_MODEL_READY')], at(5));
    expect(knowledge[roleActivityKey('Recon & Threat Modeler')]?.stageRoom).toBe('knowledge_lab');

    const shield = deriveIncidentActivity([event(1, 'CONTAINMENT_ACTIVATED')], at(5));
    expect(shield[roleActivityKey('Containment Officer')]?.stageRoom).toBe('shield_post');

    const coding = deriveIncidentActivity([event(1, 'REMEDIATION_PLAN_READY')], at(5));
    expect(coding[roleActivityKey('Blue Team Engineer')]?.stageRoom).toBe('coding_bay');

    const docker = deriveIncidentActivity([event(1, 'ROLLOUT_STARTED')], at(5));
    expect(docker[roleActivityKey('Security Gatekeeper')]?.stageRoom).toBe('docker_station');

    const arenaOracle = deriveIncidentActivity([event(1, 'IMPACT_ORACLE_FROZEN')], at(5));
    expect(arenaOracle[roleActivityKey('Arbiter')]?.stageRoom).toBe('duel_arena');
    expect(arenaOracle[roleActivityKey('Arbiter')]?.preferredAnchorId).toBe('arena-referee-arbiter');

    const approval = deriveIncidentActivity([event(1, 'DRAFT_PR_CREATED')], at(5));
    expect(approval[roleActivityKey('Security Gatekeeper')]?.stageRoom).toBe('approval_hub');
    expect(approval[roleActivityKey('Security Gatekeeper')]?.preferredAnchorId).toBe('approval-launch-01');
  });
});
