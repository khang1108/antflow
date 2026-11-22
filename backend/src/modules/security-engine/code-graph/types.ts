import type {
  AuditScope,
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
}

export interface SecurityCodeGraph {
  artifact: CodeGraphArtifact;
  nodes: RawCodeGraphNode[];
  edges: RawCodeGraphEdge[];
}

export type CodeGraphQueryMode =
  | 'overview'
  | 'attack_paths'
  | 'middleware_chain'
  | 'shared_state'
  | 'god_nodes'
  | 'blast_radius'
  | 'search_symbol';

export interface CodeGraphQueryInput {
  query: CodeGraphQueryMode;
  filter?: string;
  limit?: number;
}

export interface BuildCodeGraphOptions {
  workspaceRoot: string;
  targetId: string;
  auditScope: AuditScope;
  baseRef?: string;
  diffChangedFiles?: readonly string[];
  includeTests?: boolean;
}
