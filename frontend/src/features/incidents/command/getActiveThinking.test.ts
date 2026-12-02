import { describe, expect, it } from 'vitest';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { getActiveThinking } from './getActiveThinking';
import { THINKING_TTL_MS } from './incidentCommandState';

const now = Date.parse('2026-12-02T12:00:00.000Z');

function event(
  eventType: string,
  payload: Record<string, unknown> = {},
  occurredAt = new Date(now).toISOString(),
): IncidentStreamEvent {
  return { sequenceNumber: 1, eventType, payload, occurredAt };
}

describe('getActiveThinking', () => {
  it('returns no active thinking for unrelated events', () => {
    expect(getActiveThinking([event('COST_RECORDED')], now).activeThinking).toBeNull();
  });

  it('keeps role, finding and round identities separate until their matching finish', () => {
    const events = [
      event('AGENT_THINKING_STARTED', { role: 'red', findingKey: 'a', round: 1 }),
      event('AGENT_THINKING_STARTED', { role: 'blue', findingKey: 'b', round: 2 }),
      event('AGENT_THINKING_FINISHED', { role: 'red', findingKey: 'a', round: 1 }),
    ];
    expect(getActiveThinking(events, now).activeThinking).toEqual({ role: 'blue', round: 2 });
    events.push(event('AGENT_THINKING_FINISHED', { role: 'blue', findingKey: 'b', round: 2 }));
    expect(getActiveThinking(events, now).activeThinking).toBeNull();
  });

  it('preserves the exact TTL boundary', () => {
    const started = (age: number) => event(
      'AGENT_THINKING_STARTED',
      { role: 'red' },
      new Date(now - age).toISOString(),
    );
    expect(getActiveThinking([started(THINKING_TTL_MS)], now).activeThinking?.role).toBe('red');
    expect(getActiveThinking([started(THINKING_TTL_MS + 1)], now).activeThinking).toBeNull();
  });

  it('retains the fallback role and existing unknown-timestamp handling', () => {
    expect(getActiveThinking([event('AGENT_THINKING_STARTED', {}, 'invalid')], now).activeThinking)
      .toEqual({ role: 'agent', round: undefined });
  });
});
