import type { OfficeWorker } from '../../model/types';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { ActivitiesByTargetMap, ScopedWorkerEntry } from './types';
import { buildCampusDeploymentPlan } from './deploymentPlan';
import { toBaseOfficeWorker } from './deploymentEntries';
import { DEFAULT_HQ_DEPT_ID } from './dispatchActivity';

export function resolveVisibleDepartmentWorkers(
  displayWorkers: readonly OfficeWorker[],
  departments: readonly FleetDepartment[],
  activeDepartmentId: string,
  activitiesByTarget?: ActivitiesByTargetMap,
): OfficeWorker[] {
  if (activeDepartmentId === 'all') {
    if (departments.length === 0) {
      return displayWorkers.map((worker) => ({
        ...worker,
        baseWorkerId: worker.workerId,
        assignedDeptId: worker.assignedDeptId,
        assignedTargetId: worker.assignedTargetId,
        deploymentMode: worker.deploymentMode ?? 'hq',
        isHoloRelay: false,
      }));
    }

    const plan = buildCampusDeploymentPlan(
      departments,
      displayWorkers,
      activitiesByTarget,
    );
    const solidByBaseId = new Map<string, ScopedWorkerEntry>();
    for (const entry of plan.allEntries) {
      if (!entry.isHoloRelay) {
        solidByBaseId.set(entry.baseWorkerId, entry);
      }
    }

    return displayWorkers.map((worker) => {
      const solid = solidByBaseId.get(worker.workerId);
      return solid
        ? toBaseOfficeWorker(solid)
        : {
            ...worker,
            baseWorkerId: worker.workerId,
            deploymentMode: 'hq',
            isHoloRelay: false,
          };
    });
  }

  const matchedDept =
    departments.find((d) => d.id === activeDepartmentId) ??
    (activeDepartmentId === 'fleet-command'
      ? departments.find((d) => d.kind === 'fleet_command')
      : undefined) ??
    null;

  const plan = buildCampusDeploymentPlan(
    departments,
    displayWorkers,
    activitiesByTarget,
  );

  if (
    activeDepartmentId === 'fleet-command' ||
    matchedDept?.kind === 'fleet_command'
  ) {
    const hqDeptId = matchedDept?.id ?? DEFAULT_HQ_DEPT_ID;
    const entries = plan.entriesByDeptId.get(hqDeptId) ?? [];
    return entries.filter((e) => !e.isHoloRelay).map(toBaseOfficeWorker);
  }

  if (!matchedDept) {
    return [];
  }

  const podEntries = plan.entriesByDeptId.get(matchedDept.id) ?? [];
  return podEntries.map(toBaseOfficeWorker);
}
