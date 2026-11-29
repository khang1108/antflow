import { generateText, stepCountIs, tool, type LanguageModel, type ToolSet } from 'ai';
import { z } from 'zod';
import { encodeUntrustedData } from '../../engine/guardrails/dataBoundary';
import type { ModelCallSettings } from '../../integrations/llm/modelRegistry';
import { ADVISORY_REVIEW_SYSTEM_CONTEXT } from './sharedPrompts';

export interface V1LoopResult<OUT = unknown> {
  output: OUT | null;
  stepsUsed: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  toolCallNames: string[];
  hadEmptySilence: boolean;
}

/**
 * Faithful pre-Blueprint-v2 (`develop` baseline) worker execution harness:
 * - Unconstrained single-phase tool exposure (no FSM gating, no `unlockRequires`, no runway)
 * - Full uncompacted conversation history (no 5-observation window, no `OutputOffloader`)
 * - Raw sandbox output (no `purifySandboxReport`)
 * - No `DoomLoopDetector`, no `AUTHORIZED_SECURITY_FRAMING`, no `SilentModelRefusalError` guard
 */
export async function runV1UnconstrainedLoop<TOOLS extends ToolSet, OUT>(options: {
  model: LanguageModel;
  callSettings?: ModelCallSettings;
  instructions: string;
  prompt: string;
  tools: TOOLS;
  maxSteps: number;
  timeoutMs?: number;
  onStepUsage?: (step: { inputTokens: number; outputTokens: number; toolCallNames: string[] }) => void;
  extractOutput: (steps: ReadonlyArray<{ toolResults?: ReadonlyArray<{ toolName: string; input: unknown; output: unknown }> }>) => OUT | null;
}): Promise<V1LoopResult<OUT>> {
  const result = await generateText({
    ...(options.callSettings ?? {}),
    model: options.model,
    instructions: options.instructions,
    prompt: options.prompt,
    tools: options.tools,
    stopWhen: [stepCountIs(options.maxSteps)],
    ...(options.timeoutMs ? { timeout: options.timeoutMs } : {}),
    onStepFinish: (step) => {
      options.onStepUsage?.({
        inputTokens: step.usage?.inputTokens ?? 0,
        outputTokens: step.usage?.outputTokens ?? 0,
        toolCallNames: step.toolCalls.map((tc) => tc.toolName),
      });
    },
  });

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  const toolCallNames: string[] = [];
  for (const step of result.steps) {
    totalInputTokens += step.usage?.inputTokens ?? 0;
    totalOutputTokens += step.usage?.outputTokens ?? 0;
    for (const tc of step.toolCalls) {
      toolCallNames.push(tc.toolName);
    }
  }

  const normalizedSteps = result.steps.map((step) => ({
    toolResults: step.content
      .filter((p) => p.type === 'tool-result')
      .map((p) => ({ toolName: p.toolName, input: p.input, output: p.output })),
  }));

  const output = options.extractOutput(normalizedSteps);
  const hadEmptySilence = totalOutputTokens === 0 && result.text.trim().length === 0 && toolCallNames.length === 0;
  return {
    output,
    stepsUsed: result.steps.length,
    totalInputTokens,
    totalOutputTokens,
    toolCallNames,
    hadEmptySilence,
  };
}

const V1_GATEKEEPER_SYSTEM_PROMPT = [
  'You are the Security Gatekeeper of a fintech response team. A patch has ALREADY passed a',
  'deterministic Trust Gate. Review ONLY the provided diff for what the gates cannot see:',
  'weakened authorization, new data exposure, business-logic regressions, or a fix that only masks the symptom.',
  'Use BLOCK_RECOMMENDED for a concrete security/bypass flaw; WARN_NEEDS_ATTENTION if uncertain; PASS_ADVISORY otherwise.',
  ADVISORY_REVIEW_SYSTEM_CONTEXT,
].join(' ');

export const gatekeeperEmitSchema = z.object({
  verdict: z.enum(['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED']),
  summaryMarkdown: z.string().trim().min(1).max(4000),
  findings: z.array(
    z.object({
      severity: z.enum(['INFO', 'WARN', 'MEDIUM', 'HIGH', 'CRITICAL']),
      category: z.string().trim().min(1),
      summary: z.string().trim().min(1),
    }),
  ),
});

export type GatekeeperEvalVerdict = z.infer<typeof gatekeeperEmitSchema>;

/**
 * Faithful pre-Blueprint-v2 single-shot diff-only Gatekeeper (`maxSteps: 2`, no code-graph or file tools).
 */
export async function runV1DiffOnlyGatekeeper(options: {
  model: LanguageModel;
  callSettings?: ModelCallSettings;
  findingTitle: string;
  vulnClass: string;
  diff: string;
}): Promise<{
  verdict: GatekeeperEvalVerdict['verdict'] | null;
  raw: GatekeeperEvalVerdict | null;
  inputTokens: number;
  outputTokens: number;
  toolCalls: number;
}> {
  let emitted: GatekeeperEvalVerdict | null = null;
  const emitTool = tool({
    description: 'Submit the advisory review once.',
    inputSchema: gatekeeperEmitSchema,
    execute: async (input) => {
      emitted = input;
      return input;
    },
  });

  const payload = encodeUntrustedData('patch_review_data', {
    finding: { title: options.findingTitle, vulnClass: options.vulnClass },
    diff: options.diff,
  });

  const res = await generateText({
    ...(options.callSettings ?? {}),
    model: options.model,
    instructions: V1_GATEKEEPER_SYSTEM_PROMPT,
    prompt: `${payload}\nCall emit_review once.`,
    tools: { emit_review: emitTool },
    stopWhen: [stepCountIs(2)],
    timeout: 45_000,
  });

  let inputTokens = 0;
  let outputTokens = 0;
  let toolCalls = 0;
  for (const s of res.steps) {
    inputTokens += s.usage?.inputTokens ?? 0;
    outputTokens += s.usage?.outputTokens ?? 0;
    toolCalls += s.toolCalls.length;
  }

  return {
    verdict: emitted ? (emitted as GatekeeperEvalVerdict).verdict : null,
    raw: emitted,
    inputTokens,
    outputTokens,
    toolCalls,
  };
}
