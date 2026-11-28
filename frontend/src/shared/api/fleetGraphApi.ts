import { httpClient } from '@/shared/auth/authClient';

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

export interface ProjectedGraphNode {
  id: string;
  label: string;
  kind: CodeGraphNodeKind;
  sourceFile: string;
  line: number;
  rank: number;
  badges: string[];
  guarded?: boolean;
  shieldStatus?: 'active' | 'pending_approval' | 'none';
  inDiffBlastRadius?: boolean;
  peerServiceId?: string;
  metadata?: {
    httpMethod?: string;
    routePath?: string;
    sinkCategory?: SinkCategory;
    storeName?: string;
    hasAtomicLockHint?: boolean;
    txScoped?: boolean;
    hasAwaitBetweenReadAndWrite?: boolean;
    ioEffects?: Array<string | { kind: string; target?: string; line?: number }>;
    inputSchemaName?: string;
    inputSchemaFields?: Array<{
      name: string;
      type?: string;
      location?: string;
      source?: string;
      required?: boolean;
    }>;
    acceptedHeaders?: string[];
    forwardedHeaders?: string[];
    forwardedFields?: string[];
    signatureSummary?: string;
    guardName?: string;
    channelProtocol?: ChannelProtocol;
    channelName?: string;
  };
}

export interface ProjectedGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: CodeGraphEdgeRelation;
  confidence: CodeGraphConfidence;
  location?: string;
  highlighted: boolean;
}

export interface CodeGraphArtifactSummary {
  targetId: string;
  auditScope: 'full_service' | 'diff_scoped';
  godNodes: Array<{ id: string; label: string; edges: number; kind?: CodeGraphNodeKind; sourceFile?: string }>;
  attackPaths: Array<{
    entrypoint: string;
    sink: string;
    guards: string[];
    sharedStateWith: string[];
    filesInPath: string[];
    sinkCategory?: SinkCategory;
    hopCount?: number;
    txScoped?: boolean;
    ioEffects?: Array<string | { kind: string; target?: string; line?: number }>;
  }>;
  sharedStateContention: Array<{
    storeName: string;
    storeId: string;
    writers: Array<{
      entrypoint: string;
      file: string;
      line: number;
      hasAtomicLockHint: boolean;
      txScoped?: boolean;
      hasAwaitBetweenReadAndWrite?: boolean;
    }>;
  }>;
  surprisingConnections: Array<{
    source: string;
    target: string;
    relation: CodeGraphEdgeRelation;
    confidence: CodeGraphConfidence;
    sourceFile: string;
    targetFile: string;
  }>;
  diffBlastRadiusFiles: string[];
}

export interface TargetCodeGraphResponse {
  orgId: string;
  targetId: string;
  language: 'node_ts' | 'python' | 'other';
  lens: SecurityGraphLens;
  cached: boolean;
  truncated: boolean;
  stats: {
    totalNodesInRepo: number;
    totalEdgesInRepo: number;
    shownNodes: number;
    shownEdges: number;
    entrypoints: number;
    sinks: number;
    unguardedAttackPaths: number;
    raceCandidates: number;
  };
  reachabilitySummary: {
    package: string;
    pathCount: number;
    conservativeFallbackUsed: boolean;
  } | null;
  nodes: ProjectedGraphNode[];
  edges: ProjectedGraphEdge[];
  artifact: CodeGraphArtifactSummary;
}

export interface TargetCodeSnippetResponse {
  targetId: string;
  relativePath: string;
  focusLine: number;
  startLine: number;
  endLine: number;
  lines: Array<{
    lineNumber: number;
    text: string;
  }>;
}

export const fleetGraphApi = {
  getFleetGraph(refresh = false): Promise<FleetGraphResponse> {
    const qs = refresh ? '?refresh=true' : '';
    return httpClient.get<FleetGraphResponse>(`/security/fleet-graph${qs}`);
  },
  queryFleetGraph(payload: FleetGraphQueryInput): Promise<unknown> {
    return httpClient.post<unknown>('/security/fleet-graph/query', payload);
  },
  planDispatch(payload: {
    package?: string;
    symbols?: string[];
    targetId?: string;
    channel?: string;
  }): Promise<FleetDispatchPlanResponse> {
    return httpClient.post<FleetDispatchPlanResponse>('/security/fleet-graph/dispatch-plan', payload);
  },
  getTargetCodeGraph(
    targetId: string,
    params: {
      lens?: SecurityGraphLens;
      incidentId?: string;
      package?: string;
      symbols?: string;
      includeGuarded?: boolean;
      refresh?: boolean;
    },
  ): Promise<TargetCodeGraphResponse> {
    const search = new URLSearchParams();
    if (params.lens) search.set('lens', params.lens);
    if (params.incidentId) search.set('incidentId', params.incidentId);
    if (params.package) search.set('package', params.package);
    if (params.symbols) search.set('symbols', params.symbols);
    if (params.includeGuarded !== undefined) {
      search.set('includeGuarded', String(params.includeGuarded));
    }
    if (params.refresh) search.set('refresh', 'true');
    const qs = search.toString();
    return httpClient.get<TargetCodeGraphResponse>(
      `/security/targets/${encodeURIComponent(targetId)}/code-graph${qs ? `?${qs}` : ''}`,
    );
  },
  getTargetCodeSnippet(
    targetId: string,
    params: { relativePath: string; line?: number; contextLines?: number },
  ): Promise<TargetCodeSnippetResponse> {
    const search = new URLSearchParams({
      relativePath: params.relativePath,
      line: String(params.line ?? 1),
      contextLines: String(params.contextLines ?? 10),
    });
    return httpClient.get<TargetCodeSnippetResponse>(
      `/security/targets/${encodeURIComponent(targetId)}/code-snippet?${search.toString()}`,
    );
  },
};
