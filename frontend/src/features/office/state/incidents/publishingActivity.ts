import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { SetActive, SetOutcome, ClearActive } from './types';
import { PUBLISHER } from './constants';

export function applyPublishingActivity(
  event: IncidentStreamEvent,
  atMs: number,
  setActive: SetActive,
  setOutcome: SetOutcome,
  clearActive: ClearActive,
): boolean {
  switch (event.eventType) {
    case 'ROUND_HELD':
      clearActive('Blue Team');
      clearActive('Red Team');
      clearActive('Arbiter');
      setActive(
        PUBLISHER,
        'working',
        'Opening the draft PR',
        atMs,
        'arbiter',
        'arbiter-vault-01',
      );
      return true;
    case 'CHANGE_CLASSIFIED':
      setActive(
        PUBLISHER,
        'working',
        'Classifying change autonomy',
        atMs,
        'arbiter',
        'arbiter-vault-01',
      );
      return true;
    case 'APPROVAL_REQUIRED':
      clearActive(PUBLISHER);
      setActive(
        PUBLISHER,
        'waiting',
        'Awaiting human approval for Draft PR',
        atMs,
        'arbiter',
        'arbiter-vault-01',
      );
      return true;
    case 'DRAFT_PR_AUTO_OPENED':
    case 'DRAFT_PR_CREATED':
    case 'PR_MERGED':
    case 'INCIDENT_RESOLVED':
      setOutcome(
        PUBLISHER,
        'completed',
        event.eventType === 'PR_MERGED' || event.eventType === 'INCIDENT_RESOLVED'
          ? 'Fix merged & resolved'
          : 'Draft PR opened',
        atMs,
        'arbiter',
        undefined,
        'arbiter-vault-01',
      );
      return true;
  }
  return false;
}
