import type { IncidentStatus } from '@contracts/index';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { OfficeActivityEntry, WorkerStatus } from '../model/types';

export interface WorkerIncidentActivity {
  status: WorkerStatus;
  label: string;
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

/** Backend role slugs (events) -> the fixed response team's role titles (office workers). */
const ROLE_TITLES: Readonly<Record<string, string>> = {
  'threat-intel-analyst': 'Threat Intel Analyst',
  intel: 'Threat Intel Analyst',
  'triage-hunt-analyst': 'Triage & Hunt Analyst',
  triage: 'Triage & Hunt Analyst',
  'recon-threat-modeler': 'Recon & Threat Modeler',
  recon: 'Recon & Threat Modeler',
  arbiter: 'Arbiter',
  'trust-gate': 'Security Gatekeeper',
  'security-gatekeeper': 'Security Gatekeeper',
  gatekeeper: 'Security Gatekeeper',
  'red-team-verifier': 'Red Team Operator',
  red: 'Red Team Operator',
  'patch-engineer': 'Blue Team Engineer',
  'blue-team-engineer': 'Blue Team Engineer',
  blue: 'Blue Team Engineer',
  'containment-officer': 'Containment Officer',
  containment: 'Containment Officer',
};

const THINKING_LABELS: Readonly<Record<string, string>> = {
  'Threat Intel Analyst': 'Reading the advisory',
  'Triage & Hunt Analyst': 'Assessing exposure & impact',
  'Recon & Threat Modeler': 'Mapping attack surface',
  'Red Team Operator': 'Proving exploitability',
  'Blue Team Engineer': 'Writing a patch',
  'Security Gatekeeper': 'Running the Trust Gate',
  'Containment Officer': 'Evaluating containment',
};

/** Holds `require_approval` on governance:patch:apply, so it owns the publish step. */
const PUBLISHER = 'Security Gatekeeper';
/** The staging canary is part of verification before the Draft PR, so the gatekeeper owns it too. */
const CANARY_OWNER = 'Security Gatekeeper';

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

interface Activity extends WorkerIncidentActivity {
  atMs: number;
}

/**
 * Derives per-role office status from one incident's event stream (and optional incident metadata).
 * Supports concurrent multi-agent collaboration (e.g. Red <-> Blue engagement rounds in collab_hub,
 * triage in meeting_room, human-approval wait in review_corner) while keeping deterministic ownership.
 * Keys are `role:<Role Title>` (see roleActivityKey).
 */
export function deriveIncidentActivity(
  events: readonly IncidentStreamEvent[],
  nowMs: number,
  meta?: IncidentActivityMeta,
): Record<string, WorkerIncidentActivity> {
  const active = new Map<string, Activity>();
  const outcomes = new Map<string, Activity>();
  let lastActiveRole: string | undefined;

  const setActive = (roleTitle: string, status: WorkerStatus, label: string, atMs: number) => {
    if (status === 'working') {
      for (const [existingRole, existing] of active) {
        if (existingRole !== roleTitle && existing.status === 'working') {
          active.delete(existingRole);
        }
      }
    }
    active.set(roleTitle, { status, label, atMs });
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
    message?: string,
  ) => {
    outcomes.set(roleTitle, { status, label, atMs, ...(message ? { message } : {}) });
    active.delete(roleTitle);
  };

  for (const event of events) {
    const payload = event.payload;
    const atMs = eventTimeMs(event);
    const roleTitle = ROLE_TITLES[payloadString(payload, 'role') ?? ''];

    switch (event.eventType) {
      case 'ADVISORY_RECEIVED':
        setOutcome('Threat Intel Analyst', 'completed', 'Advisory ingested', atMs);
        break;
      case 'RUNTIME_DETECTION':
        setActive('Triage & Hunt Analyst', 'working', 'Triaging anomalous gateway traffic', atMs);
        break;
      case 'HUNT_COMPLETED': {
        const matches = payloadNumber(payload, 'matchCount');
        setOutcome(
          'Triage & Hunt Analyst',
          'completed',
          matches > 0 ? `Hunt found ${matches} prior match(es)` : 'Historical hunt clean',
          atMs,
        );
        break;
      }
      case 'EXPOSURE_ASSESSED': {
        const affected = payload?.affected === true || payloadString(payload, 'outcome') === 'affected';
        if (affected) {
          setActive('Triage & Hunt Analyst', 'meeting', 'Triaging affected target', atMs);
        } else {
          setOutcome('Triage & Hunt Analyst', 'completed', 'Exposure assessed', atMs);
        }
        break;
      }
      case 'REACHABILITY_ASSESSED':
      case 'CODE_GRAPH_BUILT':
        setOutcome('Recon & Threat Modeler', 'completed', 'Reachability paths mapped', atMs);
        clearActive('Triage & Hunt Analyst');
        break;
      case 'NODE_STARTED': {
        const step = payloadString(payload, 'step');
        if (step === 'exploit') {
          setActive('Red Team Operator', 'working', 'Preparing exploit proof', atMs);
        } else if (step === 'engagement') {
          setActive('Blue Team Engineer', 'collaborating', 'Entering Red ↔ Blue engagement', atMs);
          setActive('Red Team Operator', 'collaborating', 'Preparing bypass variants', atMs);
        }
        break;
      }
      case 'AGENT_THINKING_STARTED':
        if (roleTitle) {
          const round = payloadNumber(payload, 'round');
          const base = THINKING_LABELS[roleTitle] ?? 'Thinking';
          const label = round > 0 ? `${base} (round ${round})` : base;
          if (round > 0 && (roleTitle === 'Red Team Operator' || roleTitle === 'Blue Team Engineer')) {
            setActive(roleTitle, 'collaborating', label, atMs);
          } else {
            setActive(roleTitle, 'working', label, atMs);
          }
        }
        break;
      case 'AGENT_THINKING_FINISHED':
        if (roleTitle) clearActive(roleTitle);
        break;
      case 'COST_RECORDED':
        if (roleTitle && payloadNumber(payload, 'sandboxRuns') > 0) {
          const label =
            roleTitle === 'Arbiter'
              ? 'Replaying the exploit in the sandbox'
              : roleTitle === 'Security Gatekeeper'
                ? 'Running the Trust Gate'
                : 'Running in the sandbox';
          setActive(roleTitle, 'working', label, atMs);
        }
        break;
      case 'EXPLOIT_CONFIRMED':
        setOutcome('Red Team Operator', 'completed', 'Exploit confirmed', atMs);
        clearActive();
        break;
      case 'IMPACT_ORACLE_FROZEN':
        setOutcome('Arbiter', 'completed', 'Impact oracle frozen', atMs);
        break;
      case 'DEPENDENCY_UPGRADE_ATTEMPTED': {
        const from = payloadString(payload, 'fromVersion');
        const to = payloadString(payload, 'toVersion');
        if (payload?.applied === true) {
          setOutcome(
            'Blue Team Engineer',
            'completed',
            from && to ? `Upgraded ${from} → ${to}` : 'Dependency upgraded',
            atMs,
          );
        } else {
          setActive('Blue Team Engineer', 'working', 'Upgrade not possible; preparing a patch', atMs);
        }
        break;
      }
      case 'ENGAGEMENT_ROUND_STARTED': {
        const round = payloadNumber(payload, 'round');
        const suffix = round > 0 ? ` (round ${round})` : '';
        setActive('Blue Team Engineer', 'collaborating', `Patching${suffix}`, atMs);
        setActive('Red Team Operator', 'collaborating', `Testing bypasses${suffix}`, atMs);
        break;
      }
      case 'REMEDIATION_PLAN_READY':
        setActive('Blue Team Engineer', 'working', 'Applying remediation plan', atMs);
        break;
      case 'ROUND_BYPASSED': {
        const round = payloadNumber(payload, 'round');
        const suffix = round > 0 ? ` (round ${round})` : '';
        setActive('Red Team Operator', 'collaborating', `Bypassed candidate patch${suffix}`, atMs);
        setActive('Blue Team Engineer', 'collaborating', `Hardening patch${suffix}`, atMs);
        break;
      }
      case 'TRUST_GATE_RESULT':
        clearActive('Blue Team Engineer');
        clearActive('Red Team Operator');
        if (payloadString(payload, 'verdict') === 'verified') {
          setOutcome('Security Gatekeeper', 'completed', 'Trust Gate verified', atMs);
        } else {
          setOutcome('Security Gatekeeper', 'error', 'Trust Gate rejected the patch', atMs);
        }
        break;
      case 'ROUND_HELD':
        clearActive('Blue Team Engineer');
        clearActive('Red Team Operator');
        setActive(PUBLISHER, 'working', 'Opening the draft PR', atMs);
        break;
      case 'APPROVAL_REQUIRED':
        clearActive(PUBLISHER);
        setActive(PUBLISHER, 'waiting', 'Awaiting human approval for Draft PR', atMs);
        break;
      case 'DRAFT_PR_AUTO_OPENED':
      case 'DRAFT_PR_CREATED':
        setOutcome(PUBLISHER, 'completed', 'Draft PR opened', atMs);
        break;
      case 'CONTAINMENT_ACTIVATED':
        setOutcome('Containment Officer', 'completed', 'Gateway block active (human-approved)', atMs);
        break;
      case 'CONTAINMENT_LIFTED':
      case 'CONTAINMENT_EXPIRED':
        setOutcome('Containment Officer', 'completed', event.eventType === 'CONTAINMENT_LIFTED' ? 'Gateway block lifted' : 'Gateway block expired', atMs);
        break;
      case 'ROLLOUT_STARTED':
        setActive(CANARY_OWNER, 'working', 'Running staging canary', atMs);
        break;
      case 'ROLLOUT_STEP_PASSED': {
        const weight = payloadNumber(payload, 'weightPct');
        setActive(CANARY_OWNER, 'working', weight > 0 ? `Canary step ${weight}% passed` : 'Canary step passed', atMs);
        break;
      }
      case 'ROLLOUT_PASSED':
        setOutcome(CANARY_OWNER, 'completed', 'Staging canary passed', atMs);
        break;
      case 'ROLLOUT_ROLLED_BACK':
        setOutcome(CANARY_OWNER, 'error', 'Canary rolled back', atMs, payloadString(payload, 'reason') ?? 'A canary signal was violated');
        break;
      case 'AUDIT_FAILED': {
        const reason = payloadString(payload, 'reason') ?? 'Step failed';
        const stage = payloadString(payload, 'stage');
        const owner = stage === 'publish' ? PUBLISHER : (lastActiveRole ?? 'Arbiter');
        clearActive();
        setOutcome(owner, 'error', stage === 'publish' ? 'Draft PR blocked' : 'Step failed', atMs, reason);
        break;
      }
    }
  }

  if (meta?.incidentStatus === 'rolling_out' && !active.has(CANARY_OWNER)) {
    const updatedMs = meta.updatedAt ? Date.parse(meta.updatedAt) : nowMs;
    active.set(CANARY_OWNER, { status: 'working', label: 'Running staging canary', atMs: Number.isFinite(updatedMs) ? updatedMs : nowMs });
  }

  if (meta?.incidentStatus === 'awaiting_approval') {
    const existingGatekeeperOutcome = outcomes.get(PUBLISHER);
    if (existingGatekeeperOutcome?.status !== 'error') {
      const updatedMs = meta.updatedAt ? Date.parse(meta.updatedAt) : nowMs;
      active.set(PUBLISHER, {
        status: 'waiting',
        label: 'Awaiting human approval for Draft PR',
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
        ...(activity.message ? { message: activity.message } : {}),
      });
    }
  }
  for (const [roleTitle, activity] of active) {
    if (fresh(activity.atMs, ACTIVE_TTL_MS)) {
      result[roleActivityKey(roleTitle)] = attachMeta({
        status: activity.status,
        label: activity.label,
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
    const roleTitle = ROLE_TITLES[payloadString(payload, 'role') ?? ''];

    switch (event.eventType) {
      case 'ADVISORY_RECEIVED':
        push('Threat Intel Analyst', 'completed', 'Ingested advisory', event);
        break;
      case 'RUNTIME_DETECTION':
        push('Triage & Hunt Analyst', 'working', 'Flagged anomalous gateway traffic cluster', event);
        break;
      case 'HUNT_COMPLETED': {
        const matches = payloadNumber(payload, 'matchCount');
        const status = payloadString(payload, 'status') ?? (matches > 0 ? 'hits_found' : 'clean');
        push(
          'Triage & Hunt Analyst',
          'completed',
          `Historical hunt (${status}): ${matches} match(es)`,
          event,
        );
        break;
      }
      case 'EXPOSURE_ASSESSED':
        push('Triage & Hunt Analyst', 'completed', 'Assessed lockfile exposure', event);
        break;
      case 'REACHABILITY_ASSESSED':
      case 'CODE_GRAPH_BUILT':
        push('Recon & Threat Modeler', 'completed', 'Mapped reachability paths', event);
        break;
      case 'AGENT_THINKING_STARTED':
        if (roleTitle) {
          const round = payloadNumber(payload, 'round');
          const base = THINKING_LABELS[roleTitle] ?? 'Thinking';
          push(
            roleTitle,
            round > 0 && (roleTitle === 'Red Team Operator' || roleTitle === 'Blue Team Engineer')
              ? 'collaborating'
              : 'working',
            round > 0 ? `${base} (round ${round})` : base,
            event,
          );
        }
        break;
      case 'EXPLOIT_CONFIRMED':
        push('Red Team Operator', 'completed', 'Confirmed exploitability in sandbox', event);
        break;
      case 'IMPACT_ORACLE_FROZEN':
        push('Arbiter', 'completed', 'Froze deterministic impact oracle', event);
        break;
      case 'DEPENDENCY_UPGRADE_ATTEMPTED':
        push(
          'Blue Team Engineer',
          payload?.applied === true ? 'completed' : 'working',
          payload?.applied === true ? 'Applied offline dependency upgrade' : 'Preparing manual patch',
          event,
        );
        break;
      case 'ENGAGEMENT_ROUND_STARTED': {
        const round = payloadNumber(payload, 'round');
        push('Blue Team Engineer', 'collaborating', `Started engagement round ${round}`, event);
        push('Red Team Operator', 'collaborating', `Testing bypass variants (round ${round})`, event);
        break;
      }
      case 'ROUND_BYPASSED': {
        const round = payloadNumber(payload, 'round');
        push('Red Team Operator', 'collaborating', `Bypassed candidate patch (round ${round})`, event);
        break;
      }
      case 'TRUST_GATE_RESULT': {
        const verified = payloadString(payload, 'verdict') === 'verified';
        push(
          'Security Gatekeeper',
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
        push('Containment Officer', 'completed', 'Gateway block activated after human approval', event);
        break;
      case 'CONTAINMENT_LIFTED':
        push('Containment Officer', 'completed', 'Gateway block lifted', event);
        break;
      case 'CONTAINMENT_EXPIRED':
        push('Containment Officer', 'completed', 'Gateway block expired', event);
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
