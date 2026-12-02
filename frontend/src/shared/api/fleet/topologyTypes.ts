
export type ChannelProtocol = 'http' | 'kafka' | 'mq' | 'grpc' | 'redis' | 'shared_db';

export type SecurityGraphLens =
  | 'attack_surface'
  | 'cve_reachability'
  | 'shared_state'
  | 'hubs_blast_radius';

export type CodeGraphNodeKind =
  | 'file'
  | 'class'
  | 'function'
  | 'entry_http'
  | 'entry_bridge'
  | 'entry_ai_tool'
  | 'middleware'
  | 'sink'
  | 'state_store'
  | 'channel';

export type CodeGraphEdgeRelation =
  | 'imports'
  | 'contains'
  | 'calls'
  | 'mounts'
  | 'guarded_by'
  | 'reads_state'
  | 'writes_state'
  | 'reaches_sink'
  | 'publishes_to'
  | 'consumes_from';

export type CodeGraphConfidence = 'EXTRACTED' | 'INFERRED' | 'AMBIGUOUS';

export type SinkCategory =
  | 'SINK_LEDGER_WRITE'
  | 'SINK_DB_QUERY'
  | 'SINK_HTTP_OUTBOUND'
  | 'SINK_REDIRECT'
  | 'SINK_FS_ARCHIVE'
  | 'SINK_LLM_PROMPT'
  | 'SINK_AUTH_VERIFY'
  | 'SINK_VULN_DEP_CALL';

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
  confidence: CodeGraphConfidence;
  producerLocation?: string;
  consumerLocation?: string;
  trustGap?: boolean;
  forwardedIdentityHeaders?: string[];
  forwardedIdentityFields?: string[];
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
  trustGap?: boolean;
  forwardedIdentityHeaders?: string[];
  forwardedIdentityFields?: string[];
}

export interface CrossServiceTrustGap {
  producerServiceId: string;
  producerEntry?: string;
  consumerServiceId: string;
  channelName?: string;
  consumerRoute?: string;
  protocol: ChannelProtocol;
  reason: string;
  forwardedIdentityHeaders?: string[];
  forwardedIdentityFields?: string[];
  acceptedIdentityInputs?: string[];
  consumerGuarded?: boolean;
  producerLocation?: string;
  consumerLocation?: string;
}

export type FleetGraphQueryInput =
  | { query: 'overview' }
  | { query: 'related_services'; targetId?: string; channel?: string }
  | { query: 'cve_impact'; package: string; symbols?: readonly string[] }
  | { query: 'cross_service_attack_paths'; targetId?: string }
  | { query: 'trust_gaps'; targetId?: string };

export interface FleetKnowledgeGraph {
  services: FleetServiceSummary[];
  crossServiceLinks: CrossServiceLink[];
  fleetDependencyIndex: Record<string, FleetDependencyUsage[]>;
  crossServiceAttackPaths: CrossServiceAttackPath[];
  trustGaps?: CrossServiceTrustGap[];
}

export type FleetKnowledgeGraphDto = FleetKnowledgeGraph;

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
