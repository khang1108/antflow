import { existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { tool } from 'ai';
import { z } from 'zod';
import { invokeTelemetryHook } from '../../../integrations/llm/costRecorder';
import type { ModelCallSettings } from '../../../integrations/llm/modelRegistry';
import type { SecurityCodeGraph } from '../../../engine/code-graph/types';
import {
  threatModelArtifactSchema,
  type SinkCategory,
  type TargetLanguage,
  type ThreatModelArtifact,
} from '../../../engine/contracts/types';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import { isBlockedSensitivePath, resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import {
  applyScratchpadPatch,
  createEmptyScratchpad,
  runWorkerLoop,
  type InvestigationScratchpad,
  type WorkerHaltedReason,
} from '../../harness/agentHarness';
import {
  renderArchitectureMemoryBlock,
  type TargetArchitectureProfile,
} from '../../harness/architectureMemory';
import { createSecurityTools, type SecurityToolsContext } from '../../harness/tools';

export type ReconExecutionMode = 'single' | 'hierarchical' | 'auto';

export type ReconTrackId =
  | 'auth_guard_surface'
  | 'state_contention_surface'
  | 'external_io_surface'
  | 'diff_channel_surface'
  | 'general_surface';

export interface ReconInvestigationTrack {
  trackId: ReconTrackId;
  title: string;
  focusDescription: string;
  entrypoints: Array<{ label: string; file: string; line: number; guards: string[] }>;
  candidateFiles: string[];
  attackPaths: Array<{
    entrypoint: string;
    sink: string;
    sinkCategory?: string;
    txScoped?: boolean;
    guards: string[];
    filesInPath: string[];
  }>;
  sharedStateStores: Array<{
    storeName: string;
    writersCount: number;
    unlockedWritersCount: number;
    files: string[];
  }>;
}

export type ReconUsageHandler = (entry: {
  role: string;
  inputTokens: number;
  outputTokens: number;
}) => Promise<void> | void;

export interface ReconDiagnostics {
  steps: number;
  emitAttempts: number;
  /** Validation errors of rejected emits, clipped; never tool outputs (they may echo code). */
  emitErrors: string[];
}

export const emitTrackFindingsSchema = z.object({
  detectedStack: threatModelArtifactSchema.shape.detectedStack.optional(),
  entrypoints: threatModelArtifactSchema.shape.entrypoints.default([]),
  trustBoundaries: z.array(z.string().trim().min(1)).default([]),
  hypotheses: z.array(threatModelArtifactSchema.shape.hypotheses.element).max(6).default([]),
});

export type TrackFindingsPayload = z.infer<typeof emitTrackFindingsSchema>;

export interface ReconTrackSummary {
  trackId: ReconTrackId;
  title: string;
  steps: number;
  effectiveMaxSteps?: number;
  haltedReason: WorkerHaltedReason;
  emitted: boolean;
  rawHypothesesCount: number;
  groundedHypothesesCount: number;
  inputTokens: number;
  outputTokens: number;
}

export interface TrackStepBudgetOptions {
  baseSteps?: number;
  maxExtendedSteps?: number;
  extendPerNovelStep?: number;
}

export interface HierarchicalReconOptions {
  model: LanguageModelV3;
  callSettings?: ModelCallSettings;
  systemPrompt: string;
  context: SecurityToolsContext;
  targetId: string;
  tracks?: ReconInvestigationTrack[];
  maxTracks?: number;
  trackBudget?: TrackStepBudgetOptions;
  timeoutMs?: number;
  architectureProfile?: TargetArchitectureProfile | null;
  onUsage?: ReconUsageHandler;
  onDiagnostics?: (diagnostics: ReconDiagnostics) => void;
  abortSignal?: AbortSignal;
}

export interface HierarchicalReconResult {
  threatModel: ThreatModelArtifact | null;
  trackSummaries: ReconTrackSummary[];
  combinedScratchpad: InvestigationScratchpad;
  diagnostics: ReconDiagnostics;
}

const DEFAULT_MAX_TRACKS = 4;
const DEFAULT_TRACK_BASE_STEPS = 12;
const DEFAULT_TRACK_MAX_EXTENDED_STEPS = 30;
const DEFAULT_TRACK_EXTEND_PER_NOVEL = 2;
const SUBMIT_RUNWAY_STEPS = 2;
const MAX_TRACK_ENTRYPOINTS = 25;
const MAX_TRACK_FILES = 30;
const MAX_TRACK_ATTACK_PATHS = 25;
const MAX_MERGED_HYPOTHESES = 8;

const EXTERNAL_IO_SINK_CATEGORIES: ReadonlySet<SinkCategory> = new Set([
  'SINK_HTTP_OUTBOUND',
  'SINK_REDIRECT',
  'SINK_FS_ARCHIVE',
  'SINK_LLM_PROMPT',
  'SINK_VULN_DEP_CALL',
]);

const STATE_MUTATION_SINK_CATEGORIES: ReadonlySet<SinkCategory> = new Set([
  'SINK_DB_QUERY',
  'SINK_LEDGER_WRITE',
]);

const HIERARCHICAL_RECON_EXPLORE_TOOLS = [
  'query_code_graph',
  'list_repo_tree',
  'search_code',
  'read_file_slice',
  'load_skill',
  'emit_track_findings',
  'emit_threat_model',
] as const;

const HIERARCHICAL_RECON_TERMINAL_TOOLS = ['emit_track_findings', 'emit_threat_model'] as const;

const SEVERITY_RANK: Record<ThreatModelArtifact['hypotheses'][number]['severity'], number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
};

const KNOWN_STACK_FRAMEWORKS = [
  'express',
  'fastify',
  '@nestjs/core',
  'next',
  'koa',
  'hapi',
  '@hapi/hapi',
  'hono',
  'fastapi',
  'flask',
  'django',
  'starlette',
  'aiohttp',
] as const;

const TS_JS_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);

function uniqueNonEmpty(items: Iterable<string>, limit?: number): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (limit !== undefined && out.length >= limit) break;
  }
  return out;
}

function isTrackNonEmpty(track: ReconInvestigationTrack): boolean {
  return (
    track.entrypoints.length > 0 ||
    track.candidateFiles.length > 0 ||
    track.attackPaths.length > 0 ||
    track.sharedStateStores.length > 0
  );
}

/**
 * Deterministically partitions `SecurityCodeGraph` into up to `maxTracks` bounded investigation
 * tracks using strictly structural node kinds, edge relations, and sink categories (`0` file reads,
 * `0` domain-vocabulary regexes).
 */
export function planReconInvestigationTracks(
  codeGraph: SecurityCodeGraph,
  options?: { maxTracks?: number },
): ReconInvestigationTrack[] {
  const maxTracks = Math.max(1, Math.min(options?.maxTracks ?? DEFAULT_MAX_TRACKS, 4));
  const nodeMap = new Map(codeGraph.nodes.map((node) => [node.id, node]));

  const entryNodes = codeGraph.nodes.filter(
    (node) =>
      node.kind === 'entry_http' || node.kind === 'entry_bridge' || node.kind === 'entry_ai_tool',
  );

  const guardsByEntryId = new Map<string, string[]>();
  const guardsByEntryLabel = new Map<string, Set<string>>();

  for (const edge of codeGraph.edges) {
    if (edge.relation !== 'guarded_by') continue;
    const guardNode = nodeMap.get(edge.target);
    const guardLabel = guardNode?.metadata?.guardName ?? guardNode?.label ?? edge.target;
    const list = guardsByEntryId.get(edge.source) ?? [];
    if (!list.includes(guardLabel)) {
      list.push(guardLabel);
    }
    guardsByEntryId.set(edge.source, list);
  }

  for (const attackPath of codeGraph.artifact.attackPaths) {
    const existing = guardsByEntryLabel.get(attackPath.entrypoint) ?? new Set<string>();
    for (const guard of attackPath.guards) {
      existing.add(guard);
    }
    guardsByEntryLabel.set(attackPath.entrypoint, existing);
  }

  function toTrackEntrypoint(node: (typeof entryNodes)[number]) {
    const directGuards = guardsByEntryId.get(node.id) ?? [];
    const pathGuards = Array.from(guardsByEntryLabel.get(node.label) ?? []);
    return {
      label: node.label,
      file: node.sourceFile,
      line: node.line,
      guards: uniqueNonEmpty([...directGuards, ...pathGuards]),
    };
  }

  const allMappedEntrypoints = entryNodes.map(toTrackEntrypoint);
  const entrypointsByLabel = new Map(allMappedEntrypoints.map((ep) => [ep.label, ep]));

  // Track 1: auth_guard_surface
  const authEntrypoints = [...allMappedEntrypoints]
    .sort((a, b) => a.guards.length - b.guards.length || a.label.localeCompare(b.label))
    .slice(0, MAX_TRACK_ENTRYPOINTS);
  const authAttackPaths = codeGraph.artifact.attackPaths
    .filter((p) => p.guards.length === 0 || p.sinkCategory === 'SINK_AUTH_VERIFY')
    .slice(0, MAX_TRACK_ATTACK_PATHS)
    .map((p) => ({
      entrypoint: p.entrypoint,
      sink: p.sink,
      ...(p.sinkCategory ? { sinkCategory: p.sinkCategory } : {}),
      ...(p.txScoped !== undefined ? { txScoped: p.txScoped } : {}),
      guards: [...p.guards],
      filesInPath: [...p.filesInPath],
    }));
  const middlewareAndAuthSinkFiles = codeGraph.nodes
    .filter(
      (n) =>
        n.kind === 'middleware' ||
        (n.kind === 'sink' && n.metadata?.sinkCategory === 'SINK_AUTH_VERIFY'),
    )
    .map((n) => n.sourceFile);
  const authCandidateFiles = uniqueNonEmpty(
    [
      ...authEntrypoints.map((ep) => ep.file),
      ...middlewareAndAuthSinkFiles,
      ...authAttackPaths.flatMap((p) => p.filesInPath),
    ],
    MAX_TRACK_FILES,
  );

  const authTrack: ReconInvestigationTrack = {
    trackId: 'auth_guard_surface',
    title: 'Authentication, Authorization & Guard Surface',
    focusDescription:
      'Audit entrypoint guard chains, unguarded handlers, object/principal isolation checks, and authentication verification paths.',
    entrypoints: authEntrypoints,
    candidateFiles: authCandidateFiles,
    attackPaths: authAttackPaths,
    sharedStateStores: [],
  };

  // Track 2: state_contention_surface
  const contentionStores: ReconInvestigationTrack['sharedStateStores'] =
    codeGraph.artifact.sharedStateContention.map((cont) => ({
      storeName: cont.storeName,
      writersCount: cont.writers.length,
      unlockedWritersCount: cont.writers.filter((w) => !(w.txScoped ?? w.hasAtomicLockHint)).length,
      files: uniqueNonEmpty(cont.writers.map((w) => w.file)),
    }));
  const seenStoreNames = new Set(contentionStores.map((s) => s.storeName));

  const stateEdges = codeGraph.edges.filter(
    (e) => e.relation === 'writes_state' || e.relation === 'reads_state',
  );
  for (const storeNode of codeGraph.nodes.filter((n) => n.kind === 'state_store')) {
    const storeName = storeNode.metadata?.storeName ?? storeNode.label;
    if (seenStoreNames.has(storeName)) continue;
    const storeWriteEdges = stateEdges.filter(
      (e) => e.relation === 'writes_state' && e.target === storeNode.id,
    );
    if (storeWriteEdges.length === 0) continue;
    let unlocked = 0;
    const files: string[] = [storeNode.sourceFile];
    for (const edge of storeWriteEdges) {
      const caller = nodeMap.get(edge.source);
      if (caller?.sourceFile) files.push(caller.sourceFile);
      const protectedWrite =
        edge.txScoped ?? caller?.metadata?.txScoped ?? caller?.metadata?.hasAtomicLockHint;
      if (!protectedWrite) unlocked += 1;
    }
    seenStoreNames.add(storeName);
    contentionStores.push({
      storeName,
      writersCount: storeWriteEdges.length,
      unlockedWritersCount: unlocked,
      files: uniqueNonEmpty(files),
    });
  }

  const stateAttackPaths = codeGraph.artifact.attackPaths
    .filter(
      (p) =>
        (p.sinkCategory !== undefined && STATE_MUTATION_SINK_CATEGORIES.has(p.sinkCategory)) ||
        p.sharedStateWith.length > 0 ||
        p.txScoped === false,
    )
    .slice(0, MAX_TRACK_ATTACK_PATHS)
    .map((p) => ({
      entrypoint: p.entrypoint,
      sink: p.sink,
      ...(p.sinkCategory ? { sinkCategory: p.sinkCategory } : {}),
      ...(p.txScoped !== undefined ? { txScoped: p.txScoped } : {}),
      guards: [...p.guards],
      filesInPath: [...p.filesInPath],
    }));

  const stateEntrypointLabels = new Set<string>([
    ...codeGraph.artifact.sharedStateContention.flatMap((c) => c.writers.map((w) => w.entrypoint)),
    ...stateAttackPaths.map((p) => p.entrypoint),
  ]);
  for (const edge of stateEdges) {
    const src = nodeMap.get(edge.source);
    if (src && src.kind.startsWith('entry_')) {
      stateEntrypointLabels.add(src.label);
    }
  }
  const stateEntrypoints = Array.from(stateEntrypointLabels)
    .map((label) => entrypointsByLabel.get(label))
    .filter((ep): ep is NonNullable<typeof ep> => ep !== undefined)
    .slice(0, MAX_TRACK_ENTRYPOINTS);

  const stateEdgeFiles = stateEdges.flatMap((edge) => {
    const src = nodeMap.get(edge.source);
    const dst = nodeMap.get(edge.target);
    return [src?.sourceFile ?? '', dst?.sourceFile ?? ''];
  });
  const stateSinkFiles = codeGraph.nodes
    .filter(
      (n) =>
        n.kind === 'sink' &&
        n.metadata?.sinkCategory !== undefined &&
        STATE_MUTATION_SINK_CATEGORIES.has(n.metadata.sinkCategory),
    )
    .map((n) => n.sourceFile);
  const stateCandidateFiles = uniqueNonEmpty(
    [
      ...contentionStores.flatMap((s) => s.files),
      ...stateEdgeFiles,
      ...stateSinkFiles,
      ...stateAttackPaths.flatMap((p) => p.filesInPath),
    ],
    MAX_TRACK_FILES,
  );

  const stateTrack: ReconInvestigationTrack = {
    trackId: 'state_contention_surface',
    title: 'State Mutation, Contention & Transactional Integrity Surface',
    focusDescription:
      'Inspect concurrent state writers, missing transactional/atomic lock scopes, read-modify-write races, and state/query sinks.',
    entrypoints: stateEntrypoints,
    candidateFiles: stateCandidateFiles,
    attackPaths: stateAttackPaths,
    sharedStateStores: contentionStores,
  };

  // Track 3: external_io_surface
  const externalSinkNodes = codeGraph.nodes.filter(
    (n) =>
      n.kind === 'sink' &&
      n.metadata?.sinkCategory !== undefined &&
      EXTERNAL_IO_SINK_CATEGORIES.has(n.metadata.sinkCategory),
  );
  const externalAttackPaths = codeGraph.artifact.attackPaths
    .filter((p) => p.sinkCategory !== undefined && EXTERNAL_IO_SINK_CATEGORIES.has(p.sinkCategory))
    .slice(0, MAX_TRACK_ATTACK_PATHS)
    .map((p) => ({
      entrypoint: p.entrypoint,
      sink: p.sink,
      ...(p.sinkCategory ? { sinkCategory: p.sinkCategory } : {}),
      ...(p.txScoped !== undefined ? { txScoped: p.txScoped } : {}),
      guards: [...p.guards],
      filesInPath: [...p.filesInPath],
    }));
  const externalEntrypoints = uniqueNonEmpty(externalAttackPaths.map((p) => p.entrypoint))
    .map((label) => entrypointsByLabel.get(label))
    .filter((ep): ep is NonNullable<typeof ep> => ep !== undefined)
    .slice(0, MAX_TRACK_ENTRYPOINTS);
  const externalCandidateFiles = uniqueNonEmpty(
    [
      ...externalAttackPaths.flatMap((p) => p.filesInPath),
      ...externalSinkNodes.map((n) => n.sourceFile),
    ],
    MAX_TRACK_FILES,
  );

  const externalTrack: ReconInvestigationTrack = {
    trackId: 'external_io_surface',
    title: 'Outbound Network, Redirect, Filesystem, Prompt & Dependency Sink Surface',
    focusDescription:
      'Trace untrusted inputs reaching outbound HTTP calls, redirects, archive/filesystem writes, LLM prompt assembly, and external package sinks.',
    entrypoints: externalEntrypoints,
    candidateFiles: externalCandidateFiles,
    attackPaths: externalAttackPaths,
    sharedStateStores: [],
  };

  // Track 4: diff_channel_surface
  const channelNodes = codeGraph.nodes.filter((n) => n.kind === 'channel');
  const channelEdges = codeGraph.edges.filter(
    (e) => e.relation === 'publishes_to' || e.relation === 'consumes_from',
  );
  const channelEndpointFiles = channelEdges.flatMap((e) => {
    const src = nodeMap.get(e.source);
    const dst = nodeMap.get(e.target);
    return [src?.sourceFile ?? '', dst?.sourceFile ?? ''];
  });
  const surprisingFiles = codeGraph.artifact.surprisingConnections.flatMap((sc) => [
    sc.sourceFile,
    sc.targetFile,
  ]);
  const diffAndChannelFiles = uniqueNonEmpty(
    [
      ...codeGraph.artifact.diffBlastRadiusFiles,
      ...channelNodes.map((n) => n.sourceFile),
      ...channelEndpointFiles,
      ...surprisingFiles,
    ],
    MAX_TRACK_FILES,
  );
  const diffFileSet = new Set(diffAndChannelFiles);
  const diffAttackPaths =
    diffFileSet.size > 0
      ? codeGraph.artifact.attackPaths
          .filter((p) => p.filesInPath.some((f) => diffFileSet.has(f)))
          .slice(0, MAX_TRACK_ATTACK_PATHS)
          .map((p) => ({
            entrypoint: p.entrypoint,
            sink: p.sink,
            ...(p.sinkCategory ? { sinkCategory: p.sinkCategory } : {}),
            guards: [...p.guards],
            filesInPath: [...p.filesInPath],
          }))
      : [];
  const diffEntrypoints =
    diffFileSet.size > 0
      ? allMappedEntrypoints
          .filter((ep) => diffFileSet.has(ep.file))
          .slice(0, MAX_TRACK_ENTRYPOINTS)
      : [];

  const diffTrack: ReconInvestigationTrack = {
    trackId: 'diff_channel_surface',
    title: 'Diff Blast Radius, Cross-Channel Topology & Surprising Couplings',
    focusDescription:
      'Examine diff blast-radius modules, message/RPC channel producers and consumers, and unexpected cross-module couplings.',
    entrypoints: diffEntrypoints,
    candidateFiles: diffAndChannelFiles,
    attackPaths: diffAttackPaths,
    sharedStateStores: [],
  };

  const kept = [authTrack, stateTrack, externalTrack, diffTrack]
    .filter(isTrackNonEmpty)
    .slice(0, maxTracks);

  if (kept.length > 0) {
    return kept;
  }

  const fallbackFiles = uniqueNonEmpty(
    [
      ...codeGraph.artifact.godNodes.map((g) => g.sourceFile ?? ''),
      ...codeGraph.nodes.filter((n) => n.kind === 'file').map((n) => n.sourceFile),
      ...codeGraph.nodes.map((n) => n.sourceFile),
    ],
    MAX_TRACK_FILES,
  );

  return [
    {
      trackId: 'general_surface',
      title: 'General Repository Structure & High-Centrality Modules',
      focusDescription:
        'Inspect repository modules and high-degree symbols to map entrypoints, trust boundaries, and exploitable logic flaws.',
      entrypoints: [],
      candidateFiles: fallbackFiles,
      attackPaths: [],
      sharedStateStores: [],
    },
  ];
}

/** `src/a.ts:12` / `src/a.ts:12-20` / `src/a.ts#L12` -> `src/a.ts`. */
export function stripLineSuffix(location: string): string {
  return location.trim().replace(/(#L\d+(-L?\d+)?|:\d+(:\d+)?(-\d+)?)$/, '');
}

/**
 * Verifies every candidate file path against `workspaceRoot` using `resolveContainedPath` +
 * `statSync(resolved).isFile()`, normalizing to workspace-relative POSIX paths and dropping
 * invalid, missing, directory, symlink-escaped, or blocked sensitive paths (`.env`, `.git`, `..`).
 */
export function groundHypothesisFiles(
  workspaceRoot: string,
  rawFiles: readonly string[],
): string[] {
  let rootReal: string;
  try {
    rootReal = realpathSync(workspaceRoot);
  } catch {
    return [];
  }

  const grounded: string[] = [];
  const seen = new Set<string>();

  for (const candidate of rawFiles) {
    const cleaned = stripLineSuffix(candidate).replace(/^\.\//, '').trim();
    if (!cleaned || path.isAbsolute(cleaned)) continue;
    try {
      const resolved = resolveContainedPath(workspaceRoot, cleaned, {
        mustExist: true,
        allowRoot: false,
      });
      if (!statSync(resolved).isFile()) continue;
      const relPosix = path.relative(rootReal, resolved).replaceAll(path.sep, '/');
      if (!relPosix || isBlockedSensitivePath(relPosix) || seen.has(relPosix)) continue;
      seen.add(relPosix);
      grounded.push(relPosix);
    } catch {
      continue;
    }
  }

  return grounded;
}

function normalizeUncheckedFiles(rawFiles: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const candidate of rawFiles) {
    const cleaned = stripLineSuffix(candidate).replace(/^\.\//, '').trim();
    if (!cleaned || cleaned.includes('\\') || cleaned.startsWith('/') || /^[A-Za-z]:/.test(cleaned)) {
      continue;
    }
    const norm = path.posix.normalize(cleaned);
    if (norm === '.' || norm === '..' || norm.startsWith('../') || isBlockedSensitivePath(norm)) {
      continue;
    }
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(norm);
    }
  }
  return out;
}

function inferDetectedStackFallback(
  codeGraph?: SecurityCodeGraph,
  workspaceRoot?: string,
): ThreatModelArtifact['detectedStack'] {
  let tsJsCount = 0;
  let pyCount = 0;
  if (codeGraph) {
    for (const node of codeGraph.nodes) {
      const ext = path.posix.extname(node.sourceFile).toLowerCase();
      if (TS_JS_EXTENSIONS.has(ext)) tsJsCount += 1;
      else if (ext === '.py') pyCount += 1;
    }
  }
  const language: TargetLanguage =
    tsJsCount > 0 && tsJsCount >= pyCount ? 'node_ts' : pyCount > 0 ? 'python' : 'other';

  let framework = language === 'node_ts' ? 'nodejs' : language === 'python' ? 'python' : 'custom';
  if (codeGraph) {
    const extPkgs = new Set(codeGraph.externalCalls.map((c) => c.packageName.trim().toLowerCase()));
    for (const candidate of KNOWN_STACK_FRAMEWORKS) {
      if (extPkgs.has(candidate)) {
        framework = candidate;
        break;
      }
    }
  }

  let hasPackageTests = false;
  if (workspaceRoot) {
    try {
      hasPackageTests =
        existsSync(path.join(workspaceRoot, 'package.json')) ||
        existsSync(path.join(workspaceRoot, 'pyproject.toml')) ||
        existsSync(path.join(workspaceRoot, 'pytest.ini'));
    } catch {
      hasPackageTests = false;
    }
  }

  return {
    language,
    framework,
    runtimeSupport: language === 'node_ts' || language === 'python' ? 'supported' : 'unsupported_runtime',
    hasPackageTests,
  };
}

function normalizeCweId(cweId: string): string {
  return cweId.trim().toUpperCase().replace(/\s+/g, '');
}

function hasOverlappingFiles(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  return b.some((file) => setA.has(file));
}

export interface MergeTrackFindingsInput {
  targetId: string;
  trackFindings: readonly TrackFindingsPayload[];
  workspaceRoot?: string;
  codeGraph?: SecurityCodeGraph;
}

/**
 * Merges per-track structured findings into a single `ThreatModelArtifact`:
 * - Grounds every hypothesis's `affectedFiles` (dropping hypotheses with `0` verified files).
 * - Deduplicates hypotheses across tracks when normalized `cweId` matches and `affectedFiles` overlap.
 * - Ranks `CRITICAL > HIGH > MEDIUM`, ensures unique `id`s, and caps at `8` hypotheses.
 * - Returns `null` when `trackFindings` is empty or schema validation fails.
 */
export function mergeTrackFindingsToThreatModel(
  input: MergeTrackFindingsInput,
): ThreatModelArtifact | null {
  if (input.trackFindings.length === 0) {
    return null;
  }

  type HypothesisItem = ThreatModelArtifact['hypotheses'][number];
  const mergedHypotheses: HypothesisItem[] = [];

  for (const trackPayload of input.trackFindings) {
    for (const rawHyp of trackPayload.hypotheses) {
      const verifiedFiles = input.workspaceRoot
        ? groundHypothesisFiles(input.workspaceRoot, rawHyp.affectedFiles)
        : normalizeUncheckedFiles(rawHyp.affectedFiles);
      if (verifiedFiles.length === 0) {
        continue;
      }

      const candidate: HypothesisItem = {
        ...rawHyp,
        cweId: rawHyp.cweId.trim(),
        affectedFiles: verifiedFiles,
      };
      const normCwe = normalizeCweId(candidate.cweId);

      const dupIdx = mergedHypotheses.findIndex(
        (existing) =>
          normalizeCweId(existing.cweId) === normCwe &&
          hasOverlappingFiles(existing.affectedFiles, candidate.affectedFiles),
      );

      if (dupIdx === -1) {
        mergedHypotheses.push(candidate);
      } else {
        const existing = mergedHypotheses[dupIdx]!;
        const combinedFiles = uniqueNonEmpty([
          ...existing.affectedFiles,
          ...candidate.affectedFiles,
        ]);
        const candidateHigher = SEVERITY_RANK[candidate.severity] < SEVERITY_RANK[existing.severity];
        const primary = candidateHigher ? candidate : existing;
        const secondary = candidateHigher ? existing : candidate;
        mergedHypotheses[dupIdx] = {
          ...primary,
          affectedFiles: combinedFiles,
          ...(primary.tt77ControlRef
            ? { tt77ControlRef: primary.tt77ControlRef }
            : secondary.tt77ControlRef
              ? { tt77ControlRef: secondary.tt77ControlRef }
              : {}),
        };
      }
    }
  }

  mergedHypotheses.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const usedIds = new Set<string>();
  const finalHypotheses = mergedHypotheses.slice(0, MAX_MERGED_HYPOTHESES).map((hyp, index) => {
    const baseId = hyp.id.trim() || `H${index + 1}`;
    let uniqueId = baseId;
    let suffix = 2;
    while (usedIds.has(uniqueId)) {
      uniqueId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(uniqueId);
    return {
      ...hyp,
      id: uniqueId,
    };
  });

  const mergedEntrypoints: ThreatModelArtifact['entrypoints'] = [];
  const seenEntrypointKeys = new Set<string>();
  for (const trackPayload of input.trackFindings) {
    for (const ep of trackPayload.entrypoints) {
      const key = `${ep.kind}|${ep.methodOrAction.trim()}|${ep.location.trim()}`;
      if (seenEntrypointKeys.has(key)) continue;
      seenEntrypointKeys.add(key);
      mergedEntrypoints.push(ep);
    }
  }

  if (mergedEntrypoints.length === 0 && input.codeGraph) {
    for (const node of input.codeGraph.nodes) {
      if (
        node.kind !== 'entry_http' &&
        node.kind !== 'entry_bridge' &&
        node.kind !== 'entry_ai_tool'
      ) {
        continue;
      }
      const kind: ThreatModelArtifact['entrypoints'][number]['kind'] =
        node.kind === 'entry_http'
          ? 'http_route'
          : node.kind === 'entry_bridge'
            ? 'bridge_handler'
            : 'ai_tool';
      const location = `${node.sourceFile}:${node.line}`;
      const key = `${kind}|${node.label}|${location}`;
      if (seenEntrypointKeys.has(key)) continue;
      seenEntrypointKeys.add(key);
      mergedEntrypoints.push({
        kind,
        methodOrAction: node.label,
        location,
      });
    }
  }

  const mergedTrustBoundaries = uniqueNonEmpty(
    input.trackFindings.flatMap((t) => t.trustBoundaries),
  );

  const explicitStacks = input.trackFindings
    .map((t) => t.detectedStack)
    .filter((s): s is NonNullable<typeof s> => s !== undefined);

  const detectedStack =
    explicitStacks[0] ?? inferDetectedStackFallback(input.codeGraph, input.workspaceRoot);

  const parsed = threatModelArtifactSchema.safeParse({
    artifactVersion: '1.0',
    targetId: input.targetId,
    detectedStack,
    entrypoints: mergedEntrypoints,
    trustBoundaries: mergedTrustBoundaries,
    hypotheses: finalHypotheses,
  });

  return parsed.success ? parsed.data : null;
}

interface ToolResultLike {
  toolCallId?: string;
  toolName: string;
  output: unknown;
  isError?: boolean;
}

function extractLastToolPayload<T>(
  toolResults: readonly unknown[],
  toolName: string,
  schema: z.ZodType<T>,
): T | null {
  const results = toolResults as readonly ToolResultLike[];
  const match = [...results].reverse().find((r) => r.toolName === toolName && !r.isError);
  if (!match) return null;
  const parsed = schema.safeParse(match.output);
  return parsed.success ? parsed.data : null;
}

export function collectReconDiagnostics(
  steps: readonly { content: readonly unknown[] }[],
  trackedToolNames: ReadonlySet<string> = new Set(['emit_threat_model', 'emit_track_findings']),
): ReconDiagnostics {
  let emitAttempts = 0;
  const emitErrors: string[] = [];
  for (const step of steps) {
    for (const part of step.content) {
      const p = part as { type?: string; toolName?: string; error?: unknown };
      if (!p.toolName || !trackedToolNames.has(p.toolName)) continue;
      if (p.type === 'tool-call') emitAttempts += 1;
      if (p.type === 'tool-error') {
        const message = p.error instanceof Error ? p.error.message : String(p.error);
        emitErrors.push(message.replace(/\s+/g, ' ').slice(0, 300));
      }
    }
  }
  return { steps: steps.length, emitAttempts, emitErrors };
}

function buildTrackPrompt(
  targetId: string,
  track: ReconInvestigationTrack,
  trackIndex: number,
  totalTracks: number,
  architectureProfile?: TargetArchitectureProfile | null,
  redactor = createSecretRedactor(),
): string {
  const sections: string[] = [];
  if (architectureProfile) {
    sections.push(renderArchitectureMemoryBlock(architectureProfile, redactor));
  } else {
    sections.push(UNTRUSTED_DATA_INSTRUCTION);
  }
  sections.push(
    `Scoped Reconnaissance Track ${trackIndex + 1} of ${totalTracks} for target "${targetId}": ${track.title} (${track.trackId}).`,
    encodeUntrustedData('recon_track_scope', {
      trackId: track.trackId,
      title: track.title,
      focusDescription: track.focusDescription,
      entrypoints: track.entrypoints,
      candidateFiles: track.candidateFiles,
      attackPaths: track.attackPaths,
      sharedStateStores: track.sharedStateStores,
    }),
    `Investigate this specific attack surface using query_code_graph and read_file_slice. ` +
      `Pin verified guards, ruled-out paths, and concrete deductions via update_scratchpad so your findings survive context compaction. ` +
      `Ground every hypothesis in real workspace-relative file paths that exist in the repository, then call emit_track_findings ` +
      `once with up to 6 high-confidence hypotheses for this track.`,
  );
  return sections.join('\n\n');
}

export async function runHierarchicalRecon(
  options: HierarchicalReconOptions,
): Promise<HierarchicalReconResult> {
  const redactor = options.context.secretRedactor ?? createSecretRedactor();
  const tracks =
    options.tracks && options.tracks.length > 0
      ? options.tracks
      : planReconInvestigationTracks(options.context.codeGraph, { maxTracks: options.maxTracks });

  const baseSteps = Math.max(2, options.trackBudget?.baseSteps ?? DEFAULT_TRACK_BASE_STEPS);
  const maxExtendedSteps = Math.max(
    baseSteps,
    options.trackBudget?.maxExtendedSteps ?? DEFAULT_TRACK_MAX_EXTENDED_STEPS,
  );
  const extendPerNovelStep = Math.max(
    1,
    options.trackBudget?.extendPerNovelStep ?? DEFAULT_TRACK_EXTEND_PER_NOVEL,
  );

  const deadline =
    options.timeoutMs !== undefined ? Date.now() + Math.max(1, options.timeoutMs) : undefined;

  const emittedPayloads: TrackFindingsPayload[] = [];
  const trackSummaries: ReconTrackSummary[] = [];
  let combinedScratchpad = createEmptyScratchpad();
  let totalDiagSteps = 0;
  let totalEmitAttempts = 0;
  const allEmitErrors: string[] = [];

  for (let idx = 0; idx < tracks.length; idx += 1) {
    const track = tracks[idx]!;
    if (options.abortSignal?.aborted) {
      break;
    }
    if (deadline !== undefined && Date.now() >= deadline && idx > 0) {
      break;
    }
    const tracksLeft = Math.max(1, tracks.length - idx);
    const remainingMs = deadline !== undefined ? Math.max(1, deadline - Date.now()) : undefined;
    const remainingTimeoutMs =
      remainingMs !== undefined
        ? Math.min(remainingMs, Math.max(30_000, Math.floor(remainingMs / tracksLeft)))
        : undefined;

    const emitTrackFindings = tool({
      description:
        'Submit grounded reconnaissance findings (up to 6 hypotheses) for this investigation track. Call once when track analysis is complete.',
      inputSchema: emitTrackFindingsSchema,
      execute: async (input) => input,
    });

    const emitThreatModel = tool({
      description:
        'Fallback terminal tool to submit a full ThreatModelArtifact for this track.',
      inputSchema: threatModelArtifactSchema,
      execute: async (input) => input,
    });

    const loopResult = await runWorkerLoop({
      model: options.model,
      callSettings: options.callSettings,
      instructions: options.systemPrompt,
      prompt: buildTrackPrompt(
        options.targetId,
        track,
        idx,
        tracks.length,
        options.architectureProfile,
        redactor,
      ),
      tools: {
        ...createSecurityTools(options.context),
        emit_track_findings: emitTrackFindings,
        emit_threat_model: emitThreatModel,
      },
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: {
            allowedTools: HIERARCHICAL_RECON_EXPLORE_TOOLS,
            nextPhaseOnSuccess: {
              emit_track_findings: 'FINALIZE',
              emit_threat_model: 'FINALIZE',
            },
          },
          FINALIZE: {
            allowedTools: HIERARCHICAL_RECON_TERMINAL_TOOLS,
          },
        },
        terminalTools: HIERARCHICAL_RECON_TERMINAL_TOOLS,
        submitRunwaySteps: SUBMIT_RUNWAY_STEPS,
      },
      maxSteps: baseSteps,
      progressBudget: {
        baseSteps,
        maxExtendedSteps,
        extendPerNovelStep,
      },
      enableScratchpad: true,
      timeoutMs: remainingTimeoutMs,
      abortSignal: options.abortSignal,
      redactor,
      keepLastObservations: 5,
      includeAuthorizedSecurityFraming: true,
      onStepUsage: async ({ inputTokens, outputTokens }) => {
        await invokeTelemetryHook('dag.onUsage', () =>
          options.onUsage?.({
            role: 'recon-threat-modeler',
            inputTokens,
            outputTokens,
          }),
        );
      },
      extractOutput: ({ toolResults, steps }) => {
        const directTrack = extractLastToolPayload(
          toolResults,
          'emit_track_findings',
          emitTrackFindingsSchema,
        );
        const fallbackModel = directTrack
          ? null
          : extractLastToolPayload(toolResults, 'emit_threat_model', threatModelArtifactSchema);
        const payload: TrackFindingsPayload | null = directTrack
          ? directTrack
          : fallbackModel
            ? {
                detectedStack: fallbackModel.detectedStack,
                entrypoints: fallbackModel.entrypoints,
                trustBoundaries: fallbackModel.trustBoundaries,
                hypotheses: fallbackModel.hypotheses.slice(0, 6),
              }
            : null;
        return {
          payload,
          steps: steps as readonly { content: readonly unknown[] }[],
        };
      },
    });

    const trackDiag = collectReconDiagnostics(loopResult.output.steps);
    totalDiagSteps += trackDiag.steps;
    totalEmitAttempts += trackDiag.emitAttempts;
    allEmitErrors.push(...trackDiag.emitErrors);

    if (loopResult.scratchpad) {
      combinedScratchpad = applyScratchpadPatch(
        combinedScratchpad,
        {
          mode: 'merge',
          verifiedGuards: loopResult.scratchpad.verifiedGuards,
          ruledOutPaths: loopResult.scratchpad.ruledOutPaths,
          activeHypotheses: loopResult.scratchpad.activeHypotheses,
          probeObservations: loopResult.scratchpad.probeObservations,
          notes: loopResult.scratchpad.notes,
        },
        totalDiagSteps,
        redactor,
      ).next;
    }

    const payload = loopResult.output.payload;
    let rawHypothesesCount = 0;
    let groundedHypothesesCount = 0;

    if (payload) {
      rawHypothesesCount = payload.hypotheses.length;
      const groundedHypotheses = payload.hypotheses
        .map((hyp) => ({
          ...hyp,
          affectedFiles: groundHypothesisFiles(options.context.workspaceRoot, hyp.affectedFiles),
        }))
        .filter((hyp) => hyp.affectedFiles.length > 0);
      groundedHypothesesCount = groundedHypotheses.length;
      emittedPayloads.push({
        ...payload,
        hypotheses: groundedHypotheses,
      });
    }

    trackSummaries.push({
      trackId: track.trackId,
      title: track.title,
      steps: loopResult.trace.steps.length,
      ...(loopResult.trace.effectiveMaxSteps !== undefined
        ? { effectiveMaxSteps: loopResult.trace.effectiveMaxSteps }
        : {}),
      haltedReason: loopResult.trace.haltedReason,
      emitted: payload !== null,
      rawHypothesesCount,
      groundedHypothesesCount,
      inputTokens: loopResult.trace.totalInputTokens,
      outputTokens: loopResult.trace.totalOutputTokens,
    });
  }

  const diagnostics: ReconDiagnostics = {
    steps: totalDiagSteps,
    emitAttempts: totalEmitAttempts,
    emitErrors: allEmitErrors,
  };

  const threatModel = mergeTrackFindingsToThreatModel({
    targetId: options.targetId,
    trackFindings: emittedPayloads,
    workspaceRoot: options.context.workspaceRoot,
    codeGraph: options.context.codeGraph,
  });

  if (!threatModel) {
    options.onDiagnostics?.(diagnostics);
  }

  return {
    threatModel,
    trackSummaries,
    combinedScratchpad,
    diagnostics,
  };
}
