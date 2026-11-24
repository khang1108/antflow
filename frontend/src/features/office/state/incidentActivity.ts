import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { WorkerStatus } from '../model/types';

export interface WorkerIncidentActivity {
  status: WorkerStatus;
  label: string;
  message?: string;
}

/** Work with no follow-up event for this long is treated as abandoned. */
export const ACTIVE_TTL_MS = 5 * 60 * 1000;
/** How long an outcome (confirmed, verified, failed…) stays on a worker after it happened. */
export const FAILURE_VISIBLE_MS = 2 * 60 * 1000;

/** Backend role slugs (events) -> the fixed response team's role titles (office workers). */
const ROLE_TITLES: Readonly<Record<string, string>> = {
  'threat-intel-analyst': 'Threat Intel Analyst',
  'red-team-verifier': 'Red Team Operator',
  red: 'Red Team Operator',
  'patch-engineer': 'Blue Team Engineer',
  'blue-team-engineer': 'Blue Team Engineer',
  blue: 'Blue Team Engineer',
  arbiter: 'Arbiter',
  'trust-gate': 'Security Gatekeeper',
  'security-gatekeeper': 'Security Gatekeeper',
};

const THINKING_LABELS: Readonly<Record<string, string>> = {
  'Threat Intel Analyst': 'Reading the advisory',
  'Red Team Operator': 'Proving exploitability',
  'Blue Team Engineer': 'Writing a patch',
  'Security Gatekeeper': 'Running the Trust Gate',
};

/** Holds `require_approval` on governance:patch:apply, so it owns the publish step. */
const PUBLISHER = 'Security Gatekeeper';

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

interface Activity extends WorkerIncidentActivity {
  atMs: number;
}

/**
 * Derives per-role office status from one incident's event stream. The incident has one
 * "current actor" at a time (LLM turns, Arbiter sandbox replays, the dependency upgrade, the
 * Trust Gate); finished work leaves a short-lived outcome on the role that did it.
 * Keys are `role:<Role Title>` (see roleActivityKey).
 */
export function deriveIncidentActivity(
  events: readonly IncidentStreamEvent[],
  nowMs: number,
): Record<string, WorkerIncidentActivity> {
  let current: (Activity & { roleTitle: string }) | undefined;
  const outcomes = new Map<string, Activity>();

  const work = (roleTitle: string, label: string, atMs: number) => {
    current = { roleTitle, status: 'working', label, atMs };
  };
  const outcome = (roleTitle: string, status: WorkerStatus, label: string, atMs: number, message?: string) => {
    outcomes.set(roleTitle, { status, label, atMs, ...(message ? { message } : {}) });
    if (current?.roleTitle === roleTitle) current = undefined;
  };

  for (const event of events) {
    const payload = event.payload;
    const atMs = eventTimeMs(event);
    const roleTitle = ROLE_TITLES[payloadString(payload, 'role') ?? ''];

    switch (event.eventType) {
      case 'AGENT_THINKING_STARTED':
        if (roleTitle) {
          const round = payloadNumber(payload, 'round');
          const base = THINKING_LABELS[roleTitle] ?? 'Thinking';
          work(roleTitle, round > 0 ? `${base} (round ${round})` : base, atMs);
        }
        break;
      case 'AGENT_THINKING_FINISHED':
        if (roleTitle && current?.roleTitle === roleTitle) current = undefined;
        break;
      case 'COST_RECORDED':
        // LLM usage is already covered by the thinking events; sandbox runs are the deterministic work.
        if (roleTitle && payloadNumber(payload, 'sandboxRuns') > 0) {
          const label =
            roleTitle === 'Arbiter'
              ? 'Replaying the exploit in the sandbox'
              : roleTitle === 'Security Gatekeeper'
                ? 'Running the Trust Gate'
                : 'Running in the sandbox';
          work(roleTitle, label, atMs);
        }
        break;
      case 'EXPLOIT_CONFIRMED':
        // Ends the exploit phase, including the Arbiter's replay that confirmed it.
        outcome('Red Team Operator', 'completed', 'Exploit confirmed', atMs);
        current = undefined;
        break;
      case 'IMPACT_ORACLE_FROZEN':
        outcome('Arbiter', 'completed', 'Impact oracle frozen', atMs);
        break;
      case 'DEPENDENCY_UPGRADE_ATTEMPTED': {
        const from = payloadString(payload, 'fromVersion');
        const to = payloadString(payload, 'toVersion');
        if (payload?.applied === true) {
          outcome('Blue Team Engineer', 'completed', from && to ? `Upgraded ${from} → ${to}` : 'Dependency upgraded', atMs);
        } else {
          work('Blue Team Engineer', 'Upgrade not possible; preparing a patch', atMs);
        }
        break;
      }
      case 'ENGAGEMENT_ROUND_STARTED':
        work('Blue Team Engineer', `Patching (round ${payloadNumber(payload, 'round')})`, atMs);
        break;
      case 'TRUST_GATE_RESULT':
        if (payloadString(payload, 'verdict') === 'verified') {
          outcome('Security Gatekeeper', 'completed', 'Trust Gate verified', atMs);
        } else {
          outcome('Security Gatekeeper', 'error', 'Trust Gate rejected the patch', atMs);
        }
        break;
      case 'ROUND_HELD':
        // A verified candidate is ready; the Gatekeeper (the only role allowed to stage a patch) publishes it.
        work(PUBLISHER, 'Opening the draft PR', atMs);
        break;
      case 'DRAFT_PR_AUTO_OPENED':
        outcome(PUBLISHER, 'completed', 'Draft PR opened', atMs);
        break;
      case 'AUDIT_FAILED': {
        const reason = payloadString(payload, 'reason') ?? 'Step failed';
        const stage = payloadString(payload, 'stage');
        // Status transitions to `failed` are also emitted as AUDIT_FAILED (no stage): blame whoever was working.
        const owner = stage === 'publish' ? PUBLISHER : (current?.roleTitle ?? 'Arbiter');
        outcome(owner, 'error', stage === 'publish' ? 'Draft PR blocked' : 'Step failed', atMs, reason);
        break;
      }
    }
  }

  const fresh = (atMs: number, ttl: number) => !Number.isFinite(atMs) || nowMs - atMs <= ttl;
  const result: Record<string, WorkerIncidentActivity> = {};
  for (const [roleTitle, activity] of outcomes) {
    if (fresh(activity.atMs, FAILURE_VISIBLE_MS)) {
      result[roleActivityKey(roleTitle)] = { status: activity.status, label: activity.label, message: activity.message };
    }
  }
  if (current && fresh(current.atMs, ACTIVE_TTL_MS)) {
    result[roleActivityKey(current.roleTitle)] = { status: 'working', label: current.label };
  }
  return result;
}
