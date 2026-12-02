import type { WorkerIncidentActivity } from '../incidentActivity';
import type { OfficeWorker, WorkerStatus, StageRoomId } from '../../model/types';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';

export type DeploymentMode = 'hq' | 'field' | 'holo_relay';

export type ConduitTone = 'emerald' | 'amber' | 'rose' | 'sky' | 'idle';

export type TargetActivityByRole = Readonly<Record<string, WorkerIncidentActivity>>;

export type ActivitiesByTargetMap = Readonly<Record<string, TargetActivityByRole>>;

export interface ScopedWorkerEntry {
  scopedId: string;
  deptId: string;
  targetId?: string;
  baseWorkerId: string;
  isHoloRelay: boolean;
  deploymentMode: DeploymentMode;
  worker: OfficeWorker;
}

export interface CampusPodSummary {
  deptId: string;
  targetId?: string;
  solidCount: number;
  holoCount: number;
  totalCount: number;
  hasActiveConduit: boolean;
  conduitTone: ConduitTone;
  activeWorkerRoles: string[];
}

export interface CampusDeploymentPlan {
  entriesByDeptId: ReadonlyMap<string, ScopedWorkerEntry[]>;
  allEntries: ScopedWorkerEntry[];
  metaByScopedId: ReadonlyMap<string, ScopedWorkerEntry>;
  hqWorkerIds: ReadonlySet<string>;
  podSummaryByDeptId: ReadonlyMap<string, CampusPodSummary>;
}

export interface DeploymentCandidate {
  dept: FleetDepartment;
  podStation: string;
  isLive: boolean;
  status: WorkerStatus;
  activityLabel: string | undefined;
  activeTaskId: string | undefined;
  activeTaskTitle: string | undefined;
  errorMessage: string | undefined;
  updatedAtMs: number;
}

export interface StageRoomSummary {
  roomId: StageRoomId;
  workerCount: number;
  activeCount: number;
  active: boolean;
  tone: ConduitTone;
  workerIds: string[];
  activeTargetIds: string[];
}

export interface WorkflowStagePlan {
  workers: OfficeWorker[];
  summaryByRoomId: ReadonlyMap<StageRoomId, StageRoomSummary>;
  roomByWorkerId: ReadonlyMap<string, StageRoomId>;
  workersByRoomId: ReadonlyMap<StageRoomId, OfficeWorker[]>;
}
