import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { IncidentActivityMeta } from './incidentActivity';

export type WarRoomTone = 'info' | 'action' | 'warn' | 'success' | 'danger';
export type WarRoomDeepLinkTab = 'summary' | 'shield' | 'evidence' | 'trace';

export interface WarRoomMessage {
  id: string;
  incidentId: string;
  incidentTitle: string;
  sequenceNumber: number;
  timestamp: string;
  roleTitle: string;
  eventType: string;
  tone: WarRoomTone;
  text: string;
  modelId?: string;
  tokens?: number;
  deepLinkTab?: WarRoomDeepLinkTab;
}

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

function str(payload: Record<string, unknown> | undefined, key: string): string | undefined {
  const v = payload?.[key];
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
}

function num(payload: Record<string, unknown> | undefined, key: string): number | undefined {
  const v = payload?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function eventIso(event: IncidentStreamEvent): string {
  return event.occurredAt ?? event.createdAt ?? new Date(0).toISOString();
}

function projectSingleEvent(
  event: IncidentStreamEvent,
  incidentId: string,
  incidentTitle: string,
): WarRoomMessage | null {
  const payload = event.payload;
  const roleSlug = str(payload, 'role');
  const explicitRole = roleSlug ? ROLE_TITLES[roleSlug] : undefined;
  const modelId = str(payload, 'modelId');
  const inputTokens = num(payload, 'inputTokens') ?? 0;
  const outputTokens = num(payload, 'outputTokens') ?? 0;
  const tokens = inputTokens + outputTokens > 0 ? inputTokens + outputTokens : undefined;

  const msg = (
    roleTitle: string,
    tone: WarRoomTone,
    text: string,
    deepLinkTab?: WarRoomDeepLinkTab,
  ): WarRoomMessage => ({
    id: `${incidentId}:${event.sequenceNumber}:${event.eventType}`,
    incidentId,
    incidentTitle,
    sequenceNumber: event.sequenceNumber,
    timestamp: eventIso(event),
    roleTitle,
    eventType: event.eventType,
    tone,
    text,
    ...(modelId ? { modelId } : {}),
    ...(tokens ? { tokens } : {}),
    ...(deepLinkTab ? { deepLinkTab } : {}),
  });

  switch (event.eventType) {
    case 'INCIDENT_OPENED': {
      const source = str(payload, 'source')?.toUpperCase() ?? 'SIGNAL';
      const targetId = str(payload, 'targetId') ?? 'target';
      const role = source === 'CVE' ? 'Threat Intel Analyst' : 'Triage & Hunt Analyst';
      return msg(role, 'info', `Opened ${source} incident on ${targetId}.`, 'summary');
    }
    case 'ADVISORY_RECEIVED': {
      const advisoryId = str(payload, 'advisoryId') ?? 'advisory';
      return msg('Threat Intel Analyst', 'info', `Ingested advisory ${advisoryId} for exposure assessment.`, 'summary');
    }
    case 'RUNTIME_DETECTION': {
      const kind = str(payload, 'kind') ?? 'anomaly';
      const path = str(payload, 'path') ?? '/';
      const count = num(payload, 'eventCount');
      return msg(
        'Triage & Hunt Analyst',
        'warn',
        `Detected runtime ${kind} on ${path}${count ? ` (${count} events)` : ''}; attached to open incident.`,
        'summary',
      );
    }
    case 'EXPOSURE_ASSESSED': {
      const affected = payload?.affected === true || str(payload, 'outcome') === 'affected';
      return msg(
        'Triage & Hunt Analyst',
        affected ? 'warn' : 'info',
        affected ? 'Confirmed lockfile exposure; handing off to reachability mapping.' : 'Target version is not affected.',
        'summary',
      );
    }
    case 'REACHABILITY_ASSESSED':
    case 'CODE_GRAPH_BUILT': {
      const paths = num(payload, 'reachableCount');
      return msg(
        'Recon & Threat Modeler',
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
        'Red Team Operator',
        'danger',
        `Confirmed exploit in isolated --network=none sandbox${attempts ? ` after ${attempts} attempt(s)` : ''}.`,
        'evidence',
      );
    }
    case 'IMPACT_ORACLE_FROZEN':
      return msg('Arbiter', 'info', 'Froze deterministic impact oracle (clean=false -> exploited=true).', 'evidence');
    case 'CONTAINMENT_ACTIVATED':
      return msg('Containment Officer', 'success', 'Gateway block rule activated after human approval.', 'shield');
    case 'CONTAINMENT_LIFTED':
      return msg('Containment Officer', 'info', 'Gateway block rule lifted by org_admin.', 'shield');
    case 'CONTAINMENT_EXPIRED':
      return msg('Containment Officer', 'warn', 'Gateway block rule expired and detached from proxy.', 'shield');
    case 'HUNT_COMPLETED': {
      const matches = num(payload, 'matchCount') ?? 0;
      const before = payload?.seenBeforeDisclosure === true;
      return msg(
        'Triage & Hunt Analyst',
        matches > 0 ? 'warn' : 'success',
        `Historical traffic hunt finished: ${matches} match(es)${before ? ' (observed prior to disclosure)' : ''}.`,
        'summary',
      );
    }
    case 'DEPENDENCY_UPGRADE_ATTEMPTED': {
      const applied = payload?.applied === true;
      const from = str(payload, 'fromVersion');
      const to = str(payload, 'toVersion');
      return msg(
        'Blue Team Engineer',
        applied ? 'success' : 'info',
        applied && from && to
          ? `Applied deterministic dependency upgrade ${from} -> ${to} (0 LLM tokens).`
          : 'Deterministic upgrade unavailable; entering Red <-> Blue patch engagement.',
        'summary',
      );
    }
    case 'ENGAGEMENT_ROUND_STARTED': {
      const round = num(payload, 'round') ?? 1;
      return msg('Blue Team Engineer', 'action', `Started remediation round ${round}.`, 'summary');
    }
    case 'REMEDIATION_PLAN_READY': {
      const strategy = str(payload, 'strategy') ?? 'code_mitigation';
      return msg('Blue Team Engineer', 'action', `Submitted remediation plan (${strategy}).`, 'summary');
    }
    case 'ROUND_BYPASSED': {
      const round = num(payload, 'round');
      return msg(
        'Red Team Operator',
        'warn',
        `Bypassed candidate patch${round ? ` in round ${round}` : ''}; requesting stronger mitigation.`,
        'summary',
      );
    }
    case 'ROUND_HELD': {
      const round = num(payload, 'round');
      return msg(
        'Red Team Operator',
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
    case 'CHANGE_CLASSIFIED': {
      const cls = str(payload, 'changeClass') ?? 'stateful';
      const level = num(payload, 'autonomyLevel');
      return msg(
        'Security Gatekeeper',
        'info',
        `Classified patch as ${cls}${level ? ` -> Autonomy Level ${level}` : ''}.`,
        'summary',
      );
    }
    case 'APPROVAL_REQUIRED':
      return msg('Security Gatekeeper', 'warn', 'Draft PR queued for human approval.', 'summary');
    case 'ROLLOUT_STARTED':
      return msg('Security Gatekeeper', 'action', 'Started staging canary rollout behind Shield Gateway.', 'shield');
    case 'ROLLOUT_STEP_PASSED': {
      const pct = num(payload, 'weightPct');
      return msg('Security Gatekeeper', 'info', `Staging canary step${pct ? ` ${pct}%` : ''} passed health thresholds.`, 'shield');
    }
    case 'ROLLOUT_PASSED':
      return msg('Security Gatekeeper', 'success', 'Staging canary passed 100%; attaching evidence to Draft PR.', 'shield');
    case 'ROLLOUT_ROLLED_BACK': {
      const reason = str(payload, 'reason') ?? 'canary threshold violated';
      return msg('Security Gatekeeper', 'danger', `Canary rolled back to stable (${reason}). Containment remains active.`, 'shield');
    }
    case 'DRAFT_PR_AUTO_OPENED':
    case 'DRAFT_PR_CREATED':
      return msg('Security Gatekeeper', 'success', 'Opened GitHub Draft PR for human review & merge.', 'summary');
    case 'INCIDENT_ESCALATED':
      return msg('Security Gatekeeper', 'warn', 'Escalated incident to accountable human.', 'summary');
    case 'INCIDENT_RESOLVED':
      return msg('Security Gatekeeper', 'success', 'Incident marked resolved after human action.', 'summary');
    case 'AUDIT_FAILED': {
      const reason = str(payload, 'reason') ?? 'Pipeline step failed';
      return msg(explicitRole ?? 'Arbiter', 'danger', reason, 'summary');
    }
    default:
      return null;
  }
}

/**
 * One-Way Projection (Spec v6.2 §6.9, Threat #25):
 * Projects redacted SSE `runtime_events` from one or more incidents into a chronological
 * SOC War Room Group Chat stream for human operators. Backend LLM prompt builders never read it.
 */
export function buildWarRoomMessages(
  eventsByIncident: Readonly<Record<string, readonly IncidentStreamEvent[]>>,
  metaByIncident: Readonly<Record<string, IncidentActivityMeta>>,
  options: { incidentId?: string | null; roleTitle?: string | null; maxMessages?: number } = {},
): WarRoomMessage[] {
  const maxMessages = options.maxMessages ?? 80;
  const incidentIds = options.incidentId
    ? [options.incidentId]
    : Object.keys(eventsByIncident);

  const out: WarRoomMessage[] = [];
  for (const incidentId of incidentIds) {
    const events = eventsByIncident[incidentId] ?? [];
    const title = metaByIncident[incidentId]?.incidentTitle ?? incidentId;
    for (const event of events) {
      const projected = projectSingleEvent(event, incidentId, title);
      if (!projected) continue;
      if (options.roleTitle && projected.roleTitle !== options.roleTitle) continue;
      out.push(projected);
    }
  }

  out.sort((a, b) => {
    const tDiff = Date.parse(a.timestamp) - Date.parse(b.timestamp);
    if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
    return a.sequenceNumber - b.sequenceNumber;
  });

  return out.slice(-maxMessages);
}

export interface WarRoomMessageItem {
  message: WarRoomMessage;
  isFirstInRun: boolean;
  isLastInRun: boolean;
  showIncidentQuote: boolean;
}

export interface WarRoomDaySection {
  dayKey: string;
  dayLabel: string;
  items: WarRoomMessageItem[];
}

const RUN_MAX_GAP_MS = 5 * 60_000;

function toLocalDayKey(iso: string): { key: string; dt: Date } {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return { key: 'unknown', dt: new Date(0) };
  }
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return { key: `${y}-${m}-${d}`, dt };
}

function formatDayPillLabel(dt: Date, nowIso?: string): string {
  if (dt.getTime() === 0) return 'Recent';
  const ref = nowIso ? new Date(nowIso) : new Date();
  if (
    !Number.isNaN(ref.getTime()) &&
    dt.getFullYear() === ref.getFullYear() &&
    dt.getMonth() === ref.getMonth() &&
    dt.getDate() === ref.getDate()
  ) {
    return 'Today';
  }
  return dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
}

/**
 * Groups chronological War Room messages into Telegram-style day sections and consecutive
 * sender runs (same role within 5 minutes on the same calendar day), computing per-bubble
 * position flags (`isFirstInRun`, `isLastInRun`, `showIncidentQuote`).
 */
export function groupWarRoomMessages(
  messages: readonly WarRoomMessage[],
  nowIso?: string,
): WarRoomDaySection[] {
  const sections: WarRoomDaySection[] = [];

  for (let i = 0; i < messages.length; i += 1) {
    const curr = messages[i]!;
    const { key: currDayKey, dt: currDt } = toLocalDayKey(curr.timestamp);

    let section = sections[sections.length - 1];
    if (!section || section.dayKey !== currDayKey) {
      section = {
        dayKey: currDayKey,
        dayLabel: formatDayPillLabel(currDt, nowIso),
        items: [],
      };
      sections.push(section);
    }

    const prev = i > 0 ? messages[i - 1] : undefined;
    const next = i + 1 < messages.length ? messages[i + 1] : undefined;

    const sameRunAsPrev = Boolean(
      prev &&
        prev.roleTitle === curr.roleTitle &&
        toLocalDayKey(prev.timestamp).key === currDayKey &&
        Math.abs(Date.parse(curr.timestamp) - Date.parse(prev.timestamp)) <= RUN_MAX_GAP_MS,
    );

    const sameRunAsNext = Boolean(
      next &&
        next.roleTitle === curr.roleTitle &&
        toLocalDayKey(next.timestamp).key === currDayKey &&
        Math.abs(Date.parse(next.timestamp) - Date.parse(curr.timestamp)) <= RUN_MAX_GAP_MS,
    );

    const showIncidentQuote = !sameRunAsPrev || prev?.incidentId !== curr.incidentId;

    section.items.push({
      message: curr,
      isFirstInRun: !sameRunAsPrev,
      isLastInRun: !sameRunAsNext,
      showIncidentQuote,
    });
  }

  return sections;
}
