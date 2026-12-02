import { payloadString } from './eventValues';
import type { StageRoomId } from '../../model/types';

/** Backend agent names and role slugs -> War Room / Office display role titles. */
export const ROLE_TITLES: Readonly<Record<string, string>> = {
  // Team defaults
  intel: 'threat-intel-digest',
  red: 'Red Team',
  blue: 'Blue Team',
  arbiter: 'Arbiter',

  // Legacy role slugs (retained for historical incident streams)
  'threat-intel-analyst': 'threat-intel-digest',
  'triage-hunt-analyst': 'anomaly-triage',
  triage: 'anomaly-triage',
  'recon-threat-modeler': 'surface-mapper',
  recon: 'surface-mapper',
  'trust-gate': 'gatekeeper-reviewer',
  'security-gatekeeper': 'gatekeeper-reviewer',
  gatekeeper: 'gatekeeper-reviewer',
  'red-team-verifier': 'Red Team',
  'patch-engineer': 'Blue Team',
  'blue-team-engineer': 'Blue Team',
  'containment-officer': 'containment-reviewer',
  containment: 'containment-reviewer',

  // Shipped markdown agents
  'advisory-analyst': 'threat-intel-digest',
  'threat-intel-digest': 'threat-intel-digest',
  'anomaly-triage': 'anomaly-triage',
  'red-lead': 'surface-mapper',
  'surface-mapper': 'surface-mapper',
  'threat-modeler': 'surface-mapper',
  'identity-provisioner': 'Red Team',
  'authz-prober': 'Red Team',
  'exploit-author': 'Red Team',
  'state-race-hunter': 'Red Team',
  'open-hunter': 'Red Team',
  'patch-breaker': 'Red Team',
  'path-verifier': 'Red Team',
  'skill-improver': 'Red Team',
  'root-cause-analyst': 'Blue Team',
  'patch-author': 'Blue Team',
  'regression-writer': 'Blue Team',
  'patch-strategy-improver': 'Blue Team',
  'containment-reviewer': 'containment-reviewer',
  'arbiter-judge': 'Arbiter',
  'gatekeeper-reviewer': 'gatekeeper-reviewer',
};

export const LEGACY_ROLE_SLUGS: ReadonlySet<string> = new Set([
  'intel',
  'red',
  'blue',
  'arbiter',
  'threat-intel-analyst',
  'triage-hunt-analyst',
  'triage',
  'recon-threat-modeler',
  'recon',
  'trust-gate',
  'security-gatekeeper',
  'gatekeeper',
  'red-team-verifier',
  'patch-engineer',
  'blue-team-engineer',
  'containment-officer',
  'containment',
]);

export const THINKING_LABELS: Readonly<Record<string, string>> = {
  'threat-intel-digest': 'Reading the advisory',
  'anomaly-triage': 'Assessing exposure & impact',
  'surface-mapper': 'Mapping attack surface',
  'Red Team': 'Proving exploitability',
  'Blue Team': 'Writing a patch',
  'gatekeeper-reviewer': 'Running verification gates',
  'containment-reviewer': 'Evaluating containment',
};

export function resolveRoleTitle(payload: Record<string, unknown> | undefined): string | undefined {
  const agent = payloadString(payload, 'agent');
  if (agent && ROLE_TITLES[agent]) return ROLE_TITLES[agent];
  const role = payloadString(payload, 'role');
  if (role && ROLE_TITLES[role]) return ROLE_TITLES[role];
  const team = payloadString(payload, 'team');
  if (team && ROLE_TITLES[team]) return ROLE_TITLES[team];
  return undefined;
}

/** True when the event's `agent` or `role` names a specific markdown agent rather than a generic slug. */
export function agentNameOf(payload: Record<string, unknown> | undefined): string | undefined {
  const agent = payloadString(payload, 'agent');
  if (agent) return agent;
  const role = payloadString(payload, 'role');
  return role && !LEGACY_ROLE_SLUGS.has(role) ? role : undefined;
}

export function roleActivityKey(roleTitle: string): string {
  return `role:${roleTitle}`;
}

export function defaultStageRoomForRole(roleTitle: string): StageRoomId {
  switch (roleTitle) {
    case 'threat-intel-digest':
    case 'anomaly-triage':
      return 'intel';
    case 'surface-mapper':
    case 'Red Team':
      return 'red';
    case 'Blue Team':
    case 'containment-reviewer':
      return 'blue';
    case 'Arbiter':
    case 'gatekeeper-reviewer':
      return 'arbiter';
    default:
      return 'intel';
  }
}

export function defaultAnchorForRoleInRoom(
  roleTitle: string,
  stageRoom: StageRoomId,
): string | undefined {
  if (stageRoom === 'arbiter') {
    return roleTitle === 'gatekeeper-reviewer' ? 'arbiter-vault-01' : 'arbiter-holo-01';
  }
  if (stageRoom === 'blue') {
    return roleTitle === 'containment-reviewer' ? 'blue-stand-01' : 'blue-seat-01';
  }
  if (stageRoom === 'red') {
    return roleTitle === 'surface-mapper' ? 'red-pod-01' : 'red-console-01';
  }
  return 'intel-console-01';
}
