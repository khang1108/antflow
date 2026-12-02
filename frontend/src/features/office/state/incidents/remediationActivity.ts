import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { SetActive, SetOutcome, ClearActive } from './types';
import { payloadString, payloadNumber } from './eventValues';

export function applyRemediationActivity(
  event: IncidentStreamEvent,
  atMs: number,
  setActive: SetActive,
  setOutcome: SetOutcome,
  clearActive: ClearActive,
): boolean {
  const payload = event.payload;
  switch (event.eventType) {
    case 'DEPENDENCY_UPGRADE_ATTEMPTED': {
      const from = payloadString(payload, 'fromVersion');
      const to = payloadString(payload, 'toVersion');
      if (payload?.applied === true) {
        setOutcome(
          'Blue Team',
          'completed',
          from && to ? `Upgraded ${from} → ${to}` : 'Dependency upgraded',
          atMs,
          'blue',
        );
      } else {
        setActive(
          'Blue Team',
          'working',
          'Upgrade not possible; preparing a patch',
          atMs,
          'blue',
        );
      }
      return true;
    }
    case 'ENGAGEMENT_ROUND_STARTED': {
      const round = payloadNumber(payload, 'round');
      const suffix = round > 0 ? ` (round ${round})` : '';
      setActive(
        'Blue Team',
        'collaborating',
        `Patching${suffix}`,
        atMs,
        'blue',
        'blue-seat-01',
      );
      setActive(
        'Red Team',
        'collaborating',
        `Testing bypasses${suffix}`,
        atMs,
        'red',
        'red-console-01',
      );
      setActive(
        'Arbiter',
        'meeting',
        `Adjudicating round${suffix}`,
        atMs,
        'arbiter',
        'arbiter-holo-01',
      );
      return true;
    }
    case 'REMEDIATION_PLAN_READY':
    case 'PATCH_GENERATED':
      setActive(
        'Blue Team',
        'working',
        'Applying remediation plan',
        atMs,
        'blue',
      );
      return true;
    case 'ROUND_BYPASSED': {
      const round = payloadNumber(payload, 'round');
      const suffix = round > 0 ? ` (round ${round})` : '';
      setActive(
        'Red Team',
        'collaborating',
        `Bypassed candidate patch${suffix}`,
        atMs,
        'red',
        'red-console-01',
      );
      setActive(
        'Blue Team',
        'collaborating',
        `Hardening patch${suffix}`,
        atMs,
        'blue',
        'blue-seat-01',
      );
      return true;
    }
    case 'TRUST_GATE_RESULT':
      clearActive('Blue Team');
      clearActive('Red Team');
      clearActive('Arbiter');
      if (payloadString(payload, 'verdict') === 'verified') {
        setOutcome(
          'gatekeeper-reviewer',
          'completed',
          'Patch verification passed',
          atMs,
          'arbiter',
          undefined,
          'arbiter-vault-01',
        );
      } else {
        setOutcome(
          'gatekeeper-reviewer',
          'error',
          'Verification rejected the patch',
          atMs,
          'arbiter',
          undefined,
          'arbiter-vault-01',
        );
      }
      return true;
  }
  return false;
}
