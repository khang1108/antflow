import type {
  AuditScope,
  ChannelProtocol,
  CodeGraphArtifact,
  CodeGraphConfidence,
  CodeGraphEdgeRelation,
  CodeGraphNodeKind,
  RouteInputField,
  SinkCategory,
  TechnicalIoEffect,
} from '../../contracts/types';

export type { RouteInputField, TechnicalIoEffect } from '../../contracts/types';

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
  txScoped?: boolean;
  hasAwaitBetweenReadAndWrite?: boolean;
  ioEffects?: TechnicalIoEffect[];
  inputSchemaName?: string;
  inputSchemaFields?: RouteInputField[];
  forwardedHeaders?: string[];
  forwardedFields?: string[];
  acceptedHeaders?: string[];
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
  txScoped?: boolean;
}

export interface ExtractedImport {
  fromFile: string;
  specifier: string;
  importedNames: Array<{ localName: string; exportedName: string }>;
}

export interface ExtractedReExport {
  fromFile: string;
  specifier: string;
  exportedNames: Array<{ exportedName: string; sourceName: string }>;
}

export interface ExtractedPropertyType {
  ownerId: string;
  propertyName: string;
  typeName: string;
}

export interface ExtractedSchemaDef {
  name: string;
  sourceFile: string;
  line: number;
  kind: 'zod' | 'typebox' | 'joi' | 'class_dto' | 'ts_type' | 'pydantic';
  fields: RouteInputField[];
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
  txScoped?: boolean;
  hasAwaitBetweenReadAndWrite?: boolean;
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
  reExports?: ExtractedReExport[];
  propertyTypes?: ExtractedPropertyType[];
  schemas?: ExtractedSchemaDef[];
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
  | 'sibling_handlers'
  | 'trace_call_chain'
  | 'inspect_route_contract'
  | 'find_shared_io';

export interface DependencyReachabilityFilter {
  package: string;
  symbols: readonly string[];
  symbolsVerified: boolean;
}

export interface TraceCallChainFilter {
  symbolOrRoute: string;
  direction?: 'callees' | 'callers';
  maxDepth?: number;
  crossRepo?: boolean;
}

export interface InspectRouteContractFilter {
  route: string;
}

export interface FindSharedIoFilter {
  resourceId: string;
}

export type CodeGraphQueryInput =
  | { query: CodeGraphQueryMode; filter?: string; limit?: number }
  | { query: 'dependency_reachability'; filter: DependencyReachabilityFilter; limit?: number }
  | { query: 'trace_call_chain'; filter?: string | TraceCallChainFilter; limit?: number }
  | { query: 'inspect_route_contract'; filter?: string | InspectRouteContractFilter; limit?: number }
  | { query: 'find_shared_io'; filter?: string | FindSharedIoFilter; limit?: number };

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
