import type { LanguageModelV3 } from '@ai-sdk/provider';
import type { ToolSet } from 'ai';
import { ForbiddenError } from '../../core/errors';
import type { ModelCallSettings } from '../../integrations/llm/modelRegistry';
import type { CapabilityGrantRecord } from '../../platform/workers/capabilityGrant.repository';
import { evaluateWorkerGrantDecision } from '../../platform/workers/workers.capabilities';
import type { AgentDefinition } from '../../contracts/playbook';
import { renderAgentSkills, type SkillOverrideResolver } from './definitions/skills';
import {
  runWorkerLoop,
  type WorkerFsmConfig,
  type WorkerLoopExtractedStepResult,
  type WorkerLoopOptions,
  type WorkerLoopResult,
} from './agentHarness';

/**
 * Maps a red-team agent tool name (frontmatter `tools:`) to the IAM action-scope it requires.
 * Tool names outside this map (query_code_graph, sandbox_http_probe, read_file_slice, ...) are not
 * red-team-specific capabilities — they are gated by their own existing mechanisms, not here.
 */
const REDTEAM_TOOL_ACTION_SCOPES: Record<string, string> = {
  blackboard_read: 'redteam:blackboard:read',
  blackboard_write: 'redteam:blackboard:write',
  spawn_agent: 'redteam:agent:spawn',
  submit_candidate: 'redteam:candidate:submit',
  // A cell result is a checked blackboard record, held by the same grant as a note.
  record_cell_result: 'redteam:blackboard:write',
  // A verified principal recipe is a blackboard record too; its test probe goes through the same
  // sandbox prober as sandbox_http_probe, so the agent also needs that tool's grant.
  register_principal_recipe: 'redteam:blackboard:write',
  // An open-hunt hypothesis is a coverage cell recorded on the campaign, like a blackboard entry.
  register_hypothesis: 'redteam:blackboard:write',
  // The judge's ruling (design §7); its citations are checked in code before it is stored.
  submit_verdict: 'redteam:verdict:submit',
  propose_skill_edit: 'redteam:skill:propose',
  record_target_note: 'redteam:skill:propose',
  // The advisory chain's step-3 record (design §6), written like a blackboard entry.
  submit_trigger_assessment: 'redteam:blackboard:write',
};

export interface AssertAgentToolsGrantedParams {
  agentName: string;
  requestedTools: readonly string[];
  grants: readonly CapabilityGrantRecord[];
  resourceScope: string;
  nowIso: string;
}

/**
 * Fails fast when an agent's frontmatter `tools:` list requests a red-team capability its owner
 * worker's effective IAM grants don't allow — `tools:` in agent markdown is a request, never a
 * grant (contracts/playbook.ts).
 */
export function assertAgentToolsGranted(params: AssertAgentToolsGrantedParams): void {
  for (const toolName of params.requestedTools) {
    const actionScope = REDTEAM_TOOL_ACTION_SCOPES[toolName];
    if (!actionScope) continue;
    const decision = evaluateWorkerGrantDecision(
      params.grants,
      actionScope,
      params.resourceScope,
      params.nowIso,
    );
    if (decision !== 'allow') {
      throw new ForbiddenError(
        `Agent '${params.agentName}' requests tool '${toolName}' (${actionScope}), which its owner ` +
          `worker is '${decision}' for on '${params.resourceScope}'`,
      );
    }
  }
}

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
  /** Org-approved skill versions for the agent's preloaded `skills:` (shipped file otherwise). */
  resolveSkillOverride?: SkillOverrideResolver;
  /** Called after every model step, before the stop check (per-step budget charging, telemetry). */
  onStepUsage?: WorkerLoopOptions['onStepUsage'];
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
 * step budget to the agent markdown's own `max_steps`. Model resolution, tool implementations and
 * IAM grant-checking (`assertAgentToolsGranted`) are the caller's responsibility — this function
 * does not reach into the database.
 */
export async function runAgent<TOOLS extends ToolSet = ToolSet, OUT = unknown>(
  options: RunAgentOptions<TOOLS, OUT>,
): Promise<WorkerLoopResult<OUT>> {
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
    ...(options.onStepUsage ? { onStepUsage: options.onStepUsage } : {}),
    ...(options.shouldStop ? { shouldStop: options.shouldStop } : {}),
    includeAuthorizedSecurityFraming: true,
    extractOutput: options.extractOutput,
  });
}
