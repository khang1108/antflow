import type { LanguageModelV3 } from '@ai-sdk/provider';
import type { ToolSet } from 'ai';
import type { ModelCallSettings } from '../../integrations/llm/modelRegistry';
import type { AgentDefinition } from '../../contracts/playbook';
import type { SecretRedactor } from '../../engine/guardrails/secretRedactor';
import { renderAgentSkills, type SkillOverrideResolver } from './definitions/skills';
import { assertToolsAllowlisted } from './agentPermissions';
import {
  runWorkerLoop,
  type WorkerFsmConfig,
  type WorkerLoopExtractedStepResult,
  type WorkerLoopOptions,
  type WorkerLoopResult,
} from './agentHarness';

/** Tools the harness adds to every campaign run whether or not the markdown lists them. */
export const HARNESS_TOOLS: readonly string[] = ['finish_task'];

export interface RunAgentOptions<TOOLS extends ToolSet = ToolSet, OUT = unknown> {
  model: LanguageModelV3;
  callSettings?: ModelCallSettings;
  agent: AgentDefinition;
  task: string;
  tools: TOOLS;
  fsm: WorkerFsmConfig;
  maxSteps?: number;
  timeoutMs?: number;
  /** Live steering (design §10 row 4): aborting stops the run between steps. */
  abortSignal?: AbortSignal;
  /** Scrubs secrets from tool outputs and compacted messages inside the worker loop. */
  redactor?: SecretRedactor;
  /** Org-approved skill versions for the agent's preloaded `skills:` (shipped file otherwise). */
  resolveSkillOverride?: SkillOverrideResolver;
  /** Called after every model step, before the stop check (per-step budget charging, telemetry). */
  onStepUsage?: WorkerLoopOptions['onStepUsage'];
  /** Raw (unredacted) tool calls of each finished step; the consumer redacts before storing. */
  onStepToolCalls?: WorkerLoopOptions['onStepToolCalls'];
  /** True ends the run after the current step (a shared campaign budget ran out). */
  shouldStop?: () => boolean;
  extractOutput?: (result: {
    text: string;
    toolResults: WorkerLoopExtractedStepResult[];
    steps: unknown[];
  }) => OUT;
}

/**
 * Thin wrapper over `runWorkerLoop`: turns one `AgentDefinition` + task into a run, defaulting the
 * step budget to the agent markdown's own `max_steps`. Refuses a tool the definition does not list;
 * model resolution and tool implementations are the caller's — this function does not reach into
 * the database.
 */
export async function runAgent<TOOLS extends ToolSet = ToolSet, OUT = unknown>(
  options: RunAgentOptions<TOOLS, OUT>,
): Promise<WorkerLoopResult<OUT>> {
  assertToolsAllowlisted(options.agent, Object.keys(options.tools), HARNESS_TOOLS);
  return runWorkerLoop<TOOLS, OUT>({
    model: options.model,
    callSettings: options.callSettings,
    instructions: options.agent.systemPrompt + (await renderAgentSkills(options.agent.frontmatter.skills, options.resolveSkillOverride)),
    prompt: options.task,
    tools: options.tools,
    fsm: options.fsm,
    maxSteps: options.maxSteps ?? options.agent.frontmatter.max_steps,
    timeoutMs: options.timeoutMs,
    ...(options.abortSignal ? { abortSignal: options.abortSignal } : {}),
    ...(options.redactor ? { redactor: options.redactor } : {}),
    ...(options.onStepUsage ? { onStepUsage: options.onStepUsage } : {}),
    ...(options.onStepToolCalls ? { onStepToolCalls: options.onStepToolCalls } : {}),
    ...(options.shouldStop ? { shouldStop: options.shouldStop } : {}),
    includeAuthorizedSecurityFraming: true,
    extractOutput: options.extractOutput,
  });
}
