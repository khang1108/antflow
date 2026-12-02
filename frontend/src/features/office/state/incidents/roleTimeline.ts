import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { OfficeActivityEntry, WorkerStatus } from '../../model/types';
import {
  roleActivityKey,
  resolveRoleTitle,
  agentNameOf,
  THINKING_LABELS,
} from './roles';
import { eventIso, payloadNumber, payloadString } from './eventValues';
import { PUBLISHER, CANARY_OWNER } from './constants';

/**
 * Builds per-role chronological activity entries from an incident's event stream
 * so the 3D Office Inspector displays real runtime history instead of an empty list.
 */
export function deriveRoleTimeline(
  events: readonly IncidentStreamEvent[],
  incidentId: string,
): Record<string, OfficeActivityEntry[]> {
  const byRole: Record<string, OfficeActivityEntry[]> = {};

  const push = (roleTitle: string, status: WorkerStatus, summary: string, event: IncidentStreamEvent) => {
    const key = roleActivityKey(roleTitle);
    const list = (byRole[key] ??= []);
    list.push({
      id: `${incidentId}:${event.sequenceNumber}:${event.eventType}:${roleTitle}`,
      timestamp: eventIso(event),
      workerId: key,
      workerName: roleTitle,
      status,
      summary,
      source: 'studio',
    });
  };

  for (const event of events) {
    const payload = event.payload;
    const roleTitle = resolveRoleTitle(payload);

    switch (event.eventType) {
      case 'ADVISORY_RECEIVED':
        push('threat-intel-digest', 'completed', 'Ingested advisory', event);
        break;
      case 'RUNTIME_DETECTION':
        push('anomaly-triage', 'working', 'Flagged anomalous gateway traffic cluster', event);
        break;
      case 'HUNT_COMPLETED': {
        const matches = payloadNumber(payload, 'matchCount');
        const status = payloadString(payload, 'status') ?? (matches > 0 ? 'hits_found' : 'clean');
        push(
          'anomaly-triage',
          'completed',
          `Historical hunt (${status}): ${matches} match(es)`,
          event,
        );
        break;
      }
      case 'EXPOSURE_ASSESSED':
        push('anomaly-triage', 'completed', 'Assessed lockfile exposure', event);
        break;
      case 'REACHABILITY_ASSESSED':
      case 'CODE_GRAPH_BUILT':
        push('surface-mapper', 'completed', 'Mapped reachability paths', event);
        break;
      case 'AGENT_THINKING_STARTED':
        if (roleTitle) {
          const round = payloadNumber(payload, 'round');
          const agent = agentNameOf(payload);
          const base = agent ?? THINKING_LABELS[roleTitle] ?? 'Thinking';
          push(
            roleTitle,
            round > 0 && (roleTitle === 'Red Team' || roleTitle === 'Blue Team')
              ? 'collaborating'
              : 'working',
            round > 0 ? `${base} (round ${round})` : base,
            event,
          );
        }
        break;
      case 'AGENT_ATTEMPT_TRACE':
        if (roleTitle) {
          const label = agentNameOf(payload) ?? payloadString(payload, 'role') ?? roleTitle;
          push(roleTitle, 'completed', `${label}: run recorded`, event);
        }
        break;
      case 'EXPLOIT_CONFIRMED':
        push('Red Team', 'completed', 'Confirmed exploitability in sandbox', event);
        break;
      case 'IMPACT_ORACLE_FROZEN':
        push('Arbiter', 'completed', 'Froze deterministic impact oracle', event);
        break;
      case 'DEPENDENCY_UPGRADE_ATTEMPTED':
        push(
          'Blue Team',
          payload?.applied === true ? 'completed' : 'working',
          payload?.applied === true ? 'Applied offline dependency upgrade' : 'Preparing manual patch',
          event,
        );
        break;
      case 'ENGAGEMENT_ROUND_STARTED': {
        const round = payloadNumber(payload, 'round');
        push('Blue Team', 'collaborating', `Started engagement round ${round}`, event);
        push('Red Team', 'collaborating', `Testing bypass variants (round ${round})`, event);
        break;
      }
      case 'ROUND_BYPASSED': {
        const round = payloadNumber(payload, 'round');
        push('Red Team', 'collaborating', `Bypassed candidate patch (round ${round})`, event);
        break;
      }
      case 'TRUST_GATE_RESULT': {
        const verified = payloadString(payload, 'verdict') === 'verified';
        push(
          'gatekeeper-reviewer',
          verified ? 'completed' : 'error',
          verified ? 'Patch verification passed (tests, judge fixed, integrity)' : 'Patch verification rejected the patch',
          event,
        );
        break;
      }
      case 'APPROVAL_REQUIRED':
        push(PUBLISHER, 'waiting', 'Waiting for human approval to publish Draft PR', event);
        break;
      case 'DRAFT_PR_AUTO_OPENED':
      case 'DRAFT_PR_CREATED':
        push(PUBLISHER, 'completed', 'Opened Draft PR on GitHub', event);
        break;
      case 'CONTAINMENT_ACTIVATED':
        push('containment-reviewer', 'completed', 'Gateway block activated after human approval', event);
        break;
      case 'CONTAINMENT_LIFTED':
        push('containment-reviewer', 'completed', 'Gateway block lifted', event);
        break;
      case 'CONTAINMENT_EXPIRED':
        push('containment-reviewer', 'completed', 'Gateway block expired', event);
        break;
      case 'ROLLOUT_STARTED':
        push(CANARY_OWNER, 'working', 'Started staging canary', event);
        break;
      case 'ROLLOUT_STEP_PASSED':
        push(CANARY_OWNER, 'working', `Canary step ${payloadNumber(payload, 'weightPct')}% passed`, event);
        break;
      case 'ROLLOUT_PASSED':
        push(CANARY_OWNER, 'completed', 'Staging canary passed; evidence goes on the Draft PR', event);
        break;
      case 'ROLLOUT_ROLLED_BACK':
        push(CANARY_OWNER, 'error', `Canary rolled back: ${payloadString(payload, 'reason') ?? 'signal violated'}`, event);
        break;
      case 'AUDIT_FAILED': {
        const stage = payloadString(payload, 'stage');
        const reason = payloadString(payload, 'reason') ?? 'Step failed';
        push(stage === 'publish' ? PUBLISHER : (roleTitle ?? 'Arbiter'), 'error', reason, event);
        break;
      }
    }
  }

  for (const key of Object.keys(byRole)) {
    byRole[key] = byRole[key]!.reverse().slice(0, 12);
  }
  return byRole;
}
