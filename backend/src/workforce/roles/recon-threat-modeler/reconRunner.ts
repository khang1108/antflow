import { execFileSync } from 'node:child_process';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { tool } from 'ai';
import type { z } from 'zod';
import { invokeTelemetryHook } from '../../../integrations/llm/costRecorder';
import type { ModelCallSettings } from '../../../integrations/llm/modelRegistry';
import { GIT_SAFE_ARGS } from '../../../platform/targets/targetRegistry';
import { compileSystemPrompt, encodeRuntimeBindingRef } from '../../../platform/workers/workerProfiles';
import { CORE_WORKER_PROFILES, type CoreWorkerProfile, type CoreWorkerSlug } from '../../registry';
import { buildSecurityCodeGraph, type SecurityCodeGraph } from '../../../engine/code-graph';
import type { AuditScope, ThreatModelArtifact } from '../../../contracts/types';
import { threatModelArtifactSchema } from '../../../contracts/types';
import { buildSafeChildEnv } from '../../../engine/guardrails/secretRedactor';
import { runWorkerLoop, type InvestigationScratchpad } from '../../harness/agentHarness';
import {
  defaultArchitectureProfileStore,
  renderArchitectureMemoryBlock,
  resolveWorkspaceCommitSha,
  synthesizeTargetArchitectureProfile,
  type TargetArchitectureProfile,
  type TargetArchitectureProfileStore,
} from '../../harness/architectureMemory';
import { createSecurityTools, type SecurityToolsContext } from '../../harness/tools';
import { DAG_LIMITS } from '../../harness/limits';
import {
  collectReconDiagnostics,
  planReconInvestigationTracks,
  runHierarchicalRecon,
  type ReconDiagnostics,
  type ReconExecutionMode,
  type ReconInvestigationTrack,
  type ReconTrackSummary,
  type ReconUsageHandler,
  type TrackStepBudgetOptions,
} from './hierarchicalRecon';

export {
  collectReconDiagnostics,
  groundHypothesisFiles,
  mergeTrackFindingsToThreatModel,
  planReconInvestigationTracks,
  runHierarchicalRecon,
  type HierarchicalReconOptions,
  type HierarchicalReconResult,
  type ReconDiagnostics,
  type ReconExecutionMode,
  type ReconInvestigationTrack,
  type ReconTrackId,
  type ReconTrackSummary,
  type ReconUsageHandler,
  type TrackFindingsPayload,
  type TrackStepBudgetOptions,
} from './hierarchicalRecon';

/**
 * Recon & Threat Modeler phase (Flow B). Supports both single-loop Recon (for small repos or
 * pinned `maxSteps` runs) and Claude-Code-style hierarchical `Lead Surface Planner -> Scoped
 * Deep-Dive Sub-Loops` with Hermes-style `(orgId, targetId, commitSha)` architecture memory.
 */

const RECON_SUBMIT_STEPS = 2;
const RECON_SINGLE_EXTENDED_STEPS = 28;
const RECON_SINGLE_EXTEND_PER_NOVEL = 2;

const RECON_EXPLORE_TOOLS = [
  'query_code_graph',
  'list_repo_tree',
  'search_code',
  'read_file_slice',
  'load_skill',
  'emit_threat_model',
] as const;

function requireCoreProfile(slug: CoreWorkerSlug): CoreWorkerProfile {
  const profile = CORE_WORKER_PROFILES.find((candidate) => candidate.slug === slug);
  if (!profile) throw new Error(`Missing core worker profile '${slug}'`);
  return profile;
}

function systemPromptFor(profile: CoreWorkerProfile): string {
  return compileSystemPrompt({
    displayName: profile.displayName,
    roleTitle: profile.roleTitle,
    jd: profile.jd,
    runtimeBindingRef: encodeRuntimeBindingRef({ skillPacks: profile.skillPacks }),
  });
}

interface ToolResultLike {
  toolCallId?: string;
  toolName: string;
  output: unknown;
  isError?: boolean;
}

/** Reads the last non-error result for `toolName`, validated against `schema`. */
function extractToolOutput<T>(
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

function resolveGitRefSha(workspaceRoot: string, ref: string): string | null {
  const trimmed = ref.trim();
  if (!trimmed || trimmed.startsWith('-') || trimmed.includes('..') || /\s/.test(trimmed)) {
    return null;
  }
  try {
    const out = execFileSync(
      'git',
      [...GIT_SAFE_ARGS, 'rev-parse', '--verify', `${trimmed}^{commit}`],
      {
        cwd: workspaceRoot,
        env: buildSafeChildEnv(),
        encoding: 'utf-8',
        timeout: 5_000,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    ).trim();
    return /^[0-9a-f]{7,64}$/i.test(out) ? out : null;
  } catch {
    return null;
  }
}

function lookupPriorArchitectureProfile(options: {
  store: TargetArchitectureProfileStore;
  orgId: string;
  targetId: string;
  workspaceRoot: string;
  commitSha: string;
  auditScope: AuditScope;
  baseRef?: string;
}): TargetArchitectureProfile | null {
  const { store, orgId, targetId, workspaceRoot, commitSha, auditScope, baseRef } = options;

  if (baseRef) {
    const directBase = store.get({ orgId, targetId, commitSha: baseRef });
    if (directBase) return directBase;
    const resolvedBaseSha = resolveGitRefSha(workspaceRoot, baseRef);
    if (resolvedBaseSha) {
      const resolvedHit = store.get({ orgId, targetId, commitSha: resolvedBaseSha });
      if (resolvedHit) return resolvedHit;
    }
  }

  const currentHit = store.get({ orgId, targetId, commitSha });
  if (currentHit) return currentHit;

  if (auditScope === 'diff_scoped') {
    return store.getLatestForTarget({ orgId, targetId });
  }

  return null;
}

export function resolveReconExecutionMode(input: {
  mode?: ReconExecutionMode;
  maxSteps?: number;
  tracks: readonly ReconInvestigationTrack[];
  codeGraph: SecurityCodeGraph;
}): 'single' | 'hierarchical' {
  if (input.mode === 'single') return 'single';
  if (input.mode === 'hierarchical') return 'hierarchical';
  if (
    input.maxSteps === undefined &&
    input.tracks.length >= 2 &&
    (input.codeGraph.artifact.stats.files >= 4 ||
      input.codeGraph.artifact.stats.entrypoints >= 3)
  ) {
    return 'hierarchical';
  }
  return 'single';
}

async function runReconNode(options: {
  profile: CoreWorkerProfile;
  model: LanguageModelV3;
  context: SecurityToolsContext;
  targetId: string;
  explicitMaxSteps?: number;
  trackBudget?: TrackStepBudgetOptions;
  enableScratchpad?: boolean;
  architectureProfile?: TargetArchitectureProfile | null;
  timeoutMs: number;
  stepTimeoutMs?: number;
  onUsage?: ReconUsageHandler;
  callSettings?: ModelCallSettings;
  systemPrompt?: string;
  onDiagnostics?: (diagnostics: ReconDiagnostics) => void;
}): Promise<{ threatModel: ThreatModelArtifact | null; scratchpad?: InvestigationScratchpad }> {
  const emitThreatModel = tool({
    description: 'Submit the final ThreatModelArtifact once recon is complete. Call exactly once.',
    inputSchema: threatModelArtifactSchema,
    execute: async (input) => input,
  });

  // Backward-compatibility guard: when `maxSteps` is explicitly pinned and `enableScratchpad` is
  // omitted, preserve exact single-loop fixed step count and tool list for deterministic unit tests.
  const useScratchpad =
    options.explicitMaxSteps !== undefined && options.enableScratchpad === undefined
      ? false
      : (options.enableScratchpad ?? true);

  const baseSteps =
    options.explicitMaxSteps ??
    options.trackBudget?.baseSteps ??
    DAG_LIMITS.MAX_TOOL_STEPS_PER_AGENT_NODE;

  const progressBudget =
    options.explicitMaxSteps !== undefined
      ? undefined
      : {
          baseSteps,
          maxExtendedSteps: Math.max(
            baseSteps,
            options.trackBudget?.maxExtendedSteps ?? RECON_SINGLE_EXTENDED_STEPS,
          ),
          extendPerNovelStep: Math.max(
            1,
            options.trackBudget?.extendPerNovelStep ?? RECON_SINGLE_EXTEND_PER_NOVEL,
          ),
        };

  const basePrompt =
    `Begin reconnaissance for target "${options.targetId}". Use query_code_graph and read_file_slice to ` +
    `build up to 8 attack-path hypotheses, then call emit_threat_model exactly once with your final ` +
    `ThreatModelArtifact (artifactVersion "1.0", targetId "${options.targetId}").`;

  const prompt = options.architectureProfile
    ? `${renderArchitectureMemoryBlock(options.architectureProfile, options.context.secretRedactor)}\n\n${basePrompt}`
    : basePrompt;

  const result = await runWorkerLoop({
    model: options.model,
    callSettings: options.callSettings,
    instructions: options.systemPrompt ?? systemPromptFor(options.profile),
    prompt,
    tools: { ...createSecurityTools(options.context), emit_threat_model: emitThreatModel },
    fsm: {
      initialPhase: 'EXPLORE',
      phases: {
        EXPLORE: {
          allowedTools: RECON_EXPLORE_TOOLS,
          nextPhaseOnSuccess: { emit_threat_model: 'FINALIZE' },
        },
        FINALIZE: {
          allowedTools: ['emit_threat_model'],
        },
      },
      terminalTools: ['emit_threat_model'],
      submitRunwaySteps: RECON_SUBMIT_STEPS,
    },
    maxSteps: baseSteps,
    ...(progressBudget ? { progressBudget } : {}),
    enableScratchpad: useScratchpad,
    timeoutMs: options.timeoutMs,
    redactor: options.context.secretRedactor,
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
    extractOutput: ({ toolResults, steps }) => ({
      threatModel: extractToolOutput(toolResults, 'emit_threat_model', threatModelArtifactSchema),
      steps: steps as readonly { content: readonly unknown[] }[],
    }),
  });

  if (!result.output.threatModel) {
    options.onDiagnostics?.(
      collectReconDiagnostics(result.output.steps, new Set(['emit_threat_model'])),
    );
  }
  return {
    threatModel: result.output.threatModel,
    ...(result.scratchpad ? { scratchpad: result.scratchpad } : {}),
  };
}

export interface ReconPhaseOptions {
  model: LanguageModelV3;
  callSettings?: ModelCallSettings;
  /** The Recon worker's compiled prompt; defaults to the built-in profile's. */
  systemPrompt?: string;
  /** Tools context without the code graph; the graph is built here from `workspaceRoot`. */
  toolsContext: Omit<SecurityToolsContext, 'codeGraph'>;
  targetId: string;
  auditScope: AuditScope;
  baseRef?: string;
  sourceRoots?: readonly string[];
  envFile?: string;
  envOverrides?: Readonly<Record<string, string>>;
  maxSteps?: number;
  timeoutMs?: number;
  stepTimeoutMs?: number;
  mode?: ReconExecutionMode;
  trackBudget?: TrackStepBudgetOptions;
  enableScratchpad?: boolean;
  architectureMemory?: TargetArchitectureProfileStore;
  commitSha?: string;
  onUsage?: ReconUsageHandler;
  onDiagnostics?: (diagnostics: ReconDiagnostics) => void;
}

export interface ReconPhaseResult {
  codeGraph: SecurityCodeGraph;
  threatModel: ThreatModelArtifact | null;
  modeUsed: 'single' | 'hierarchical';
  trackSummaries: ReconTrackSummary[];
  architectureProfile: TargetArchitectureProfile | null;
}

/**
 * Recon & Threat Modeler on its own (Flow B): builds the code graph for `toolsContext.workspaceRoot`
 * and executes either single-loop Recon or two-tier hierarchical track sub-loops. Every tool call
 * goes through the worker's IAM gate. `threatModel` is null when the model never emitted a valid
 * artifact.
 */
export async function runReconPhase(options: ReconPhaseOptions): Promise<ReconPhaseResult> {
  const codeGraph = buildSecurityCodeGraph({
    workspaceRoot: options.toolsContext.workspaceRoot,
    targetId: options.targetId,
    auditScope: options.auditScope,
    baseRef: options.baseRef,
    ...(options.sourceRoots ? { sourceRoots: options.sourceRoots } : {}),
    ...(options.envFile ? { envFile: options.envFile } : {}),
    ...(options.envOverrides ? { envOverrides: options.envOverrides } : {}),
  });

  const store = options.architectureMemory ?? defaultArchitectureProfileStore;
  const commitSha =
    options.commitSha?.trim() ||
    resolveWorkspaceCommitSha(options.toolsContext.workspaceRoot, codeGraph);

  const priorProfile = lookupPriorArchitectureProfile({
    store,
    orgId: options.toolsContext.orgId,
    targetId: options.targetId,
    workspaceRoot: options.toolsContext.workspaceRoot,
    commitSha,
    auditScope: options.auditScope,
    baseRef: options.baseRef,
  });

  const tracks = planReconInvestigationTracks(codeGraph);
  const modeUsed = resolveReconExecutionMode({
    mode: options.mode,
    maxSteps: options.maxSteps,
    tracks,
    codeGraph,
  });

  const profile = requireCoreProfile('recon-threat-modeler');
  const fullContext: SecurityToolsContext = { ...options.toolsContext, codeGraph };
  const timeoutMs = options.timeoutMs ?? DAG_LIMITS.NODE_TIMEOUT_SECONDS * 1000;

  let threatModel: ThreatModelArtifact | null = null;
  let trackSummaries: ReconTrackSummary[] = [];
  let reconScratchpad: InvestigationScratchpad | undefined;

  if (modeUsed === 'hierarchical') {
    const hierarchicalResult = await runHierarchicalRecon({
      model: options.model,
      callSettings: options.callSettings,
      systemPrompt: options.systemPrompt ?? systemPromptFor(profile),
      context: fullContext,
      targetId: options.targetId,
      tracks,
      trackBudget: options.trackBudget,
      timeoutMs,
      architectureProfile: priorProfile,
      onUsage: options.onUsage,
      onDiagnostics: options.onDiagnostics,
    });
    threatModel = hierarchicalResult.threatModel;
    trackSummaries = hierarchicalResult.trackSummaries;
    reconScratchpad = hierarchicalResult.combinedScratchpad;
  } else {
    const singleResult = await runReconNode({
      profile,
      model: options.model,
      callSettings: options.callSettings,
      systemPrompt: options.systemPrompt,
      context: fullContext,
      targetId: options.targetId,
      explicitMaxSteps: options.maxSteps,
      trackBudget: options.trackBudget,
      enableScratchpad: options.enableScratchpad,
      architectureProfile: priorProfile,
      timeoutMs,
      stepTimeoutMs: options.stepTimeoutMs,
      onUsage: options.onUsage,
      onDiagnostics: options.onDiagnostics,
    });
    threatModel = singleResult.threatModel;
    reconScratchpad = singleResult.scratchpad;
  }

  let architectureProfile: TargetArchitectureProfile | null = null;
  if (threatModel) {
    const synthesized = synthesizeTargetArchitectureProfile({
      orgId: options.toolsContext.orgId,
      targetId: options.targetId,
      commitSha,
      codeGraph,
      threatModel,
      scratchpad: reconScratchpad,
      redactor: options.toolsContext.secretRedactor,
      synthesizedAt: options.toolsContext.clock.now().toISOString(),
    });
    architectureProfile = store.put(synthesized);
  }

  return {
    codeGraph,
    threatModel,
    modeUsed,
    trackSummaries,
    architectureProfile,
  };
}
