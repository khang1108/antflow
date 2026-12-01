import type { RequestContext } from '../../../core/context';
import { ConflictError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import type { TargetManifest } from '../../../contracts/types';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import type { AuditRunRecord, StartAuditInput } from './audits.schemas';
import type { AuditService } from './audits.service';

export const AUDIT_SCHEDULER_INTERVAL_MS = 10 * 60_000;
/** Scheduled runs start in the 02:00 hour, server-local time. */
export const SCHEDULED_AUDIT_HOUR = 2;
const NIGHTLY_MIN_GAP_MS = 20 * 60 * 60_000;
const WEEKLY_MIN_GAP_MS = 6 * 24 * 60 * 60_000;

export type AuditSchedule = TargetManifest['auditSchedule'];

/**
 * Pure decision: should this target audit itself now, and how?
 * - `nightly_diff`: in the 02:00 hour, at most once per night, diffed against the last audited
 *   commit (a full audit when nothing was ever audited, so the first night has a baseline).
 * - `weekly_full`: Sundays in the 02:00 hour, at most once per week.
 * Never while a run of the target is in flight.
 */
export function dueAudit(
  schedule: AuditSchedule,
  now: Date,
  runs: readonly Pick<AuditRunRecord, 'status' | 'trigger' | 'startedAt' | 'headCommit'>[],
): Pick<StartAuditInput, 'auditScope' | 'baseRef'> | null {
  if (schedule === 'off') return null;
  if (now.getHours() !== SCHEDULED_AUDIT_HOUR) return null;
  if (runs.some((run) => run.status === 'running')) return null;
  const lastScheduled = runs
    .filter((run) => run.trigger === 'scheduled')
    .reduce<number | null>((latest, run) => Math.max(latest ?? 0, Date.parse(run.startedAt)), null);
  const sinceLast = lastScheduled === null ? Number.POSITIVE_INFINITY : now.getTime() - lastScheduled;

  if (schedule === 'weekly_full') {
    if (now.getDay() !== 0 || sinceLast < WEEKLY_MIN_GAP_MS) return null;
    return { auditScope: 'full_service' };
  }
  if (sinceLast < NIGHTLY_MIN_GAP_MS) return null;
  const lastAudited = [...runs]
    .filter((run) => run.status === 'completed' && run.headCommit)
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0];
  return lastAudited?.headCommit
    ? { auditScope: 'diff_scoped', baseRef: lastAudited.headCommit }
    : { auditScope: 'full_service' };
}

export interface AuditSchedulerDeps {
  targets: { listAll(): Promise<SecurityTargetRecord[]> };
  runs: { list(orgId: string, options: { targetId?: string; systemId?: string; limit: number }): Promise<AuditRunRecord[]> };
  /** §14.6: the system a target belongs to; members of one system share one schedule history. */
  systemOf?: (orgId: string, targetId: string) => Promise<string>;
  audits: Pick<AuditService, 'start'>;
  clock: Clock;
  log?: (line: string) => void;
}

function systemCtx(orgId: string, targetId: string, nowIso: string): RequestContext {
  return { orgId, actorId: 'system:audit-scheduler', correlationId: `audit_schedule_${targetId}_${nowIso}`.slice(0, 200) };
}

/** Starts due scheduled audits through `AuditService.start` (same lock, worker gate and cost path). */
export function createAuditScheduler(deps: AuditSchedulerDeps, intervalMs = AUDIT_SCHEDULER_INTERVAL_MS) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<string[]> | undefined;

  async function runTick(): Promise<string[]> {
    const now = deps.clock.now();
    const started: string[] = [];
    const systemsSeen = new Set<string>();
    for (const target of await deps.targets.listAll()) {
      const schedule = target.auditSchedule ?? target.manifest.auditSchedule;
      if (schedule === 'off') continue;
      try {
        // One audit per system: a system already handled this tick is skipped, and the schedule
        // history is the system's (any member's run counts), plus the target's pre-system runs.
        const systemId = deps.systemOf ? await deps.systemOf(target.orgId, target.targetId) : null;
        if (systemId) {
          if (systemsSeen.has(`${target.orgId}:${systemId}`)) continue;
          systemsSeen.add(`${target.orgId}:${systemId}`);
        }
        const history = await deps.runs.list(target.orgId, { targetId: target.targetId, limit: 20 });
        const systemRuns = systemId ? await deps.runs.list(target.orgId, { systemId, limit: 20 }) : [];
        const runs = [...new Map([...history, ...systemRuns].map((r) => [r.id, r])).values()];
        const due = dueAudit(schedule, now, runs);
        if (!due) continue;
        const result = await deps.audits.start(
          systemCtx(target.orgId, target.targetId, now.toISOString()),
          { targetId: target.targetId, ...due },
          { trigger: 'scheduled' },
        );
        started.push(result.auditRunId);
        deps.log?.(`audit-scheduler: ${schedule} ${due.auditScope} audit of ${target.targetId} started`);
      } catch (error) {
        // A manual run that started meanwhile wins; anything else is retried next tick.
        if (!(error instanceof ConflictError)) deps.log?.(`audit-scheduler: could not start an audit of ${target.targetId}`);
      }
    }
    return started;
  }

  async function tick(): Promise<string[]> {
    if (running) return [];
    running = runTick();
    try {
      return await running;
    } finally {
      running = undefined;
    }
  }

  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => void tick().catch(() => undefined), intervalMs);
      timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await running?.catch(() => undefined);
    },
  };
}
