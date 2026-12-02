import type { WorkerStatus } from '../../model/types';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import { type WorkerIncidentActivity, roleActivityKey } from '../incidentActivity';
import type { ActivitiesByTargetMap, DeploymentCandidate } from './types';

export const FIELD_POD_STATION_BY_ROLE: Readonly<Record<string, string>> = {
  'surface-mapper': 'pod-graphify',
  'Red Team': 'pod-sandbox',
  'Blue Team': 'pod-worktree',
  'containment-reviewer': 'pod-gateway',
  'gatekeeper-reviewer': 'pod-canary',
};

export const FALLBACK_DISPATCH_ROLES: ReadonlySet<string> = new Set([
  'Red Team',
  'Blue Team',
  'surface-mapper',
]);

export const ACTIVE_POD_EXECUTION_STATUSES: ReadonlySet<WorkerStatus> = new Set([
  'working',
  'collaborating',
  'meeting',
  'error',
]);

export const ACTIVE_HQ_TARGET_STATUSES: ReadonlySet<WorkerStatus> = new Set([
  'working',
  'collaborating',
  'meeting',
  'waiting',
  'error',
]);

export const STATUS_PRIORITY: Readonly<Record<WorkerStatus, number>> = {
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

export const DEFAULT_HQ_DEPT_ID = 'dept:fleet-command';

export function isDepartmentDispatchActive(
  dept: FleetDepartment | null | undefined,
): dept is FleetDepartment & { status: 'active' | 'negotiating' } {
  return Boolean(
    dept && (dept.status === 'active' || dept.status === 'negotiating'),
  );
}

export function formatDepartmentDispatchActivity(dept: FleetDepartment): string {
  return `Department ${dept.name}: ${dept.status} dispatch`;
}

export function parseTimestampMs(raw: string | undefined): number {
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isRoleLiveActiveForPod(
  role: string,
  activity: WorkerIncidentActivity | undefined,
): activity is WorkerIncidentActivity {
  if (!activity) return false;
  if (role === 'gatekeeper-reviewer') {
    return activity.status === 'working' || activity.status === 'error';
  }
  return ACTIVE_POD_EXECUTION_STATUSES.has(activity.status);
}

export function hasPodLiveFieldExecution(
  dept: FleetDepartment,
  activitiesByTarget: ActivitiesByTargetMap | undefined,
): boolean {
  if (!dept.targetId || !activitiesByTarget) return false;
  const targetMap = activitiesByTarget[dept.targetId];
  if (!targetMap) return false;

  for (const role of Object.keys(FIELD_POD_STATION_BY_ROLE)) {
    if (isRoleLiveActiveForPod(role, targetMap[roleActivityKey(role)])) {
      return true;
    }
  }
  return false;
}

export function compareCandidates(a: DeploymentCandidate, b: DeploymentCandidate): number {
  const priorityDiff = STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status];
  if (priorityDiff !== 0) return priorityDiff;
  if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
  const timeDiff = b.updatedAtMs - a.updatedAtMs;
  if (timeDiff !== 0) return timeDiff;
  return a.dept.id < b.dept.id ? -1 : a.dept.id > b.dept.id ? 1 : 0;
}

export function resolveActiveHqTargetActivity(
  role: string,
  repoDepts: readonly FleetDepartment[],
  activitiesByTarget: ActivitiesByTargetMap | undefined,
): { targetId: string; activity: WorkerIncidentActivity } | null {
  if (!activitiesByTarget) return null;

  const key = roleActivityKey(role);
  const matches: Array<{ dept: FleetDepartment; targetId: string; activity: WorkerIncidentActivity; updatedAtMs: number }> = [];

  for (const dept of repoDepts) {
    if (!dept.targetId) continue;
    const activity = activitiesByTarget[dept.targetId]?.[key];
    if (!activity || !ACTIVE_HQ_TARGET_STATUSES.has(activity.status)) continue;
    matches.push({
      dept,
      targetId: dept.targetId,
      activity,
      updatedAtMs: parseTimestampMs(activity.updatedAt),
    });
  }

  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const pDiff = STATUS_PRIORITY[b.activity.status] - STATUS_PRIORITY[a.activity.status];
    if (pDiff !== 0) return pDiff;
    const tDiff = b.updatedAtMs - a.updatedAtMs;
    if (tDiff !== 0) return tDiff;
    return a.dept.id < b.dept.id ? -1 : a.dept.id > b.dept.id ? 1 : 0;
  });

  const best = matches[0]!;
  return { targetId: best.targetId, activity: best.activity };
}
