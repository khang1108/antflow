import type { OfficeWorker, WorkerStatus } from '../../model/types';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { ActivitiesByTargetMap, DeploymentCandidate } from './types';
import {
  FIELD_POD_STATION_BY_ROLE,
  isRoleLiveActiveForPod,
  parseTimestampMs,
  isDepartmentDispatchActive,
  FALLBACK_DISPATCH_ROLES,
  formatDepartmentDispatchActivity,
} from './dispatchActivity';
import { roleActivityKey } from '../incidentActivity';

export function collectDeploymentCandidates(
  worker: OfficeWorker,
  hasDepartments: boolean,
  repoDepts: readonly FleetDepartment[],
  activitiesByTarget: ActivitiesByTargetMap | undefined,
  liveFieldByDeptId: ReadonlyMap<string, boolean>,
): DeploymentCandidate[] {
  const podStation = FIELD_POD_STATION_BY_ROLE[worker.role];
  const candidates: DeploymentCandidate[] = [];

  if (podStation && hasDepartments) {
    for (const dept of repoDepts) {
      const targetMap = dept.targetId
        ? activitiesByTarget?.[dept.targetId]
        : undefined;
      const liveActivity = targetMap?.[roleActivityKey(worker.role)];

      if (isRoleLiveActiveForPod(worker.role, liveActivity)) {
        candidates.push({
          dept,
          podStation,
          isLive: true,
          status: liveActivity.status,
          activityLabel: liveActivity.label,
          activeTaskId: liveActivity.incidentId ?? worker.activeTaskId,
          activeTaskTitle: liveActivity.incidentTitle ?? worker.activeTaskTitle,
          errorMessage:
            liveActivity.status === 'error'
              ? (liveActivity.message ?? worker.errorMessage)
              : undefined,
          updatedAtMs:
            parseTimestampMs(liveActivity.updatedAt) ||
            parseTimestampMs(worker.lastUpdatedAt),
        });
        continue;
      }

      const podHasLive = liveFieldByDeptId.get(dept.id) ?? false;
      if (
        !podHasLive &&
        isDepartmentDispatchActive(dept) &&
        FALLBACK_DISPATCH_ROLES.has(worker.role) &&
        worker.status !== 'offline' &&
        worker.status !== 'unknown'
      ) {
        const fallbackStatus: WorkerStatus =
          worker.status === 'idle' || worker.status === 'completed'
            ? 'working'
            : worker.status;
        candidates.push({
          dept,
          podStation,
          isLive: false,
          status: fallbackStatus,
          activityLabel:
            worker.status === 'idle' || worker.status === 'completed'
              ? formatDepartmentDispatchActivity(dept)
              : (worker.activityLabel ?? formatDepartmentDispatchActivity(dept)),
          activeTaskId:
            worker.status === 'idle' || worker.status === 'completed'
              ? undefined
              : worker.activeTaskId,
          activeTaskTitle:
            worker.status === 'idle' || worker.status === 'completed'
              ? undefined
              : worker.activeTaskTitle,
          errorMessage:
            worker.status === 'error' ? worker.errorMessage : undefined,
          updatedAtMs: 0,
        });
      }
    }
  }

  return candidates;
}
