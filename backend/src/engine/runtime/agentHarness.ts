import { createHash, randomUUID } from 'node:crypto';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import {
  generateText,
  stepCountIs,
  type ModelMessage,
  type ToolExecutionOptions,
  type ToolResultPart,
  type ToolSet,
} from 'ai';
import type { ModelCallSettings } from '../../integrations/llm/modelRegistry';
import { createSecretRedactor, type SecretRedactor } from '../guardrails/secretRedactor';

export const AUTHORIZED_SECURITY_FRAMING =
  'AUTHORIZATION CONTEXT: You are operating as an authorized defensive security verification agent inside an isolated, network-disabled sandbox on a registered product target with explicit owner authorization. All analysis, PoC validation, and remediation actions are scoped exclusively to defensive vulnerability verification and patching.';

export class SilentModelRefusalError extends Error {
  constructor(message = 'Model returned an empty response with zero output tokens and no tool calls') {
    super(message);
    this.name = 'SilentModelRefusalError';
  }
}

export type FsmPhaseTransition =
  | string
  | {
      target: string;
      when?: (input: unknown, output: unknown) => boolean;
    };

export interface FsmRuntimeSnapshot {
  stepNumber: number;
  maxSteps: number;
  currentPhase: string;
  succeededTools: ReadonlySet<string>;
  toolCallCounts: ReadonlyMap<string, number>;
  lastToolResults: ReadonlyArray<{
    toolName: string;
    input: unknown;
    output: unknown;
    isError: boolean;
  }>;
}

export interface FsmPhaseConfig {
  allowedTools: readonly string[];
  nextPhaseOnSuccess?: Record<string, FsmPhaseTransition>;
  unlockRequires?: (ctx: FsmRuntimeSnapshot) => string[];
}

export interface WorkerFsmConfig {
  initialPhase: string;
  phases: Record<string, FsmPhaseConfig>;
  terminalTools: readonly string[];
  submitRunwaySteps?: number;
}

export interface OffloadedArtifact {
  artifactId: string;
  toolName: string;
  toolCallId: string;
  originalChars: number;
  content: string;
}

export interface StepUsageEvent {
  stepNumber: number;
  phase: string;
  inputTokens: number;
  outputTokens: number;
}

export interface WorkerPhaseTransitionRecord {
  stepNumber: number;
  fromPhase: string;
  toPhase: string;
  triggerTool: string;
}

export interface WorkerTraceStep {
  stepNumber: number;
  phase: string;
  activeTools: string[];
  text: string;
  toolCalls: Array<{ toolName: string; toolCallId: string }>;
  inputTokens: number;
  outputTokens: number;
}

export type WorkerHaltedReason = 'completed' | 'doom_loop' | 'max_steps' | 'silent_refusal';

export interface WorkerAttemptTrace {
  steps: WorkerTraceStep[];
  phaseTransitions: WorkerPhaseTransitionRecord[];
  finishReason: string;
  haltedReason: WorkerHaltedReason;
  offloadedArtifacts: OffloadedArtifact[];
  totalInputTokens: number;
  totalOutputTokens: number;
}

export interface WorkerLoopExtractedStepResult {
  toolName: string;
  input: unknown;
  output: unknown;
  isError?: boolean;
}

export interface WorkerLoopOptions<TOOLS extends ToolSet = ToolSet, OUT = unknown> {
  model: LanguageModelV3;
  callSettings?: ModelCallSettings;
  instructions: string;
  prompt: string;
  tools: TOOLS;
  fsm: WorkerFsmConfig;
  maxSteps: number;
  timeoutMs?: number;
  redactor?: SecretRedactor;
  keepLastObservations?: number;
  includeAuthorizedSecurityFraming?: boolean;
  extractOutput?: (result: {
    text: string;
    toolResults: WorkerLoopExtractedStepResult[];
    steps: unknown[];
  }) => OUT;
  onStepUsage?: (usage: StepUsageEvent) => Promise<void> | void;
  abortSignal?: AbortSignal;
}

export interface WorkerLoopResult<OUT> {
  output: OUT;
  text: string;
  finalPhase: string;
  trace: WorkerAttemptTrace;
}

const ANSI_CSI_REGEX = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const ANSI_OSC_REGEX = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
const HEX_POINTER_REGEX = /\b0x[0-9a-f]{8,}\b/gi;
const INTERNAL_STACK_LINE_REGEX = /^\s*at\s+.*(?:node:internal\/|node_modules\/|internal\/modules\/)/;
const MAX_PURIFIED_REPORT_CHARS = 4000;
const MAX_INTERNAL_FRAMES = 2;

export function purifySandboxReport(raw: string): string {
  const withoutAnsi = raw.replace(ANSI_CSI_REGEX, '').replace(ANSI_OSC_REGEX, '');
  const normalizedHex = withoutAnsi.replace(HEX_POINTER_REGEX, '0xADDR');

  const lines = normalizedHex.split(/\r?\n/);
  const filtered: string[] = [];
  let internalCount = 0;
  let prunedCount = 0;

  for (const line of lines) {
    if (INTERNAL_STACK_LINE_REGEX.test(line)) {
      if (internalCount < MAX_INTERNAL_FRAMES) {
        filtered.push(line);
        internalCount += 1;
      } else {
        prunedCount += 1;
      }
    } else {
      if (prunedCount > 0) {
        filtered.push(`    [... ${prunedCount} internal stack frames omitted]`);
        prunedCount = 0;
      }
      filtered.push(line);
    }
  }
  if (prunedCount > 0) {
    filtered.push(`    [... ${prunedCount} internal stack frames omitted]`);
  }

  const collapsed = filtered.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (collapsed.length <= MAX_PURIFIED_REPORT_CHARS) {
    return collapsed;
  }
  const suffix = '\n...[truncated]';
  return `${collapsed.slice(0, MAX_PURIFIED_REPORT_CHARS - suffix.length)}${suffix}`;
}

const OLD_OUTPUT_OMITTED_REGEX =
  /^\[Old output omitted \(\d+ chars, tool=[^,]+, artifactId=[^\]]+\)\]$/;
const COMPACT_THRESHOLD_CHARS = 800;
const TOOL_OUTPUT_OFFLOAD_THRESHOLD_CHARS = 6000;
const TOOL_OUTPUT_HEAD_CHARS = 1800;
const TOOL_OUTPUT_TAIL_CHARS = 1200;

function stringifyToolResultOutput(output: ToolResultPart['output']): string {
  switch (output.type) {
    case 'text':
    case 'error-text':
      return output.value;
    case 'json':
    case 'error-json':
    case 'content':
      return JSON.stringify(output.value);
    case 'execution-denied':
      return output.reason ?? 'execution-denied';
  }
}

export function compactMessageHistory(
  messages: ModelMessage[],
  keepLastObservations = 5,
  redactor?: SecretRedactor,
): { messages: ModelMessage[]; offloadedArtifacts: OffloadedArtifact[] } {
  const observationCoords: Array<{ msgIdx: number; partIdx: number }> = [];
  for (let msgIdx = 0; msgIdx < messages.length; msgIdx += 1) {
    const msg = messages[msgIdx]!;
    if (msg.role !== 'tool' || !Array.isArray(msg.content)) continue;
    for (let partIdx = 0; partIdx < msg.content.length; partIdx += 1) {
      const part = msg.content[partIdx]!;
      if (part.type === 'tool-result') {
        observationCoords.push({ msgIdx, partIdx });
      }
    }
  }

  const keepCount = Math.max(0, keepLastObservations);
  const compactCutoff = Math.max(0, observationCoords.length - keepCount);
  const compactSet = new Set(
    observationCoords.slice(0, compactCutoff).map((c) => `${c.msgIdx}:${c.partIdx}`),
  );

  const offloadedArtifacts: OffloadedArtifact[] = [];
  const compactedMessages = messages.map((msg, msgIdx): ModelMessage => {
    if (msg.role !== 'tool' || !Array.isArray(msg.content)) {
      return msg;
    }

    let changed = false;
    const newContent = msg.content.map((part, partIdx) => {
      if (part.type !== 'tool-result' || !compactSet.has(`${msgIdx}:${partIdx}`)) {
        return part;
      }

      const rawText = stringifyToolResultOutput(part.output);
      if (OLD_OUTPUT_OMITTED_REGEX.test(rawText) || rawText.length <= COMPACT_THRESHOLD_CHARS) {
        return part;
      }

      const scrubbed = redactor ? redactor.redact(rawText) : rawText;
      const artifactId = `art_${randomUUID().slice(0, 8)}`;
      offloadedArtifacts.push({
        artifactId,
        toolName: part.toolName,
        toolCallId: part.toolCallId,
        originalChars: rawText.length,
        content: scrubbed,
      });

      changed = true;
      return {
        ...part,
        output: {
          type: 'text' as const,
          value: `[Old output omitted (${rawText.length} chars, tool=${part.toolName}, artifactId=${artifactId})]`,
        },
      };
    });

    if (!changed) {
      return msg;
    }
    return {
      ...msg,
      content: newContent,
    };
  });

  return { messages: compactedMessages, offloadedArtifacts };
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableSerialize(v)}`).join(',')}}`;
}

function hashToolInput(input: unknown): string {
  return createHash('sha256').update(stableSerialize(input)).digest('hex').slice(0, 16);
}

function isAsyncIterable(value: unknown): value is AsyncIterable<unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    Symbol.asyncIterator in value &&
    typeof (value as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === 'function'
  );
}

function wrapToolsWithRedactionAndOffload(
  tools: ToolSet,
  redactor: SecretRedactor,
  offloadedArtifacts: OffloadedArtifact[],
  seenOffloadedCallIds: Set<string>,
  terminalToolsSet: ReadonlySet<string>,
  rawOutputsByCallId: Map<string, unknown>,
): ToolSet {
  const wrapped: ToolSet = {};
  for (const [toolName, toolDef] of Object.entries(tools)) {
    const originalExecute = toolDef.execute;
    if (!originalExecute) {
      wrapped[toolName] = toolDef;
      continue;
    }

    wrapped[toolName] = {
      ...toolDef,
      execute: async (input: unknown, execOptions: ToolExecutionOptions<unknown>) => {
        const rawResult = originalExecute(input, execOptions);
        let resolved: unknown;
        if (isAsyncIterable(rawResult)) {
          for await (const chunk of rawResult) {
            resolved = chunk;
          }
        } else {
          resolved = await rawResult;
        }

        const redacted = redactor.redactObject(resolved);
        rawOutputsByCallId.set(execOptions.toolCallId, redacted);

        // Terminal submit tools carry final structured payloads parsed by callers — never truncate them.
        if (terminalToolsSet.has(toolName)) {
          return redacted;
        }

        const serialized =
          typeof redacted === 'string' ? redacted : JSON.stringify(redacted) ?? '';

        if (serialized.length > TOOL_OUTPUT_OFFLOAD_THRESHOLD_CHARS) {
          const artifactId = `art_${randomUUID().slice(0, 8)}`;
          if (!seenOffloadedCallIds.has(execOptions.toolCallId)) {
            seenOffloadedCallIds.add(execOptions.toolCallId);
            offloadedArtifacts.push({
              artifactId,
              toolName,
              toolCallId: execOptions.toolCallId,
              originalChars: serialized.length,
              content: serialized,
            });
          }
          const lineCount = serialized.split(/\r?\n/).length;
          const head = serialized.slice(0, TOOL_OUTPUT_HEAD_CHARS);
          const tail = serialized.slice(-TOOL_OUTPUT_TAIL_CHARS);
          return `${head}\n\n... [Output truncated: ${serialized.length} chars, ${lineCount} lines, artifactId=${artifactId}] ...\n\n${tail}`;
        }

        return redacted;
      },
    };
  }
  return wrapped;
}

export async function runWorkerLoop<TOOLS extends ToolSet = ToolSet, OUT = unknown>(
  options: WorkerLoopOptions<TOOLS, OUT>,
): Promise<WorkerLoopResult<OUT>> {
  const redactor = options.redactor ?? createSecretRedactor();
  const offloadedArtifacts: OffloadedArtifact[] = [];
  const seenOffloadedCallIds = new Set<string>();
  const rawOutputsByCallId = new Map<string, unknown>();
  const allToolNames = Object.keys(options.tools);
  const terminalToolsSet = new Set(options.fsm.terminalTools);
  const wrappedTools = wrapToolsWithRedactionAndOffload(
    options.tools,
    redactor,
    offloadedArtifacts,
    seenOffloadedCallIds,
    terminalToolsSet,
    rawOutputsByCallId,
  );
  const runwaySteps = options.fsm.submitRunwaySteps ?? 2;
  const keepLastObservations = options.keepLastObservations ?? 5;

  const baseInstructions = options.includeAuthorizedSecurityFraming
    ? `${options.instructions}\n\n${AUTHORIZED_SECURITY_FRAMING}`
    : options.instructions;

  let currentPhase = options.fsm.initialPhase;
  const succeededTools = new Set<string>();
  const toolCallCounts = new Map<string, number>();
  const lastToolResults: Array<{
    toolName: string;
    input: unknown;
    output: unknown;
    isError: boolean;
  }> = [];
  const allExtractedResults: WorkerLoopExtractedStepResult[] = [];
  const traceSteps: WorkerTraceStep[] = [];
  const phaseTransitions: WorkerPhaseTransitionRecord[] = [];
  const stepActiveToolsMap = new Map<number, string[]>();

  let terminalSucceeded = false;
  let lastCallSignature: string | null = null;
  let consecutiveIdenticalCount = 0;
  let doomLoopHint: string | null = null;
  let doomLoopTriggered = false;

  const result = await generateText({
    ...(options.callSettings ?? {}),
    model: options.model,
    instructions: baseInstructions,
    prompt: options.prompt,
    tools: wrappedTools,
    ...(options.timeoutMs !== undefined ? { timeout: options.timeoutMs } : {}),
    ...(options.abortSignal !== undefined ? { abortSignal: options.abortSignal } : {}),
    prepareStep: ({ stepNumber, messages }) => {
      const compacted = compactMessageHistory(messages, keepLastObservations, redactor);
      for (const art of compacted.offloadedArtifacts) {
        if (!seenOffloadedCallIds.has(art.toolCallId)) {
          seenOffloadedCallIds.add(art.toolCallId);
          offloadedArtifacts.push(art);
        }
      }

      const phaseCfg = options.fsm.phases[currentPhase];
      const phaseAllowed = (phaseCfg?.allowedTools ?? []).filter((name) =>
        allToolNames.includes(name),
      );
      const runwayActive =
        stepNumber >= options.maxSteps - runwaySteps &&
        options.fsm.terminalTools.length > 0 &&
        !terminalSucceeded;

      const reminders: string[] = [];
      let activeTools: string[];

      if (runwayActive) {
        activeTools = options.fsm.terminalTools.filter((name) => allToolNames.includes(name));
        reminders.push(
          `SUBMIT RUNWAY: Step budget is nearly exhausted (step ${stepNumber + 1} of ${options.maxSteps}). Call a terminal tool (${activeTools.join(', ')}) immediately to submit your final result.`,
        );
      } else {
        const snapshot: FsmRuntimeSnapshot = {
          stepNumber,
          maxSteps: options.maxSteps,
          currentPhase,
          succeededTools: new Set(succeededTools),
          toolCallCounts: new Map(toolCallCounts),
          lastToolResults: [...lastToolResults],
        };
        const lockedTools = phaseCfg?.unlockRequires ? phaseCfg.unlockRequires(snapshot) : [];
        const lockedSet = new Set(lockedTools);
        activeTools = phaseAllowed.filter((name) => !lockedSet.has(name));
        const activeLockedNames = lockedTools.filter((name) => phaseAllowed.includes(name));
        if (activeLockedNames.length > 0) {
          reminders.push(
            `Precondition notice: Tools [${activeLockedNames.join(', ')}] are currently locked until required precondition tools succeed.`,
          );
        }
      }

      if (doomLoopHint) {
        reminders.push(doomLoopHint);
      }

      stepActiveToolsMap.set(stepNumber, activeTools);
      const stepInstructions =
        reminders.length > 0
          ? `${baseInstructions}\n\n[RUNTIME GUIDANCE]\n${reminders.join('\n')}`
          : baseInstructions;

      return {
        activeTools,
        instructions: stepInstructions,
        ...(compacted.offloadedArtifacts.length > 0 ? { messages: compacted.messages } : {}),
      };
    },
    stopWhen: [
      stepCountIs(options.maxSteps),
      () => doomLoopTriggered || terminalSucceeded,
    ],
    onStepFinish: async (step) => {
      const stepPhase = currentPhase;
      const stepActiveTools = stepActiveToolsMap.get(step.stepNumber) ?? [];
      const inputTokens = step.usage?.inputTokens ?? 0;
      const outputTokens = step.usage?.outputTokens ?? 0;

      await options.onStepUsage?.({
        stepNumber: step.stepNumber,
        phase: stepPhase,
        inputTokens,
        outputTokens,
      });

      traceSteps.push({
        stepNumber: step.stepNumber,
        phase: stepPhase,
        activeTools: stepActiveTools,
        text: step.text,
        toolCalls: step.toolCalls.map((tc) => ({
          toolName: tc.toolName,
          toolCallId: tc.toolCallId,
        })),
        inputTokens,
        outputTokens,
      });

      const stepOutcomes: Array<{
        toolCallId?: string;
        toolName: string;
        input: unknown;
        output: unknown;
        isError: boolean;
      }> = [];

      for (const part of step.content) {
        if (part.type === 'tool-result') {
          const rawOutput = rawOutputsByCallId.get(part.toolCallId) ?? part.output;
          const isOutputError =
            typeof rawOutput === 'object' &&
            rawOutput !== null &&
            'isError' in rawOutput &&
            (rawOutput as { isError?: unknown }).isError === true;
          stepOutcomes.push({
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            input: part.input,
            output: rawOutput,
            isError: isOutputError,
          });
        } else if (part.type === 'tool-error') {
          stepOutcomes.push({
            toolCallId: part.toolCallId,
            toolName: part.toolName,
            input: part.input,
            output: part.error,
            isError: true,
          });
        }
      }

      for (const outcome of stepOutcomes) {
        toolCallCounts.set(outcome.toolName, (toolCallCounts.get(outcome.toolName) ?? 0) + 1);
        lastToolResults.push({
          toolName: outcome.toolName,
          input: outcome.input,
          output: outcome.output,
          isError: outcome.isError,
        });
        allExtractedResults.push({
          toolName: outcome.toolName,
          input: outcome.input,
          output: outcome.output,
          isError: outcome.isError,
        });
        if (!outcome.isError) {
          succeededTools.add(outcome.toolName);
          if (terminalToolsSet.has(outcome.toolName)) {
            terminalSucceeded = true;
          }
        }
      }

      if (stepOutcomes.length === 0) {
        lastCallSignature = null;
        consecutiveIdenticalCount = 0;
        doomLoopHint = null;
      } else {
        const eligibleForDoomLoop = stepOutcomes.some(
          (o) => o.isError || !terminalToolsSet.has(o.toolName),
        );
        if (eligibleForDoomLoop) {
          const sig = stepOutcomes
            .map((o) => `${o.toolName}:${hashToolInput(o.input)}:${o.isError ? 'err' : 'ok'}`)
            .join('|');
          if (sig === lastCallSignature) {
            consecutiveIdenticalCount += 1;
          } else {
            lastCallSignature = sig;
            consecutiveIdenticalCount = 1;
          }

          if (consecutiveIdenticalCount === 2) {
            const repeatedNames = Array.from(new Set(stepOutcomes.map((o) => o.toolName))).join(', ');
            const hadError = stepOutcomes.some((o) => o.isError);
            doomLoopHint = hadError
              ? `Remediation hint: Tool(s) [${repeatedNames}] failed twice consecutively with identical arguments. Stop repeating the same failing call; inspect the error and remediate with a different approach.`
              : `Remediation hint: Tool(s) [${repeatedNames}] repeated identically twice in a row. Avoid repeating non-terminal calls; change arguments or advance to your next action.`;
          } else if (consecutiveIdenticalCount >= 3) {
            doomLoopTriggered = true;
            doomLoopHint = null;
          } else {
            doomLoopHint = null;
          }
        } else {
          lastCallSignature = null;
          consecutiveIdenticalCount = 0;
          doomLoopHint = null;
        }
      }

      if (!doomLoopTriggered) {
        const phaseCfg = options.fsm.phases[currentPhase];
        for (const outcome of stepOutcomes) {
          if (outcome.isError) continue;
          const transition = phaseCfg?.nextPhaseOnSuccess?.[outcome.toolName];
          if (!transition) continue;
          const target = typeof transition === 'string' ? transition : transition.target;
          const matches =
            typeof transition === 'string'
              ? true
              : transition.when
                ? transition.when(outcome.input, outcome.output)
                : true;
          if (matches && target !== currentPhase && options.fsm.phases[target]) {
            const fromPhase = currentPhase;
            currentPhase = target;
            phaseTransitions.push({
              stepNumber: step.stepNumber,
              fromPhase,
              toPhase: target,
              triggerTool: outcome.toolName,
            });
            break;
          }
        }
      }
    },
  });

  const totalInputTokens = traceSteps.reduce((sum, s) => sum + s.inputTokens, 0);
  const totalOutputTokens = traceSteps.reduce((sum, s) => sum + s.outputTokens, 0);

  const allStepsEmpty =
    traceSteps.length === 0 ||
    traceSteps.every((s) => s.text.trim().length === 0 && s.toolCalls.length === 0);
  if (totalOutputTokens === 0 && allStepsEmpty) {
    throw new SilentModelRefusalError();
  }

  const haltedReason: WorkerHaltedReason = doomLoopTriggered
    ? 'doom_loop'
    : terminalSucceeded
      ? 'completed'
      : traceSteps.length >= options.maxSteps
        ? 'max_steps'
        : 'completed';

  const lastStep = result.steps[result.steps.length - 1];
  const finishReason = String(lastStep?.finishReason ?? result.finishReason ?? 'stop');

  const output = options.extractOutput
    ? options.extractOutput({
        text: result.text,
        toolResults: allExtractedResults,
        steps: result.steps,
      })
    : (result.text as OUT);

  return {
    output,
    text: result.text,
    finalPhase: currentPhase,
    trace: {
      steps: traceSteps,
      phaseTransitions,
      finishReason,
      haltedReason,
      offloadedArtifacts,
      totalInputTokens,
      totalOutputTokens,
    },
  };
}
