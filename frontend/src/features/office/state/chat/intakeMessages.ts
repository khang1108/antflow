import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { CreateWarRoomMessage, WarRoomMessage } from './types';
import { str, num } from './eventValues';

export function projectIntakeMessage(
  event: IncidentStreamEvent,
  explicitRole: string | undefined,
  msg: CreateWarRoomMessage,
): WarRoomMessage | null {
  const payload = event.payload;
  switch (event.eventType) {
    case 'INCIDENT_OPENED': {
      const source = str(payload, 'source')?.toUpperCase() ?? 'SIGNAL';
      const targetId = str(payload, 'targetId') ?? 'target';
      const role = source === 'CVE' ? 'threat-intel-digest' : 'anomaly-triage';
      return msg(role, 'info', `Opened ${source} incident on ${targetId}.`, 'summary');
    }
    case 'ADVISORY_RECEIVED': {
      const advisoryId = str(payload, 'advisoryId') ?? 'advisory';
      return msg('threat-intel-digest', 'info', `Ingested advisory ${advisoryId} for exposure assessment.`, 'summary');
    }
    case 'RUNTIME_DETECTION': {
      const kind = str(payload, 'kind') ?? 'anomaly';
      const path = str(payload, 'path') ?? '/';
      const count = num(payload, 'eventCount');
      return msg(
        'anomaly-triage',
        'warn',
        `Detected runtime ${kind} on ${path}${count ? ` (${count} events)` : ''}; attached to open incident.`,
        'summary',
      );
    }
    case 'EXPOSURE_ASSESSED': {
      const affected = payload?.affected === true || str(payload, 'outcome') === 'affected';
      return msg(
        'anomaly-triage',
        affected ? 'warn' : 'info',
        affected ? 'Confirmed lockfile exposure; handing off to reachability mapping.' : 'Target version is not affected.',
        'summary',
      );
    }
    case 'REACHABILITY_ASSESSED':
    case 'CODE_GRAPH_BUILT': {
      const paths = num(payload, 'reachableCount');
      return msg(
        'surface-mapper',
        'action',
        paths !== undefined
          ? `Mapped ${paths} reachable path(s) in the code graph.`
          : 'Completed reachability & code-graph analysis.',
        'evidence',
      );
    }
    case 'AGENT_THINKING_STARTED': {
      if (!explicitRole) return null;
      const round = num(payload, 'round');
      const phase = str(payload, 'phase') ?? 'analyzing';
      return msg(
        explicitRole,
        'action',
        round && round > 0 ? `Starting ${phase} (round ${round}).` : `Starting ${phase}.`,
        'trace',
      );
    }
    case 'EXPLOIT_CONFIRMED': {
      const attempts = num(payload, 'attempts');
      return msg(
        'Red Team',
        'danger',
        `Confirmed exploit in isolated --network=none sandbox${attempts ? ` after ${attempts} attempt(s)` : ''}.`,
        'evidence',
      );
    }
    case 'IMPACT_ORACLE_FROZEN':
      return msg('Arbiter', 'info', 'Froze deterministic impact oracle (clean=false -> exploited=true).', 'evidence');
    case 'CONTAINMENT_ACTIVATED':
      return msg('containment-reviewer', 'success', 'Gateway block rule activated after human approval.', 'shield');
    case 'CONTAINMENT_LIFTED':
      return msg('containment-reviewer', 'info', 'Gateway block rule lifted by org_admin.', 'shield');
    case 'CONTAINMENT_EXPIRED':
      return msg('containment-reviewer', 'warn', 'Gateway block rule expired and detached from proxy.', 'shield');
    case 'HUNT_COMPLETED': {
      const matches = num(payload, 'matchCount') ?? 0;
      const before = payload?.seenBeforeDisclosure === true;
      return msg(
        'anomaly-triage',
        matches > 0 ? 'warn' : 'success',
        `Historical traffic hunt finished: ${matches} match(es)${before ? ' (observed prior to disclosure)' : ''}.`,
        'summary',
      );
    }
    default:
      return null;
  }
}
