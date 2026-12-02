import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { CreateWarRoomMessage, WarRoomMessage } from './types';
import { str, num } from './eventValues';

export function projectRemediationMessage(
  event: IncidentStreamEvent,
  explicitRole: string | undefined,
  msg: CreateWarRoomMessage,
): WarRoomMessage | null {
  const payload = event.payload;
  switch (event.eventType) {
    case 'DEPENDENCY_UPGRADE_ATTEMPTED': {
      const applied = payload?.applied === true;
      const from = str(payload, 'fromVersion');
      const to = str(payload, 'toVersion');
      return msg(
        'Blue Team',
        applied ? 'success' : 'info',
        applied && from && to
          ? `Applied deterministic dependency upgrade ${from} -> ${to} (0 LLM tokens).`
          : 'Deterministic upgrade unavailable; entering Red <-> Blue patch engagement.',
        'summary',
      );
    }
    case 'ENGAGEMENT_ROUND_STARTED': {
      const round = num(payload, 'round') ?? 1;
      return msg('Blue Team', 'action', `Started remediation round ${round}.`, 'summary');
    }
    case 'REMEDIATION_PLAN_READY': {
      const strategy = str(payload, 'strategy') ?? 'code_mitigation';
      return msg('Blue Team', 'action', `Submitted remediation plan (${strategy}).`, 'summary');
    }
    case 'ROUND_BYPASSED': {
      const round = num(payload, 'round');
      return msg(
        'Red Team',
        'warn',
        `Bypassed candidate patch${round ? ` in round ${round}` : ''}; requesting stronger mitigation.`,
        'summary',
      );
    }
    case 'ROUND_HELD': {
      const round = num(payload, 'round');
      return msg(
        'Red Team',
        'success',
        `Candidate patch held against all public & adversarial variants${round ? ` (round ${round})` : ''}.`,
        'summary',
      );
    }
    case 'TRUST_GATE_RESULT': {
      const verdict = str(payload, 'verdict');
      return msg(
        'Arbiter',
        verdict === 'verified' ? 'success' : 'danger',
        verdict === 'verified'
          ? 'Patch verified: repo tests pass, arbiter-judge ruled fixed, diff integrity holds.'
          : 'Patch verification rejected the candidate patch.',
        'summary',
      );
    }
    default:
      return null;
  }
}
