import type { LanguageModelV3 } from '@ai-sdk/provider';
import { tool } from 'ai';
import type { z } from 'zod';
import { buildSecurityCodeGraph, type SecurityCodeGraph } from '../code-graph';
import type { ModelCallSettings } from '../../integrations/llm/modelRegistry';
import { invokeTelemetryHook } from '../../integrations/llm/costRecorder';
import { runWorkerLoop } from '../runtime/agentHarness';
import { createSecurityTools, type SecurityToolsContext } from '../runtime/tools';
import type { AuditScope, ThreatModelArtifact } from '../contracts/types';
import { threatModelArtifactSchema } from '../contracts/types';
import { DAG_LIMITS } from './dagCompiler';
import {
  CORE_WORKER_PROFILES,
  compileSystemPrompt,
  encodeRuntimeBindingRef,
  type CoreWorkerProfile,
  type CoreWorkerSlug,
} from '../../workers/workerProfiles';

/**
 * Recon & Threat Modeler phase (Flow B). The former v4.2 fixed audit DAG (Red-Team Verifier ->
 * Patch Engineer -> Dual Oracle -> Gatekeeper) was removed; incidents now run through
 * `incidents/pipeline/*` on the Hybrid-FSM `runWorkerLoop` harness.
 */

export type ReconUsageHandler = (entry: {
  role: string;
  inputTokens: number;
  outputTokens: number;
}) => Promise<void> | void;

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
  toolCallId: string;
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

const RECON_SUBMIT_STEPS = 2;

const RECON_EXPLORE_TOOLS = [
  'query_code_graph',
  'list_repo_tree',
  'search_code',
  'read_file_slice',
  'load_skill',
  'emit_threat_model',
] as const;

async function runReconNode(options: {
  profile: CoreWorkerProfile;
  model: LanguageModelV3;
  context: SecurityToolsContext;
  targetId: string;
  maxSteps: number;
  timeoutMs: number;
  stepTimeoutMs?: number;
  onUsage?: ReconUsageHandler;
  callSettings?: ModelCallSettings;
  systemPrompt?: string;
  onDiagnostics?: (diagnostics: ReconDiagnostics) => void;
}): Promise<ThreatModelArtifact | null> {
  const emitThreatModel = tool({
    description: 'Submit the final ThreatModelArtifact once recon is complete. Call exactly once.',
    inputSchema: threatModelArtifactSchema,
    execute: async (input) => input,
  });

  const result = await runWorkerLoop({
    model: options.model,
    callSettings: options.callSettings,
    instructions: options.systemPrompt ?? systemPromptFor(options.profile),
    prompt:
      `Begin reconnaissance for target "${options.targetId}". Use query_code_graph and read_file_slice to ` +
      `build up to 8 attack-path hypotheses, then call emit_threat_model exactly once with your final ` +
      `ThreatModelArtifact (artifactVersion "1.0", targetId "${options.targetId}").`,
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
    maxSteps: options.maxSteps,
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
    options.onDiagnostics?.(reconDiagnostics(result.output.steps));
  }
  return result.output.threatModel;
}

export interface ReconDiagnostics {
  steps: number;
  emitAttempts: number;
  /** Validation errors of rejected emits, clipped; never tool outputs (they may echo code). */
  emitErrors: string[];
}

function reconDiagnostics(steps: readonly { content: readonly unknown[] }[]): ReconDiagnostics {
  let emitAttempts = 0;
  const emitErrors: string[] = [];
  for (const step of steps) {
    for (const part of step.content) {
      const p = part as { type?: string; toolName?: string; error?: unknown };
      if (p.toolName !== 'emit_threat_model') continue;
      if (p.type === 'tool-call') emitAttempts += 1;
      if (p.type === 'tool-error') {
        const message = p.error instanceof Error ? p.error.message : String(p.error);
        emitErrors.push(message.replace(/\s+/g, ' ').slice(0, 300));
      }
    }
  }
  return { steps: steps.length, emitAttempts, emitErrors };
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
  maxSteps?: number;
  timeoutMs?: number;
  stepTimeoutMs?: number;
  onUsage?: ReconUsageHandler;
  onDiagnostics?: (diagnostics: ReconDiagnostics) => void;
}

/**
 * Recon & Threat Modeler on its own (Flow B): builds the code graph for `toolsContext.workspaceRoot`
 * and asks Recon for a ThreatModelArtifact. Every tool call goes through the worker's IAM gate.
 * `threatModel` is null when the model never emitted a valid artifact.
 */
export async function runReconPhase(
  options: ReconPhaseOptions,
): Promise<{ codeGraph: SecurityCodeGraph; threatModel: ThreatModelArtifact | null }> {
  const codeGraph = buildSecurityCodeGraph({
    workspaceRoot: options.toolsContext.workspaceRoot,
    targetId: options.targetId,
    auditScope: options.auditScope,
    baseRef: options.baseRef,
  });
  const threatModel = await runReconNode({
    profile: requireCoreProfile('recon-threat-modeler'),
    model: options.model,
    callSettings: options.callSettings,
    systemPrompt: options.systemPrompt,
    context: { ...options.toolsContext, codeGraph },
    targetId: options.targetId,
    maxSteps: options.maxSteps ?? DAG_LIMITS.MAX_TOOL_STEPS_PER_AGENT_NODE,
    timeoutMs: options.timeoutMs ?? DAG_LIMITS.NODE_TIMEOUT_SECONDS * 1000,
    stepTimeoutMs: options.stepTimeoutMs,
    onUsage: options.onUsage,
    onDiagnostics: options.onDiagnostics,
  });
  return { codeGraph, threatModel };
}
