import type { OfficeWorker } from '../../model/types';
import type { DeploymentCandidate, ScopedWorkerEntry, DeploymentMode } from './types';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { WorkerIncidentActivity } from '../incidentActivity';

export function buildPodDeploymentEntry(
  worker: OfficeWorker,
  candidate: DeploymentCandidate,
  isHoloRelay: boolean,
): ScopedWorkerEntry {
  const deploymentMode: DeploymentMode = isHoloRelay ? 'holo_relay' : 'field';
  const scopedId = isHoloRelay
    ? `holo::${candidate.dept.id}::${worker.workerId}`
    : `${candidate.dept.id}::${worker.workerId}`;

  return {
    scopedId,
    deptId: candidate.dept.id,
    targetId: candidate.dept.targetId,
    baseWorkerId: worker.workerId,
    isHoloRelay,
    deploymentMode,
    worker: {
      ...worker,
      workerId: scopedId,
      baseWorkerId: worker.workerId,
      assignedDeptId: candidate.dept.id,
      assignedTargetId: candidate.dept.targetId,
      deploymentMode,
      isHoloRelay,
      department: candidate.dept.name,
      seatAnchorId: candidate.podStation,
      status: candidate.status,
      activityLabel: candidate.activityLabel,
      activeTaskId: candidate.activeTaskId,
      activeTaskTitle: candidate.activeTaskTitle,
      errorMessage: candidate.errorMessage,
    },
  };
}

export function buildHqEntry(
  worker: OfficeWorker,
  hqDept: FleetDepartment | null,
  hqDeptId: string,
  hqTarget: { targetId: string; activity: WorkerIncidentActivity } | null,
): ScopedWorkerEntry {
  const scopedId = `${hqDeptId}::${worker.workerId}`;
  const liveActivity = hqTarget?.activity;
  const nextStatus = liveActivity?.status ?? worker.status;

  return {
    scopedId,
    deptId: hqDeptId,
    ...(hqTarget ? { targetId: hqTarget.targetId } : {}),
    baseWorkerId: worker.workerId,
    isHoloRelay: false,
    deploymentMode: 'hq',
    worker: {
      ...worker,
      workerId: scopedId,
      baseWorkerId: worker.workerId,
      assignedDeptId: hqDept?.id ?? hqDeptId,
      ...(hqTarget ? { assignedTargetId: hqTarget.targetId } : { assignedTargetId: undefined }),
      deploymentMode: 'hq',
      isHoloRelay: false,
      department: hqDept?.name ?? worker.department,
      status: nextStatus,
      activityLabel: liveActivity?.label ?? worker.activityLabel,
      activeTaskId: liveActivity?.incidentId ?? worker.activeTaskId,
      activeTaskTitle: liveActivity?.incidentTitle ?? worker.activeTaskTitle,
      errorMessage:
        nextStatus === 'error'
          ? (liveActivity?.message ?? worker.errorMessage)
          : undefined,
    },
  };
}

export function toBaseOfficeWorker(entry: ScopedWorkerEntry): OfficeWorker {
  return {
    ...entry.worker,
    workerId: entry.baseWorkerId,
    baseWorkerId: entry.baseWorkerId,
    assignedDeptId: entry.worker.assignedDeptId ?? entry.deptId,
    assignedTargetId: entry.worker.assignedTargetId ?? entry.targetId,
    deploymentMode: entry.deploymentMode,
    isHoloRelay: entry.isHoloRelay,
  };
}
