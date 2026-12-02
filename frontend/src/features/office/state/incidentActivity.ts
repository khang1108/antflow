import type { IncidentStatus } from '@contracts/index';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { OfficeActivityEntry, StageRoomId, WorkerStatus } from '../model/types';

export interface WorkerIncidentActivity {
  status: WorkerStatus;
  label: string;
  stageRoom?: StageRoomId;
  preferredAnchorId?: string;
  message?: string;
  incidentId?: string;
  incidentTitle?: string;
  targetId?: string;
  updatedAt?: string;
}

export interface IncidentActivityMeta {
  incidentId?: string;
  incidentTitle?: string;
  incidentStatus?: IncidentStatus;
  targetId?: string;
  updatedAt?: string;
}

/** Work with no follow-up event for this long is treated as abandoned. */
export const ACTIVE_TTL_MS = 5 * 60 * 1000;
/** How long an outcome (confirmed, verified, failed…) stays on a worker after it happened. */
export const FAILURE_VISIBLE_MS = 2 * 60 * 1000;

/** Backend agent names and role slugs -> War Room / Office display role titles. */
const ROLE_TITLES: Readonly<Record<string, string>> = {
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

const LEGACY_ROLE_SLUGS: ReadonlySet<string> = new Set([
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

const THINKING_LABELS: Readonly<Record<string, string>> = {
  'threat-intel-digest': 'Reading the advisory',
  'anomaly-triage': 'Assessing exposure & impact',
  'surface-mapper': 'Mapping attack surface',
  'Red Team': 'Proving exploitability',
  'Blue Team': 'Writing a patch',
  'gatekeeper-reviewer': 'Running verification gates',
  'containment-reviewer': 'Evaluating containment',
};

/** Gatekeeper reviewer owns publish advisory review and staging canary coordination. */
const PUBLISHER = 'gatekeeper-reviewer';
const CANARY_OWNER = 'gatekeeper-reviewer';

const STATUS_PRIORITY: Readonly<Record<WorkerStatus, number>> = {
  error: 100,
  waiting: 90,
  working: 80,
  collaborating: 75,
  meeting: 70,
  completed: 50,
  idle: 10,
  offline: 5,
  unknown: 0,
};

function resolveRoleTitle(payload: Record<string, unknown> | undefined): string | undefined {
  const agent = payloadString(payload, 'agent');
  if (agent && ROLE_TITLES[agent]) return ROLE_TITLES[agent];
  const role = payloadString(payload, 'role');
  if (role && ROLE_TITLES[role]) return ROLE_TITLES[role];
  const team = payloadString(payload, 'team');
  if (team && ROLE_TITLES[team]) return ROLE_TITLES[team];
  return undefined;
}

/** True when the event's `agent` or `role` names a specific markdown agent rather than a generic slug. */
function agentNameOf(payload: Record<string, unknown> | undefined): string | undefined {
  const agent = payloadString(payload, 'agent');
  if (agent) return agent;
  const role = payloadString(payload, 'role');
  return role && !LEGACY_ROLE_SLUGS.has(role) ? role : undefined;
}

export function roleActivityKey(roleTitle: string): string {
  return `role:${roleTitle}`;
}

function payloadString(payload: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = payload?.[key];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function payloadNumber(payload: Record<string, unknown> | undefined, key: string): number {
  const value = payload?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function eventTimeMs(event: IncidentStreamEvent): number {
  const raw = event.occurredAt ?? event.createdAt;
  const parsed = raw ? Date.parse(raw) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function eventIso(event: IncidentStreamEvent): string {
  return event.occurredAt ?? event.createdAt ?? new Date().toISOString();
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

function defaultAnchorForRoleInRoom(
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

interface Activity extends WorkerIncidentActivity {
  atMs: number;
}

/**
 * Derives per-role office status and target team room (`red`, `blue`, `arbiter`, `intel`)
 * from one incident's event stream.
 */
export function deriveIncidentActivity(
  events: readonly IncidentStreamEvent[],
  nowMs: number,
  meta?: IncidentActivityMeta,
): Record<string, WorkerIncidentActivity> {
  const active = new Map<string, Activity>();
  const outcomes = new Map<string, Activity>();
  let lastActiveRole: string | undefined;

  const setActive = (
    roleTitle: string,
    status: WorkerStatus,
    label: string,
    atMs: number,
    stageRoom: StageRoomId,
    preferredAnchorId?: string,
  ) => {
    if (status === 'working') {
      for (const [existingRole, existing] of active) {
        if (existingRole !== roleTitle && existing.status === 'working') {
          active.delete(existingRole);
        }
      }
    }
    const resolvedAnchor =
      preferredAnchorId ?? defaultAnchorForRoleInRoom(roleTitle, stageRoom);
    active.set(roleTitle, {
      status,
      label,
      stageRoom,
      ...(resolvedAnchor ? { preferredAnchorId: resolvedAnchor } : {}),
      atMs,
    });
    lastActiveRole = roleTitle;
  };

  const clearActive = (roleTitle?: string) => {
    if (!roleTitle) {
      active.clear();
      return;
    }
    active.delete(roleTitle);
  };

  const setOutcome = (
    roleTitle: string,
    status: WorkerStatus,
    label: string,
    atMs: number,
    stageRoom: StageRoomId,
    message?: string,
    preferredAnchorId?: string,
  ) => {
    const resolvedAnchor =
      preferredAnchorId ?? defaultAnchorForRoleInRoom(roleTitle, stageRoom);
    outcomes.set(roleTitle, {
      status,
      label,
      stageRoom,
      ...(resolvedAnchor ? { preferredAnchorId: resolvedAnchor } : {}),
      atMs,
      ...(message ? { message } : {}),
    });
    active.delete(roleTitle);
  };

  for (const event of events) {
    const payload = event.payload;
    const atMs = eventTimeMs(event);
    const roleTitle = resolveRoleTitle(payload);

    switch (event.eventType) {
      case 'INCIDENT_OPENED':
        setActive(
          'Arbiter',
          'meeting',
          'Opening incident & briefing team',
          atMs,
          'arbiter',
          'arbiter-holo-01',
        );
        break;
      case 'ADVISORY_RECEIVED':
        setOutcome('threat-intel-digest', 'completed', 'Advisory ingested', atMs, 'intel');
        break;
      case 'RUNTIME_DETECTION':
        setActive(
          'anomaly-triage',
          'working',
          'Triaging anomalous gateway traffic',
          atMs,
          'intel',
        );
        break;
      case 'HUNT_COMPLETED': {
        const matches = payloadNumber(payload, 'matchCount');
        setOutcome(
          'anomaly-triage',
          'completed',
          matches > 0 ? `Hunt found ${matches} prior match(es)` : 'Historical hunt clean',
          atMs,
          'intel',
        );
        break;
      }
      case 'EXPOSURE_ASSESSED': {
        const affected =
          payload?.affected === true || payloadString(payload, 'outcome') === 'affected';
        if (affected) {
          setActive(
            'anomaly-triage',
            'meeting',
            'Triaging affected target',
            atMs,
            'intel',
          );
        } else {
          setOutcome(
            'anomaly-triage',
            'completed',
            'Exposure assessed',
            atMs,
            'intel',
          );
        }
        break;
      }
      case 'REACHABILITY_ASSESSED':
      case 'CODE_GRAPH_BUILT':
      case 'THREAT_MODEL_READY':
        setOutcome(
          'surface-mapper',
          'completed',
          event.eventType === 'THREAT_MODEL_READY'
            ? 'Threat model hypotheses ready'
            : 'Reachability paths mapped',
          atMs,
          'red',
        );
        clearActive('anomaly-triage');
        clearActive('Arbiter');
        break;
      case 'NODE_STARTED': {
        const step = payloadString(payload, 'step');
        if (step === 'exploit') {
          setActive(
            'Red Team',
            'working',
            'Preparing exploit proof',
            atMs,
            'red',
          );
        } else if (step === 'engagement') {
          setActive(
            'Blue Team',
            'collaborating',
            'Entering Red ↔ Blue engagement',
            atMs,
            'blue',
            'blue-seat-01',
          );
          setActive(
            'Red Team',
            'collaborating',
            'Preparing bypass variants',
            atMs,
            'red',
            'red-console-01',
          );
          setActive(
            'Arbiter',
            'meeting',
            'Overseeing adversarial duel',
            atMs,
            'arbiter',
            'arbiter-holo-01',
          );
        }
        break;
      }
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
        break;
      case 'AGENT_THINKING_FINISHED':
        if (roleTitle) clearActive(roleTitle);
        break;
      case 'AGENT_ATTEMPT_TRACE':
        if (roleTitle) {
          const agentLabel = agentNameOf(payload) ?? payloadString(payload, 'role') ?? roleTitle;
          setOutcome(roleTitle, 'completed', `${agentLabel}: run recorded`, atMs, defaultStageRoomForRole(roleTitle));
        }
        break;
      case 'TOOL_CALL_EXECUTED': {
        const toolName = payloadString(payload, 'toolName');
        if (roleTitle && (toolName === 'run_in_sandbox' || toolName === 'sandbox_http_probe')) {
          setActive(roleTitle, 'working', `Running ${toolName}`, atMs, defaultStageRoomForRole(roleTitle));
        }
        break;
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
        break;
      case 'EXPLOIT_CONFIRMED':
        setOutcome(
          'Red Team',
          'completed',
          'Exploit confirmed',
          atMs,
          'red',
        );
        clearActive();
        break;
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
        break;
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
        break;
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
        break;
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
        break;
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
        break;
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
        break;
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
        break;
      case 'CHANGE_CLASSIFIED':
        setActive(
          PUBLISHER,
          'working',
          'Classifying change autonomy',
          atMs,
          'arbiter',
          'arbiter-vault-01',
        );
        break;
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
        break;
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
        break;
      case 'CONTAINMENT_ACTIVATED':
      case 'DETECTION_RULE_CREATED':
        setOutcome(
          'containment-reviewer',
          'completed',
          'Gateway block active (human-approved)',
          atMs,
          'blue',
        );
        break;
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
        break;
      case 'ROLLOUT_STARTED':
        setActive(
          CANARY_OWNER,
          'working',
          'Running staging canary',
          atMs,
          'arbiter',
        );
        break;
      case 'ROLLOUT_STEP_PASSED': {
        const weight = payloadNumber(payload, 'weightPct');
        setActive(
          CANARY_OWNER,
          'working',
          weight > 0 ? `Canary step ${weight}% passed` : 'Canary step passed',
          atMs,
          'arbiter',
        );
        break;
      }
      case 'ROLLOUT_PASSED':
        setOutcome(
          CANARY_OWNER,
          'completed',
          'Staging canary passed',
          atMs,
          'arbiter',
        );
        break;
      case 'ROLLOUT_ROLLED_BACK':
        setOutcome(
          CANARY_OWNER,
          'error',
          'Canary rolled back',
          atMs,
          'arbiter',
          payloadString(payload, 'reason') ?? 'A canary signal was violated',
        );
        break;
      case 'INCIDENT_ESCALATED':
        setOutcome(
          PUBLISHER,
          'error',
          'Escalated for human intervention',
          atMs,
          'arbiter',
          undefined,
          'arbiter-vault-01',
        );
        break;
      case 'AUDIT_FAILED': {
        const reason = payloadString(payload, 'reason') ?? 'Step failed';
        const stage = payloadString(payload, 'stage');
        const owner = stage === 'publish' ? PUBLISHER : (lastActiveRole ?? 'Arbiter');
        const room: StageRoomId =
          stage === 'publish' ? 'arbiter' : defaultStageRoomForRole(owner);
        clearActive();
        setOutcome(
          owner,
          'error',
          stage === 'publish' ? 'Draft PR blocked' : 'Step failed',
          atMs,
          room,
          reason,
        );
        break;
      }
    }
  }

  if (meta?.incidentStatus === 'rolling_out' && !active.has(CANARY_OWNER)) {
    const updatedMs = meta.updatedAt ? Date.parse(meta.updatedAt) : nowMs;
    active.set(CANARY_OWNER, {
      status: 'working',
      label: 'Running staging canary',
      stageRoom: 'arbiter',
      atMs: Number.isFinite(updatedMs) ? updatedMs : nowMs,
    });
  }

  if (meta?.incidentStatus === 'awaiting_approval') {
    const existingGatekeeperOutcome = outcomes.get(PUBLISHER);
    if (existingGatekeeperOutcome?.status !== 'error') {
      const updatedMs = meta.updatedAt ? Date.parse(meta.updatedAt) : nowMs;
      active.set(PUBLISHER, {
        status: 'waiting',
        label: 'Awaiting human approval for Draft PR',
        stageRoom: 'arbiter',
        preferredAnchorId: 'arbiter-vault-01',
        atMs: Number.isFinite(updatedMs) ? updatedMs : nowMs,
      });
    }
  }

  const fresh = (atMs: number, ttl: number) => !Number.isFinite(atMs) || nowMs - atMs <= ttl;
  const attachMeta = (entry: WorkerIncidentActivity): WorkerIncidentActivity => ({
    ...entry,
    ...(meta?.incidentId ? { incidentId: meta.incidentId } : {}),
    ...(meta?.incidentTitle ? { incidentTitle: meta.incidentTitle } : {}),
    ...(meta?.targetId ? { targetId: meta.targetId } : {}),
  });

  const result: Record<string, WorkerIncidentActivity> = {};
  for (const [roleTitle, activity] of outcomes) {
    if (fresh(activity.atMs, FAILURE_VISIBLE_MS)) {
      result[roleActivityKey(roleTitle)] = attachMeta({
        status: activity.status,
        label: activity.label,
        ...(activity.stageRoom ? { stageRoom: activity.stageRoom } : {}),
        ...(activity.preferredAnchorId ? { preferredAnchorId: activity.preferredAnchorId } : {}),
        ...(activity.message ? { message: activity.message } : {}),
      });
    }
  }
  for (const [roleTitle, activity] of active) {
    if (fresh(activity.atMs, ACTIVE_TTL_MS)) {
      result[roleActivityKey(roleTitle)] = attachMeta({
        status: activity.status,
        label: activity.label,
        ...(activity.stageRoom ? { stageRoom: activity.stageRoom } : {}),
        ...(activity.preferredAnchorId ? { preferredAnchorId: activity.preferredAnchorId } : {}),
      });
    }
  }
  return result;
}

/**
 * Merges activity maps from multiple concurrent incidents using status priority
 * (`error > waiting > working > collaborating > meeting > completed > idle`) so an older
 * finished incident never overwrites an active worker.
 */
export function mergeIncidentActivities(
  maps: readonly Record<string, WorkerIncidentActivity>[],
): Record<string, WorkerIncidentActivity> {
  const merged: Record<string, WorkerIncidentActivity> = {};
  for (const map of maps) {
    for (const [key, next] of Object.entries(map)) {
      const prev = merged[key];
      if (!prev) {
        merged[key] = next;
        continue;
      }
      const nextPriority = STATUS_PRIORITY[next.status];
      const prevPriority = STATUS_PRIORITY[prev.status];
      if (nextPriority > prevPriority) {
        merged[key] = next;
        continue;
      }
      if (nextPriority === prevPriority) {
        const nextMs = next.updatedAt ? Date.parse(next.updatedAt) : Number.NaN;
        const prevMs = prev.updatedAt ? Date.parse(prev.updatedAt) : Number.NaN;
        if (Number.isFinite(nextMs) && Number.isFinite(prevMs) && nextMs < prevMs) {
          continue;
        }
        merged[key] = next;
      }
    }
  }
  return merged;
}

export interface TargetIncidentSlice {
  meta?: IncidentActivityMeta;
  events: readonly IncidentStreamEvent[];
}

/**
 * Groups and merges per-role incident activity cleanly per `targetId` across all tracked
 * incidents for that target, annotating each entry with `targetId` and latest `updatedAt`.
 */
export function groupIncidentActivitiesByTarget(
  slices: readonly TargetIncidentSlice[],
  nowMs: number,
): Record<string, Record<string, WorkerIncidentActivity>> {
  const byTarget = new Map<string, Record<string, WorkerIncidentActivity>[]>();

  for (const slice of slices) {
    const targetId = slice.meta?.targetId;
    if (!targetId) continue;

    const sorted = [...slice.events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
    const derived = deriveIncidentActivity(sorted, nowMs, slice.meta);
    const lastEvent = sorted[sorted.length - 1];
    const latestUpdatedAt =
      (lastEvent ? (lastEvent.occurredAt ?? lastEvent.createdAt) : undefined) ??
      slice.meta?.updatedAt;

    const annotated: Record<string, WorkerIncidentActivity> = {};
    for (const [roleKey, entry] of Object.entries(derived)) {
      annotated[roleKey] = {
        ...entry,
        targetId: entry.targetId ?? targetId,
        ...(latestUpdatedAt && !entry.updatedAt ? { updatedAt: latestUpdatedAt } : {}),
      };
    }

    const bucket = byTarget.get(targetId) ?? [];
    bucket.push(annotated);
    byTarget.set(targetId, bucket);
  }

  const out: Record<string, Record<string, WorkerIncidentActivity>> = {};
  for (const [targetId, maps] of byTarget) {
    out[targetId] = mergeIncidentActivities(maps);
  }
  return out;
}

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
