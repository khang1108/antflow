import { describe, expect, it } from 'vitest';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { buildWarRoomMessages, groupWarRoomMessages } from './warRoomChat';

const T0 = Date.parse('2026-11-25T10:00:00.000Z');

function ev(seq: number, eventType: string, payload: Record<string, unknown> = {}): IncidentStreamEvent {
  return {
    sequenceNumber: seq,
    eventType,
    payload,
    occurredAt: new Date(T0 + seq * 1000).toISOString(),
  };
}

describe('buildWarRoomMessages (Spec §6.9 One-Way Projection)', () => {
  it('projects P1-P4 events chronologically with role badges and deep-link tabs', () => {
    const messages = buildWarRoomMessages(
      {
        'inc-1': [
          ev(1, 'INCIDENT_OPENED', { source: 'runtime', targetId: 'minibank-mobile' }),
          ev(2, 'RUNTIME_DETECTION', { kind: 'invariant_violation', path: '/me/limits', eventCount: 6 }),
          ev(3, 'EXPLOIT_CONFIRMED', { attempts: 2 }),
          ev(4, 'CONTAINMENT_ACTIVATED'),
          ev(5, 'HUNT_COMPLETED', { matchCount: 320, seenBeforeDisclosure: true }),
          ev(6, 'ROUND_BYPASSED', { round: 1 }),
          ev(7, 'ROUND_HELD', { round: 2 }),
          ev(8, 'TRUST_GATE_RESULT', { verdict: 'verified' }),
          ev(9, 'CHANGE_CLASSIFIED', { changeClass: 'stateless', autonomyLevel: 2 }),
        ],
      },
      { 'inc-1': { incidentId: 'inc-1', incidentTitle: 'Runtime prototype pollution' } },
    );

    expect(messages.map((m) => [m.roleTitle, m.eventType, m.deepLinkTab])).toEqual([
      ['Triage & Hunt Analyst', 'INCIDENT_OPENED', 'summary'],
      ['Triage & Hunt Analyst', 'RUNTIME_DETECTION', 'summary'],
      ['Red Team Operator', 'EXPLOIT_CONFIRMED', 'evidence'],
      ['Containment Officer', 'CONTAINMENT_ACTIVATED', 'shield'],
      ['Triage & Hunt Analyst', 'HUNT_COMPLETED', 'summary'],
      ['Red Team Operator', 'ROUND_BYPASSED', 'summary'],
      ['Red Team Operator', 'ROUND_HELD', 'summary'],
      ['Arbiter', 'TRUST_GATE_RESULT', 'summary'],
      ['Security Gatekeeper', 'CHANGE_CLASSIFIED', 'summary'],
    ]);
    expect(messages[4]?.text).toContain('320 match(es)');
    expect(messages[4]?.text).toContain('prior to disclosure');
  });

  it('filters by incidentId and roleTitle across multiple incidents', () => {
    const events = {
      'inc-1': [ev(1, 'EXPLOIT_CONFIRMED'), ev(2, 'TRUST_GATE_RESULT', { verdict: 'verified' })],
      'inc-2': [ev(3, 'ROUND_BYPASSED', { round: 1 })],
    };
    const meta = {
      'inc-1': { incidentId: 'inc-1', incidentTitle: 'CVE-1' },
      'inc-2': { incidentId: 'inc-2', incidentTitle: 'Audit-2' },
    };

    const redOnly = buildWarRoomMessages(events, meta, { roleTitle: 'Red Team Operator' });
    expect(redOnly.map((m) => m.incidentId)).toEqual(['inc-1', 'inc-2']);

    const inc2Only = buildWarRoomMessages(events, meta, { incidentId: 'inc-2' });
    expect(inc2Only.map((m) => m.eventType)).toEqual(['ROUND_BYPASSED']);
  });

  it('groups consecutive same-sender messages into Telegram runs and deduplicates same-incident quotes', () => {
    const messages = buildWarRoomMessages(
      {
        'inc-1': [
          ev(1, 'INCIDENT_OPENED', { source: 'cve', targetId: 'minibank-mobile' }),
          ev(2, 'ADVISORY_RECEIVED', { advisoryId: 'GHSA-jf85-cpcp-j695' }),
          ev(3, 'EXPOSURE_ASSESSED', { affected: false }),
        ],
        'inc-2': [
          ev(4, 'EXPOSURE_ASSESSED', { affected: true }),
        ],
      },
      {
        'inc-1': { incidentId: 'inc-1', incidentTitle: 'CVE minibank-mobile' },
        'inc-2': { incidentId: 'inc-2', incidentTitle: 'CVE finledger-pay' },
      },
    );

    const sections = groupWarRoomMessages(messages, '2026-11-25T12:00:00.000Z');
    expect(sections).toHaveLength(1);
    expect(sections[0]?.dayLabel).toBe('Today');

    const items = sections[0]!.items;
    expect(items).toHaveLength(4);

    // First two are both Threat Intel Analyst on inc-1 -> 1 run, quote shown only on first
    expect(items[0]).toMatchObject({
      isFirstInRun: true,
      isLastInRun: false,
      showIncidentQuote: true,
    });
    expect(items[1]).toMatchObject({
      isFirstInRun: false,
      isLastInRun: true,
      showIncidentQuote: false,
    });

    // Next two are both Triage & Hunt Analyst across inc-1 -> inc-2 -> 1 run, quote re-shown when incident changes
    expect(items[2]).toMatchObject({
      isFirstInRun: true,
      isLastInRun: false,
      showIncidentQuote: true,
    });
    expect(items[3]).toMatchObject({
      isFirstInRun: false,
      isLastInRun: true,
      showIncidentQuote: true,
    });
  });
});
