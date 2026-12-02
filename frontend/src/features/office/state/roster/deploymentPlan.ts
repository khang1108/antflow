import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { OfficeWorker } from '../../model/types';
import type {
  ActivitiesByTargetMap,
  CampusDeploymentPlan,
  ScopedWorkerEntry,
  CampusPodSummary,
  ConduitTone,
} from './types';
import {
  DEFAULT_HQ_DEPT_ID,
  hasPodLiveFieldExecution,
  resolveActiveHqTargetActivity,
  compareCandidates,
  isDepartmentDispatchActive,
} from './dispatchActivity';
import { collectDeploymentCandidates } from './deploymentCandidates';
import { buildHqEntry, buildPodDeploymentEntry } from './deploymentEntries';
import { buildPodConduitTone } from './podConduits';

/**
 * Concept C campus deployment planner:
 * Guarantees strictly `workers.length` solid Chibis across Security HQ (`fleet_command`) and
 * all Service Pods (`repo_department`), deploying field specialists into active pods while
 * projecting secondary concurrent pods as `holo_relay` instances.
 */
export function buildCampusDeploymentPlan(
  departments: readonly FleetDepartment[],
  workers: readonly OfficeWorker[],
  activitiesByTarget?: ActivitiesByTargetMap,
): CampusDeploymentPlan {
  const entriesByDeptId = new Map<string, ScopedWorkerEntry[]>();
  const allEntries: ScopedWorkerEntry[] = [];
  const metaByScopedId = new Map<string, ScopedWorkerEntry>();
  const hqWorkerIds = new Set<string>();
  const podSummaryByDeptId = new Map<string, CampusPodSummary>();

  const fleetCommandDept =
    departments.find((d) => d.kind === 'fleet_command') ?? null;
  const repoDepts = departments.filter((d) => d.kind === 'repo_department');
  const hqDeptId = fleetCommandDept?.id ?? DEFAULT_HQ_DEPT_ID;

  for (const dept of departments) {
    entriesByDeptId.set(dept.id, []);
  }
  if (departments.length > 0 && !entriesByDeptId.has(hqDeptId)) {
    entriesByDeptId.set(hqDeptId, []);
  }

  const liveFieldByDeptId = new Map<string, boolean>();
  for (const dept of repoDepts) {
    liveFieldByDeptId.set(
      dept.id,
      hasPodLiveFieldExecution(dept, activitiesByTarget),
    );
  }

  const pushEntry = (entry: ScopedWorkerEntry) => {
    const bucket = entriesByDeptId.get(entry.deptId) ?? [];
    bucket.push(entry);
    entriesByDeptId.set(entry.deptId, bucket);
    allEntries.push(entry);
    metaByScopedId.set(entry.scopedId, entry);
  };

  for (const worker of workers) {
    const candidates = collectDeploymentCandidates(
      worker, departments.length > 0, repoDepts, activitiesByTarget, liveFieldByDeptId,
    );

    if (candidates.length === 0) {
      hqWorkerIds.add(worker.workerId);
      if (departments.length > 0) {
        const hqTarget = resolveActiveHqTargetActivity(
          worker.role,
          repoDepts,
          activitiesByTarget,
        );
        pushEntry(buildHqEntry(worker, fleetCommandDept, hqDeptId, hqTarget));
      }
      continue;
    }

    candidates.sort(compareCandidates);
    const primary = candidates[0]!;
    pushEntry(buildPodDeploymentEntry(worker, primary, false));

    for (let i = 1; i < candidates.length; i++) {
      pushEntry(buildPodDeploymentEntry(worker, candidates[i]!, true));
    }
  }

  let anyRepoConduit = false;
  let hasRoseRepo = false;
  let hasAmberRepo = false;
  let hasSkyRepo = false;

  for (const dept of repoDepts) {
    const entries = entriesByDeptId.get(dept.id) ?? [];
    const solidCount = entries.filter((e) => !e.isHoloRelay).length;
    const holoCount = entries.filter((e) => e.isHoloRelay).length;
    const totalCount = entries.length;
    const hasActiveConduit = totalCount >= 1 || isDepartmentDispatchActive(dept);
    const conduitTone = buildPodConduitTone(dept, entries, hasActiveConduit);

    if (hasActiveConduit) anyRepoConduit = true;
    if (conduitTone === 'rose') hasRoseRepo = true;
    else if (conduitTone === 'amber') hasAmberRepo = true;
    else if (conduitTone === 'sky') hasSkyRepo = true;

    podSummaryByDeptId.set(dept.id, {
      deptId: dept.id,
      targetId: dept.targetId,
      solidCount,
      holoCount,
      totalCount,
      hasActiveConduit,
      conduitTone,
      activeWorkerRoles: entries.map((e) => e.worker.role),
    });
  }

  if (fleetCommandDept) {
    const hqEntries = entriesByDeptId.get(fleetCommandDept.id) ?? [];
    const hasActiveConduit =
      anyRepoConduit || isDepartmentDispatchActive(fleetCommandDept);
    const hasWaitingHq = hqEntries.some((e) => e.worker.status === 'waiting');
    const hasErrorHq = hqEntries.some((e) => e.worker.status === 'error');
    const conduitTone: ConduitTone = !hasActiveConduit
      ? 'idle'
      : hasRoseRepo || hasErrorHq
        ? 'rose'
        : hasAmberRepo ||
            hasWaitingHq ||
            fleetCommandDept.status === 'negotiating'
          ? 'amber'
          : hasSkyRepo
            ? 'sky'
            : 'emerald';

    podSummaryByDeptId.set(fleetCommandDept.id, {
      deptId: fleetCommandDept.id,
      targetId: fleetCommandDept.targetId,
      solidCount: hqEntries.length,
      holoCount: 0,
      totalCount: hqEntries.length,
      hasActiveConduit,
      conduitTone,
      activeWorkerRoles: hqEntries.map((e) => e.worker.role),
    });
  }

  return {
    entriesByDeptId,
    allEntries,
    metaByScopedId,
    hqWorkerIds,
    podSummaryByDeptId,
  };
}
