import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { SetActive, SetOutcome, ClearActive } from './types';
import { payloadNumber, payloadString } from './eventValues';
import { agentNameOf, THINKING_LABELS, defaultStageRoomForRole } from './roles';

export function applyAgentExecutionActivity(
  event: IncidentStreamEvent,
  atMs: number,
  roleTitle: string | undefined,
  setActive: SetActive,
  setOutcome: SetOutcome,
  clearActive: ClearActive,
): boolean {
  const payload = event.payload;
  switch (event.eventType) {
    case 'AGENT_THINKING_STARTED':
      if (roleTitle) {
        const round = payloadNumber(payload, 'round');
        const agent = agentNameOf(payload);
        const base = agent ?? THINKING_LABELS[roleTitle] ?? 'Thinking';
        const label = round > 0 ? `${base} (round ${round})` : base;
        const room = defaultStageRoomForRole(roleTitle);
        if (round > 0 && (roleTitle === 'Red Team' || roleTitle === 'Blue Team')) {
          setActive(roleTitle, 'collaborating', label, atMs, room);
        } else {
          setActive(roleTitle, 'working', label, atMs, room);
        }
      }
      return true;
    case 'AGENT_THINKING_FINISHED':
      if (roleTitle) clearActive(roleTitle);
      return true;
    case 'AGENT_ATTEMPT_TRACE':
      if (roleTitle) {
        const agentLabel = agentNameOf(payload) ?? payloadString(payload, 'role') ?? roleTitle;
        setOutcome(roleTitle, 'completed', `${agentLabel}: run recorded`, atMs, defaultStageRoomForRole(roleTitle));
      }
      return true;
    case 'TOOL_CALL_EXECUTED': {
      const toolName = payloadString(payload, 'toolName');
      if (roleTitle && (toolName === 'run_in_sandbox' || toolName === 'sandbox_http_probe')) {
        setActive(roleTitle, 'working', `Running ${toolName}`, atMs, defaultStageRoomForRole(roleTitle));
      }
      return true;
    }
    case 'COST_RECORDED':
      if (roleTitle && payloadNumber(payload, 'sandboxRuns') > 0) {
        const label =
          roleTitle === 'Arbiter'
            ? 'Replaying the exploit in the sandbox'
            : roleTitle === 'gatekeeper-reviewer'
              ? 'Running verification gates'
              : 'Running in the sandbox';
        setActive(roleTitle, 'working', label, atMs, defaultStageRoomForRole(roleTitle));
      }
      return true;
    case 'EXPLOIT_CONFIRMED':
      setOutcome(
        'Red Team',
        'completed',
        'Exploit confirmed',
        atMs,
        'red',
      );
      clearActive();
      return true;
    case 'IMPACT_ORACLE_FROZEN':
    case 'DUAL_ORACLE_RESULT':
      setOutcome(
        'Arbiter',
        'completed',
        event.eventType === 'IMPACT_ORACLE_FROZEN'
          ? 'Impact oracle frozen'
          : 'Dual oracle verdict recorded',
        atMs,
        'arbiter',
        undefined,
        'arbiter-holo-01',
      );
      return true;
  }
  return false;
}
