import type { ConnectionState, OfficeWorker } from '../../model/types';
import type { IncidentActivityMeta, WorkerIncidentActivity } from '../../state/incidentActivity';
import type { WarRoomMessage } from '../../state/warRoomChat';

export interface WarRoomChatPanelProps {
  messages: readonly WarRoomMessage[];
  trackedIncidents: readonly IncidentActivityMeta[];
  roleFilter: string | null;
  onClearRoleFilter: () => void;
  onSelectRoleFilter?: (roleTitle: string | null) => void;
  onOpenIncident: (incidentId: string) => void;
  workers?: readonly OfficeWorker[];
  activityByRole?: Readonly<Record<string, WorkerIncidentActivity>>;
  connectionState?: ConnectionState;
  inspectorOpen?: boolean;
}
