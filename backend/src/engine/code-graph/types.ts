import type {
  AuditScope,
  ChannelProtocol,
  CodeGraphArtifact,
  CodeGraphConfidence,
  CodeGraphEdgeRelation,
  CodeGraphNodeKind,
  SinkCategory,
} from '../contracts/types';

export type DetectedFileLanguage = 'ts_js' | 'python' | 'other';

export interface DetectedRepoFile {
  relativePath: string;
  absolutePath: string;
  language: DetectedFileLanguage;
  isTest: boolean;
}

export interface DetectRepoResult {
  workspaceRootReal: string;
  files: DetectedRepoFile[];
  diffChangedFiles: string[];
}

export interface GraphNodeMetadata {
  httpMethod?: string;
  routePath?: string;
  routerVar?: string;
  sinkCategory?: SinkCategory;
  storeName?: string;
  hasAtomicLockHint?: boolean;
  guardName?: string;
  enclosingFunctionId?: string;
  channelProtocol?: ChannelProtocol;
  channelName?: string;
  signatureSummary?: string;
}

export interface RawCodeGraphNode {
  id: string;
  label: string;
  kind: CodeGraphNodeKind;
  sourceFile: string;
  line: number;
  metadata?: GraphNodeMetadata;
}

export interface RawCodeGraphEdge {
  source: string;
  target: string;
  relation: CodeGraphEdgeRelation;
  confidence: CodeGraphConfidence;
  location?: string;
}

export interface ExtractedImport {
  fromFile: string;
  specifier: string;
  importedNames: Array<{ localName: string; exportedName: string }>;
}

export interface RouterMountHint {
  mountFile: string;
  mountLine: number;
  mountFunctionId: string;
  parentRouterName: string;
  prefix: string;
  childTargetHint: string;
  middlewares: string[];
}

export interface UnresolvedCallHint {
  callerId: string;
  calleeName: string;
  qualifier?: string;
  location: string;
}

export interface StateAccessHint {
  callerId: string;
  storeName: string;
  line: number;
  hasAtomicLockHint: boolean;
}

/**
 * A call (or function-value reference) to a member of an external npm package, recorded
 * at extraction time so dependency reachability can be answered after the merge step.
 */
export interface ExternalPackageCall {
  callerId: string;
  packageName: string;
  member?: string;
  location: string;
}

export interface FileExtraction {
  relativePath: string;
  language: 'ts_js' | 'python';
  nodes: RawCodeGraphNode[];
  edges: RawCodeGraphEdge[];
  imports: ExtractedImport[];
  mounts: RouterMountHint[];
  unresolvedCalls: UnresolvedCallHint[];
  writesState: StateAccessHint[];
  readsState: StateAccessHint[];
  externalCalls?: ExternalPackageCall[];
}

export interface SecurityCodeGraph {
  artifact: CodeGraphArtifact;
  nodes: RawCodeGraphNode[];
  edges: RawCodeGraphEdge[];
  externalCalls: ExternalPackageCall[];
}

export type CodeGraphQueryMode =
  | 'overview'
  | 'attack_paths'
  | 'middleware_chain'
  | 'shared_state'
  | 'god_nodes'
  | 'blast_radius'
  | 'search_symbol'
  | 'symbol_skeleton'
  | 'sibling_handlers';

export interface DependencyReachabilityFilter {
  package: string;
  symbols: readonly string[];
  symbolsVerified: boolean;
}

export type CodeGraphQueryInput =
  | { query: CodeGraphQueryMode; filter?: string; limit?: number }
  | { query: 'dependency_reachability'; filter: DependencyReachabilityFilter; limit?: number };

export interface BuildCodeGraphOptions {
  workspaceRoot: string;
  targetId: string;
  auditScope: AuditScope;
  baseRef?: string;
  diffChangedFiles?: readonly string[];
  includeTests?: boolean;
  sourceRoots?: readonly string[];
  envFile?: string;
  /** Optional secret-redacted env map from AntFlow's vaulted target .env config. */
  envOverrides?: Readonly<Record<string, string>>;
}
