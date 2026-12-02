import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { SetActive, SetOutcome } from './types';
import { CANARY_OWNER } from './constants';
import { payloadNumber, payloadString } from './eventValues';

export function applyProtectionActivity(
  event: IncidentStreamEvent,
  atMs: number,
  setActive: SetActive,
  setOutcome: SetOutcome,
): boolean {
  const payload = event.payload;
  switch (event.eventType) {
    case 'CONTAINMENT_ACTIVATED':
    case 'DETECTION_RULE_CREATED':
      setOutcome(
        'containment-reviewer',
        'completed',
        'Gateway block active (human-approved)',
        atMs,
        'blue',
      );
      return true;
    case 'CONTAINMENT_LIFTED':
    case 'CONTAINMENT_EXPIRED':
      setOutcome(
        'containment-reviewer',
        'completed',
        event.eventType === 'CONTAINMENT_LIFTED'
          ? 'Gateway block lifted'
          : 'Gateway block expired',
        atMs,
        'blue',
      );
      return true;
    case 'ROLLOUT_STARTED':
      setActive(
        CANARY_OWNER,
        'working',
        'Running staging canary',
        atMs,
        'arbiter',
      );
      return true;
    case 'ROLLOUT_STEP_PASSED': {
      const weight = payloadNumber(payload, 'weightPct');
      setActive(
        CANARY_OWNER,
        'working',
        weight > 0 ? `Canary step ${weight}% passed` : 'Canary step passed',
        atMs,
        'arbiter',
      );
      return true;
    }
    case 'ROLLOUT_PASSED':
      setOutcome(
        CANARY_OWNER,
        'completed',
        'Staging canary passed',
        atMs,
        'arbiter',
      );
      return true;
    case 'ROLLOUT_ROLLED_BACK':
      setOutcome(
        CANARY_OWNER,
        'error',
        'Canary rolled back',
        atMs,
        'arbiter',
        payloadString(payload, 'reason') ?? 'A canary signal was violated',
      );
      return true;
  }
  return false;
}
