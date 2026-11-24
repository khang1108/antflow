import { describe, expect, it } from 'vitest';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { nextPublishBlock, type PublishBlock } from './publishBlock';

const ev = (sequenceNumber: number, eventType: string, payload: Record<string, unknown> = {}): IncidentStreamEvent => ({
  sequenceNumber,
  eventType,
  payload,
});
const fold = (events: IncidentStreamEvent[]) =>
  events.reduce<PublishBlock | null>((state, event) => nextPublishBlock(state, event), null);

describe('nextPublishBlock', () => {
  it('reports a publish failure and keeps it through unrelated events', () => {
    expect(
      fold([
        ev(1, 'ROUND_HELD'),
        ev(2, 'AUDIT_FAILED', { stage: 'publish', reason: 'Registered GitHub target is not connected' }),
        ev(3, 'COST_RECORDED'),
      ]),
    ).toEqual({ reason: 'Registered GitHub target is not connected', occurredAt: undefined });
  });

  it('ignores non-publish failures and clears once a Draft PR or approval follows', () => {
    expect(fold([ev(1, 'AUDIT_FAILED', { stage: 'exploit', reason: 'x' })])).toBeNull();
    for (const unblock of ['DRAFT_PR_AUTO_OPENED', 'APPROVAL_REQUIRED']) {
      expect(fold([ev(1, 'AUDIT_FAILED', { stage: 'publish', reason: 'x' }), ev(2, unblock)])).toBeNull();
    }
  });
});
