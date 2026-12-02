import type { WorkerStatus, StageRoomId } from '../../model/types';
import type { IncidentStatus } from '@contracts/index';

export interface WorkerIncidentActivity {
  status: WorkerStatus;
  label: string;
  stageRoom?: StageRoomId;
  preferredAnchorId?: string;
  message?: string;
  incidentId?: string;
  incidentTitle?: string;
  targetId?: string;
  updatedAt?: string;
}

export interface IncidentActivityMeta {
  incidentId?: string;
  incidentTitle?: string;
  incidentStatus?: IncidentStatus;
  targetId?: string;
  updatedAt?: string;
}

export interface Activity extends WorkerIncidentActivity {
  atMs: number;
}

export type SetActive = (
  roleTitle: string,
  status: WorkerStatus,
  label: string,
  atMs: number,
  stageRoom: StageRoomId,
  preferredAnchorId?: string,
) => void;

export type SetOutcome = (
  roleTitle: string,
  status: WorkerStatus,
  label: string,
  atMs: number,
  stageRoom: StageRoomId,
  message?: string,
  preferredAnchorId?: string,
) => void;

export type ClearActive = (roleTitle?: string) => void;
