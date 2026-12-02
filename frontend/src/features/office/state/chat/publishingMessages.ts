import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { CreateWarRoomMessage, WarRoomMessage } from './types';
import { str, num } from './eventValues';

export function projectPublishingMessage(
  event: IncidentStreamEvent,
  explicitRole: string | undefined,
  msg: CreateWarRoomMessage,
): WarRoomMessage | null {
  const payload = event.payload;
  switch (event.eventType) {
    case 'CHANGE_CLASSIFIED': {
      const cls = str(payload, 'changeClass') ?? 'stateful';
      const level = num(payload, 'autonomyLevel');
      return msg(
        'gatekeeper-reviewer',
        'info',
        `Classified patch as ${cls}${level ? ` -> Autonomy Level ${level}` : ''}.`,
        'summary',
      );
    }
    case 'APPROVAL_REQUIRED':
      return msg('gatekeeper-reviewer', 'warn', 'Draft PR queued for human approval.', 'summary');
    case 'ROLLOUT_STARTED':
      return msg('gatekeeper-reviewer', 'action', 'Started staging canary rollout behind Shield Gateway.', 'shield');
    case 'ROLLOUT_STEP_PASSED': {
      const pct = num(payload, 'weightPct');
      return msg('gatekeeper-reviewer', 'info', `Staging canary step${pct ? ` ${pct}%` : ''} passed health thresholds.`, 'shield');
    }
    case 'ROLLOUT_PASSED':
      return msg('gatekeeper-reviewer', 'success', 'Staging canary passed 100%; attaching evidence to Draft PR.', 'shield');
    case 'ROLLOUT_ROLLED_BACK': {
      const reason = str(payload, 'reason') ?? 'canary threshold violated';
      return msg('gatekeeper-reviewer', 'danger', `Canary rolled back to stable (${reason}). Containment remains active.`, 'shield');
    }
    case 'DRAFT_PR_AUTO_OPENED':
    case 'DRAFT_PR_CREATED':
      return msg('gatekeeper-reviewer', 'success', 'Opened GitHub Draft PR for human review & merge.', 'summary');
    case 'INCIDENT_ESCALATED':
      return msg('gatekeeper-reviewer', 'warn', 'Escalated incident to accountable human.', 'summary');
    case 'INCIDENT_RESOLVED':
      return msg('gatekeeper-reviewer', 'success', 'Incident marked resolved after human action.', 'summary');
    case 'AUDIT_FAILED': {
      const reason = str(payload, 'reason') ?? 'Pipeline step failed';
      return msg(explicitRole ?? 'Arbiter', 'danger', reason, 'summary');
    }
    default:
      return null;
  }
}
