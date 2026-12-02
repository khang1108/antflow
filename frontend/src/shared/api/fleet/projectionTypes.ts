import type { ChannelProtocol, SecurityGraphLens, CodeGraphNodeKind, CodeGraphEdgeRelation, CodeGraphConfidence, SinkCategory } from './topologyTypes';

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
