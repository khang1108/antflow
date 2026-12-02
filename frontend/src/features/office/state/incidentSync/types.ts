import type { WorkerIncidentActivity, IncidentActivityMeta } from '../incidentActivity';
import type { OfficeActivityEntry, ConnectionState } from '../../model/types';
import type { WarRoomMessage } from '../warRoomChat';

export interface SandboxPreparingDetail {
  targetId: string;
  active: boolean;
}

export interface IncidentOfficeSyncResult {
  activityByRole: Record<string, WorkerIncidentActivity>;
  activitiesByTarget: Record<string, Record<string, WorkerIncidentActivity>>;
  recentEventsByRole: Record<string, OfficeActivityEntry[]>;
  warRoomMessages: WarRoomMessage[];
  trackedIncidents: IncidentActivityMeta[];
  connectionState: ConnectionState;
}
