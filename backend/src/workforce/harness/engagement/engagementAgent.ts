import { declaredOutputSatisfied } from '../../../contracts/playbook';
import type { ToolSet } from 'ai';
import { ValidationError } from '../../../core/errors';
import type { AgentDefinition } from '../../../contracts/playbook';
import type { VariantScenario } from '../../../contracts/incident';
import { maskPrincipalValues, substitutePrincipalsInScenario } from '../principals';
import type { CoreWorkerSlug } from '../../registry';
import { runWorkerLoop, type WorkerFsmConfig } from '../agentHarness';
import { renderAgentSkills } from '../definitions/skills';
import { skillOverrideResolver } from '../../skills/skillVersions.repository';
import type { ContextPack } from './contextPack';
import { loadAllAgentDefinitions } from '../definitions/agents';
import {
  buildEngagementAgentTools,
  isBudgetError,
  resolveEngagementWorkerPrompt,
  type EngagementAgentDeps,
  type EngagementAgentRuntime,
  type StepLike,
} from './engagementRuntime';

let cachedDefinitions: ReadonlyMap<string, AgentDefinition> | null = null;

/** Engagement-stage agent markdown (design §9), validated once and reused. */
export function engagementAgentDefinition(name: string): AgentDefinition {
  cachedDefinitions ??= loadAllAgentDefinitions();
  const definition = cachedDefinitions.get(name);
  if (!definition || definition.frontmatter.stage !== 'engagement') {
    throw new ValidationError(`'${name}' is not an engagement-stage agent definition`);
  }
  return definition;
}

/** One phase, every tool the agent requested, ends on its terminal tool(s). */
export function singlePhaseFsm(toolNames: readonly string[], terminalTools: readonly string[]): WorkerFsmConfig {
  return {
    initialPhase: 'work',
    phases: { work: { allowedTools: toolNames } },
    terminalTools,
    submitRunwaySteps: 2,
  };
}

export interface RunEngagementAgentInput {
  deps: EngagementAgentDeps;
  runtime: EngagementAgentRuntime;
  /** Core worker that owns the agent; must match the markdown's `owner_worker`. */
  slug: Extract<CoreWorkerSlug, 'patch-engineer' | 'red-team-verifier'>;
  agentName: string;
  accountableHumanId: string;
  prompt: string;
  /** Agent-specific submit tools; merged over the IAM-gated security tools. */
  extraTools: ToolSet;
  terminalTools: readonly string[];
  /** Override for agents with a phased loop (patch-author); receives the agent's own tool names. */
  fsm?: (toolNames: readonly string[]) => WorkerFsmConfig;
  contextPack?: ContextPack;
  round: number;
  findingKey: string;
  timeoutMs: number;
  /** Learns the owner worker's id (e.g. to attribute stored output). */
  onWorker?: (workerId: string) => void;
}

/**
 * Runs one engagement-stage agent definition as a session of its owner worker: the worker's JD
 * prompt plus the agent body, only the tools the markdown asks for (each still IAM-gated at call
 * time), token usage recorded under the owner role. Returns null when the agent ran out of time.
 */
export async function runEngagementAgent(input: RunEngagementAgentInput): Promise<readonly StepLike[] | null> {
  const { deps, runtime } = input;
  const definition = engagementAgentDefinition(input.agentName);
  const { worker, resolved, systemPrompt } = await resolveEngagementWorkerPrompt(
    deps,
    runtime,
    input.slug,
    input.accountableHumanId,
    definition.frontmatter.effort,
  );
  input.onWorker?.(worker.id);
  if (worker.roleTitle !== definition.frontmatter.owner_worker) {
    throw new ValidationError(
      `Agent '${input.agentName}' is owned by '${definition.frontmatter.owner_worker}', not '${worker.roleTitle}'`,
    );
  }
  const available: ToolSet = {
    ...(await buildEngagementAgentTools(deps, runtime, worker.id, input.slug, input.contextPack)),
    ...input.extraTools,
  };
  const tools: ToolSet = {};
  for (const name of definition.frontmatter.tools) {
    const implementation = available[name];
    if (!implementation) throw new ValidationError(`Agent '${input.agentName}' requests unknown tool '${name}'`);
    tools[name] = implementation;
  }
  const toolNames = Object.keys(tools);
  const fsm = input.fsm ? input.fsm(toolNames) : singlePhaseFsm(toolNames, input.terminalTools);

  let inputTokens = 0;
  let outputTokens = 0;
  const thinking = {
    incidentId: runtime.incidentId,
    role: input.slug,
    workerId: worker.id,
    modelId: resolved.modelId,
    round: input.round,
    findingId: runtime.findingId,
    findingKey: input.findingKey,
  };
  await runtime.costRecorder?.emitThinking(runtime.ctx, { ...thinking, phase: 'started' });
  try {
    const result = await runWorkerLoop({
      model: resolved.model,
      callSettings: resolved.callSettings,
      instructions: `${systemPrompt}\n\n${definition.systemPrompt}${await renderAgentSkills(
        definition.frontmatter.skills,
        deps.skillVersions ? skillOverrideResolver(deps.skillVersions, runtime.ctx.orgId) : undefined,
      )}`,
      prompt: input.prompt,
      tools,
      fsm,
      maxSteps: definition.frontmatter.max_steps,
      progressBudget: {
        baseSteps: Math.min(12, definition.frontmatter.max_steps),
        maxExtendedSteps: definition.frontmatter.max_steps,
        extendPerNovelStep: 2,
      },
      enableScratchpad: true,
      timeoutMs: Math.max(1, input.timeoutMs),
      ...(runtime.abortSignal ? { abortSignal: runtime.abortSignal } : {}),
      redactor: runtime.redactor,
      keepLastObservations: 5,
      includeAuthorizedSecurityFraming: true,
      onStepUsage: ({ inputTokens: stepIn, outputTokens: stepOut }) => {
        inputTokens += stepIn;
        outputTokens += stepOut;
      },
      extractOutput: ({ steps }) => steps as readonly StepLike[],
    });
    await runtime.costRecorder?.recordLlmUsage(runtime.ctx, {
      incidentId: runtime.incidentId,
      role: input.slug,
      modelId: resolved.modelId,
      inputTokens,
      outputTokens,
    });
    // Design §4: a declared `output:` the run never produced means no result, like an exhausted budget.
    const calls = result.output.flatMap((step) => {
      const results = step.toolResults as ReadonlyArray<{ toolCallId: string; isError?: boolean }>;
      return (step.toolCalls as ReadonlyArray<{ toolCallId: string; toolName: string }>).map((call) => {
        const found = results.find((r) => r.toolCallId === call.toolCallId);
        // No result at all counts as a failed call.
        return { toolName: call.toolName, isError: found ? found.isError === true : true };
      });
    });
    if (!declaredOutputSatisfied(definition.frontmatter, calls)) return null;
    return result.output;
  } catch (error) {
    if (isBudgetError(error)) return null;
    throw error;
  } finally {
    await runtime.costRecorder?.emitThinking(runtime.ctx, { ...thinking, phase: 'finished', inputTokens, outputTokens });
  }
}

/** Anything shown to an engagement agent: real principal credentials become placeholders. */
export function maskForAgent<T>(runtime: EngagementAgentRuntime, value: T): T {
  return runtime.principals ? maskPrincipalValues(value, runtime.principals) : value;
}

/**
 * A scenario an agent wrote, made runnable: placeholders become real headers, as at confirmation.
 * Null when it names a principal the target does not declare.
 */
export function unmaskAgentScenario(runtime: EngagementAgentRuntime, scenario: VariantScenario): VariantScenario | null {
  if (!runtime.principals) return scenario;
  try {
    return substitutePrincipalsInScenario(scenario, runtime.principals);
  } catch {
    return null;
  }
}
