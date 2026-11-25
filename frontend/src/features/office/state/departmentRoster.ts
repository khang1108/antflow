import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { OfficeWorker, WorkerStatus } from '../model/types';

export interface ScopedWorkerEntry {
  scopedId: string;
  deptId: string;
  baseWorkerId: string;
  worker: OfficeWorker;
}

export const ELEVATED_WORK_ROLES: ReadonlySet<string> = new Set([
  'Red Team Operator',
  'Blue Team Engineer',
  'Triage & Hunt Analyst',
]);

export const ELEVATED_WAIT_ROLES: ReadonlySet<string> = new Set(['Arbiter']);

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

export function selectFleetCommandWorkers(
  workers: readonly OfficeWorker[],
): OfficeWorker[] {
  if (workers.length === 0) return [];
  const arbiters = workers.filter((w) => w.role === 'Arbiter').slice(0, 1);
  return arbiters.length > 0 ? arbiters : workers.slice(0, 1);
}

/**
 * Applies department-scoped desk/department metadata and honest status elevation
 * when a department is `active` or `negotiating` while the worker's own runtime
 * status is still `idle`. Shared between 3D campus chibis, OfficeRosterPanel,
 * and OfficeInspectorPanel so they never diverge.
 */
export function elevateWorkerForDepartment(
  worker: OfficeWorker,
  dept: FleetDepartment | null,
): OfficeWorker {
  if (!dept) return worker;

  const dispatchActive = isDepartmentDispatchActive(dept);

  if (dept.kind === 'fleet_command') {
    const elevated = dispatchActive && worker.status === 'idle';
    return {
      ...worker,
      department: dept.name,
      seatAnchorId: 'collab-02',
      deskAnchorId: 'collab-02',
      ...(elevated
        ? {
            status: 'working' as WorkerStatus,
            activityLabel: formatDepartmentDispatchActivity(dept),
            activeTaskId: undefined,
            activeTaskTitle: undefined,
          }
        : {}),
    };
  }

  if (dispatchActive && worker.status === 'idle') {
    let nextStatus: WorkerStatus | null = null;
    if (ELEVATED_WAIT_ROLES.has(worker.role)) {
      nextStatus = 'waiting';
    } else if (ELEVATED_WORK_ROLES.has(worker.role)) {
      nextStatus = 'working';
    }

    if (nextStatus) {
      return {
        ...worker,
        department: dept.name,
        status: nextStatus,
        activityLabel: formatDepartmentDispatchActivity(dept),
        activeTaskId: undefined,
        activeTaskTitle: undefined,
      };
    }
  }

  return {
    ...worker,
    department: dept.name,
  };
}

export function buildScopedWorkersForDepartment(
  dept: FleetDepartment,
  workers: readonly OfficeWorker[],
): ScopedWorkerEntry[] {
  if (workers.length === 0) return [];

  const deptWorkers =
    dept.kind === 'fleet_command'
      ? selectFleetCommandWorkers(workers)
      : workers;

  return deptWorkers.map((baseWorker) => {
    const elevated = elevateWorkerForDepartment(baseWorker, dept);
    const scopedId = `${dept.id}::${baseWorker.workerId}`;
    return {
      scopedId,
      deptId: dept.id,
      baseWorkerId: baseWorker.workerId,
      worker: {
        ...elevated,
        workerId: scopedId,
      },
    };
  });
}

export function resolveVisibleDepartmentWorkers(
  displayWorkers: readonly OfficeWorker[],
  departments: readonly FleetDepartment[],
  activeDepartmentId: string,
): OfficeWorker[] {
  const activeDept =
    departments.find((d) => d.id === activeDepartmentId) ?? null;

  const baseWorkers =
    !activeDept || activeDept.kind === 'repo_department'
      ? displayWorkers
      : selectFleetCommandWorkers(displayWorkers);

  if (activeDept) {
    return baseWorkers.map((worker) =>
      elevateWorkerForDepartment(worker, activeDept),
    );
  }

  // Overview ('all'): reflect active/negotiating repo dispatch if any, else active fleet command on commander
  const activeRepoDept =
    departments.find(
      (d) => d.kind === 'repo_department' && isDepartmentDispatchActive(d),
    ) ?? null;
  if (activeRepoDept) {
    return baseWorkers.map((worker) =>
      elevateWorkerForDepartment(worker, activeRepoDept),
    );
  }

  const activeFleetCmd =
    departments.find(
      (d) => d.kind === 'fleet_command' && isDepartmentDispatchActive(d),
    ) ?? null;
  if (activeFleetCmd) {
    const commanderId = selectFleetCommandWorkers(baseWorkers)[0]?.workerId;
    return baseWorkers.map((worker) =>
      worker.workerId === commanderId
        ? elevateWorkerForDepartment(worker, activeFleetCmd)
        : worker,
    );
  }

  return [...baseWorkers];
}

export function resolveSelectedDepartmentWorker(params: {
  displayWorkers: readonly OfficeWorker[];
  visibleDepartmentWorkers: readonly OfficeWorker[];
  departments: readonly FleetDepartment[];
  activeDepartmentId: string;
  selectedWorkerId: string | null;
  selectedWorkerDeptId: string | null;
}): OfficeWorker | null {
  const {
    displayWorkers,
    visibleDepartmentWorkers,
    departments,
    activeDepartmentId,
    selectedWorkerId,
    selectedWorkerDeptId,
  } = params;

  if (!selectedWorkerId) return null;

  const visibleMatch =
    visibleDepartmentWorkers.find((w) => w.workerId === selectedWorkerId) ??
    null;
  if (!visibleMatch) return null;

  if (activeDepartmentId !== 'all' || !selectedWorkerDeptId) {
    return visibleMatch;
  }

  const clickedDept =
    departments.find((d) => d.id === selectedWorkerDeptId) ?? null;
  const rawWorker =
    displayWorkers.find((w) => w.workerId === selectedWorkerId) ?? null;
  if (!clickedDept || !rawWorker) {
    return visibleMatch;
  }

  return elevateWorkerForDepartment(rawWorker, clickedDept);
}

export function resolvePreferredScopedWorkerId(
  baseWorkerId: string,
  activeDepartmentId: string,
  departments: readonly FleetDepartment[],
  metaByScopedId: ReadonlyMap<string, ScopedWorkerEntry>,
  allEntries: readonly ScopedWorkerEntry[],
): string | null {
  if (activeDepartmentId !== 'all') {
    const candidate = `${activeDepartmentId}::${baseWorkerId}`;
    return metaByScopedId.has(candidate) ? candidate : null;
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

  const activeCmd = departments.find(
    (dept) =>
      dept.kind === 'fleet_command' &&
      isDepartmentDispatchActive(dept) &&
      metaByScopedId.has(`${dept.id}::${baseWorkerId}`),
  );
  if (activeCmd) {
    return `${activeCmd.id}::${baseWorkerId}`;
  }

  for (const entry of allEntries) {
    if (entry.baseWorkerId === baseWorkerId) {
      return entry.scopedId;
    }
  }
  return null;
}
