import { httpClient } from '@/shared/auth/authClient';
import type { CrossServiceAttackPath, CrossServiceLink } from './fleetGraphApi';
import type { LlmReasoningEffortDto } from './integrationsApi';

export type DepartmentStatus = 'idle' | 'active' | 'negotiating';

export interface FleetDepartment {
  id: string;
  name: string;
  displayName?: string;
  kind: 'fleet_command' | 'repo_department';
  targetId?: string;
  language?: 'node_ts' | 'python' | 'other';
  status: DepartmentStatus;
  workers: Array<{ role: string; effort: LlmReasoningEffortDto }>;
}

export type NegotiationMessageKind = 'proposal' | 'ack' | 'counter' | 'agreed';

export interface NegotiationMessage {
  id: string;
  fromDepartmentId: string;
  kind: NegotiationMessageKind;
  body: string;
  channelRef?: string;
  createdAt: string;
}

export interface FleetIncident {
  id: string;
  orgId: string;
  title: string;
  status: 'dispatched' | 'negotiating' | 'agreed';
  affectedDepartments: string[];
  sharedChannels: CrossServiceLink[];
  attackPaths: CrossServiceAttackPath[];
  negotiationThread: NegotiationMessage[];
  createdAt: string;
}

export const fleetCoordinationApi = {
  listDepartments(): Promise<{ departments: FleetDepartment[] }> {
    return httpClient.get<{ departments: FleetDepartment[] }>('/security/fleet/departments');
  },
  listIncidents(): Promise<{ incidents: FleetIncident[] }> {
    return httpClient.get<{ incidents: FleetIncident[] }>('/security/fleet/incidents');
  },
  dispatchIncident(payload: {
    title: string;
    package?: string;
    symbols?: string[];
    targetId?: string;
    channel?: string;
  }): Promise<{ incident: FleetIncident }> {
    return httpClient.post<{ incident: FleetIncident }>('/security/fleet/incidents/dispatch', payload);
  },
  postNegotiationMessage(
    incidentId: string,
    payload: {
      fromDepartmentId: string;
      kind: NegotiationMessageKind;
      body: string;
      channelRef?: string;
    },
  ): Promise<{ incident: FleetIncident }> {
    return httpClient.post<{ incident: FleetIncident }>(
      `/security/fleet/incidents/${encodeURIComponent(incidentId)}/negotiate`,
      payload,
    );
  },
};
