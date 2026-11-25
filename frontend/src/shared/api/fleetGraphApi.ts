import { httpClient } from '@/shared/auth/authClient';

export type ChannelProtocol = 'http' | 'kafka' | 'mq' | 'grpc' | 'redis' | 'shared_db';

export interface FleetServiceSummary {
  targetId: string;
  files: number;
  entrypoints: number;
  sinks: number;
  externalCalls: number;
}

export interface CrossServiceLink {
  producerServiceId: string;
  consumerServiceId: string;
  protocol: ChannelProtocol;
  channelName: string;
  source: 'declared' | 'static_ast';
  confidence: 'EXTRACTED' | 'INFERRED' | 'AMBIGUOUS';
  producerLocation?: string;
  consumerLocation?: string;
}

export interface FleetDependencyUsage {
  targetId: string;
  callerId: string;
  member?: string;
  location: string;
}

export interface CrossServiceAttackPath {
  producerServiceId: string;
  producerEntry: string;
  protocol: ChannelProtocol;
  channelName: string;
  consumerServiceId: string;
  consumerSink: string;
  consumerGuarded: boolean;
}

export interface FleetKnowledgeGraph {
  services: FleetServiceSummary[];
  crossServiceLinks: CrossServiceLink[];
  fleetDependencyIndex: Record<string, FleetDependencyUsage[]>;
  crossServiceAttackPaths: CrossServiceAttackPath[];
}

export interface FleetGraphResponse {
  orgId: string;
  fleet: FleetKnowledgeGraph;
  report: string;
  cached: boolean;
}

export interface FleetDispatchPlanResponse {
  affectedServices: string[];
  sharedChannels: CrossServiceLink[];
  attackPaths: CrossServiceAttackPath[];
  cveUsages: FleetDependencyUsage[];
}

export const fleetGraphApi = {
  getFleetGraph(refresh = false): Promise<FleetGraphResponse> {
    const qs = refresh ? '?refresh=true' : '';
    return httpClient.get<FleetGraphResponse>(`/security/fleet-graph${qs}`);
  },
  planDispatch(payload: {
    package?: string;
    symbols?: string[];
    targetId?: string;
    channel?: string;
  }): Promise<FleetDispatchPlanResponse> {
    return httpClient.post<FleetDispatchPlanResponse>('/security/fleet-graph/dispatch-plan', payload);
  },
};
