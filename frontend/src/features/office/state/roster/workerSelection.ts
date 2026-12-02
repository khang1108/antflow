import type { OfficeWorker } from '../../model/types';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { ActivitiesByTargetMap, ScopedWorkerEntry } from './types';
import { buildCampusDeploymentPlan } from './deploymentPlan';
import { toBaseOfficeWorker } from './deploymentEntries';
import { isDepartmentDispatchActive } from './dispatchActivity';

export function stripScopedWorkerPrefix(workerId: string): string {
  const idx = workerId.lastIndexOf('::');
  return idx >= 0 ? workerId.slice(idx + 2) : workerId;
}

export function resolveSelectedDepartmentWorker(params: {
  displayWorkers: readonly OfficeWorker[];
  visibleDepartmentWorkers: readonly OfficeWorker[];
  departments: readonly FleetDepartment[];
  activeDepartmentId: string;
  selectedWorkerId: string | null;
  selectedWorkerDeptId: string | null;
  activitiesByTarget?: ActivitiesByTargetMap;
}): OfficeWorker | null {
  const {
    displayWorkers,
    visibleDepartmentWorkers,
    departments,
    activeDepartmentId,
    selectedWorkerId,
    selectedWorkerDeptId,
    activitiesByTarget,
  } = params;

  if (!selectedWorkerId) return null;

  const normalizedSelectedId = stripScopedWorkerPrefix(selectedWorkerId);
  const visibleMatch =
    visibleDepartmentWorkers.find(
      (w) =>
        w.workerId === selectedWorkerId ||
        w.baseWorkerId === normalizedSelectedId ||
        w.workerId === normalizedSelectedId,
    ) ?? null;
  if (!visibleMatch) return null;

  const baseWorkerId = visibleMatch.baseWorkerId ?? visibleMatch.workerId;

  if (activeDepartmentId === 'all' && selectedWorkerDeptId && departments.length > 0) {
    const plan = buildCampusDeploymentPlan(
      departments,
      displayWorkers,
      activitiesByTarget,
    );
    const deptMatch = (plan.entriesByDeptId.get(selectedWorkerDeptId) ?? []).find(
      (entry) => entry.baseWorkerId === baseWorkerId,
    );
    if (deptMatch) {
      return toBaseOfficeWorker(deptMatch);
    }
  }

  return {
    ...visibleMatch,
    workerId: baseWorkerId,
    baseWorkerId,
    deploymentMode: visibleMatch.deploymentMode ?? 'hq',
    isHoloRelay: visibleMatch.isHoloRelay ?? false,
  };
}

export function resolvePreferredScopedWorkerId(
  baseWorkerId: string,
  activeDepartmentId: string,
  departments: readonly FleetDepartment[],
  metaByScopedId: ReadonlyMap<string, ScopedWorkerEntry>,
  allEntries: readonly ScopedWorkerEntry[],
): string | null {
  if (activeDepartmentId !== 'all') {
    const solidCandidate = `${activeDepartmentId}::${baseWorkerId}`;
    if (metaByScopedId.has(solidCandidate)) {
      return solidCandidate;
    }
    const holoCandidate = `holo::${activeDepartmentId}::${baseWorkerId}`;
    if (metaByScopedId.has(holoCandidate)) {
      return holoCandidate;
    }
    return null;
  }

  const activeRepo = departments.find(
    (dept) =>
      dept.kind === 'repo_department' &&
      isDepartmentDispatchActive(dept) &&
      metaByScopedId.has(`${dept.id}::${baseWorkerId}`),
  );
  if (activeRepo) {
    return `${activeRepo.id}::${baseWorkerId}`;
  }

  const primarySolid = allEntries.find(
    (entry) => entry.baseWorkerId === baseWorkerId && !entry.isHoloRelay,
  );
  if (primarySolid) {
    return primarySolid.scopedId;
  }

  const fallbackAny = allEntries.find(
    (entry) => entry.baseWorkerId === baseWorkerId,
  );
  return fallbackAny ? fallbackAny.scopedId : null;
}
