import { createHash, randomUUID } from 'node:crypto';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import {
  generateText,
  stepCountIs,
  tool,
  type ModelMessage,
  type ToolExecutionOptions,
  type ToolResultPart,
  type ToolSet,
} from 'ai';
import { z } from 'zod';
import type { ModelCallSettings } from '../../integrations/llm/modelRegistry';
import { createSecretRedactor, type SecretRedactor } from '../../engine/guardrails/secretRedactor';

export const AUTHORIZED_SECURITY_FRAMING =
  'AUTHORIZATION CONTEXT: You are operating as an authorized defensive security verification agent inside an isolated, network-disabled sandbox on a registered product target with explicit owner authorization. All analysis, PoC validation, and remediation actions are scoped exclusively to defensive vulnerability verification and patching.';

export const UPDATE_SCRATCHPAD_TOOL_NAME = 'update_scratchpad' as const;

export interface InvestigationScratchpad {
  verifiedGuards: string[];
  ruledOutPaths: string[];
  activeHypotheses: string[];
  probeObservations: string[];
  notes: string[];
  updatedAtStep: number;
  revision: number;
}

export interface InvestigationScratchpadPatch {
  mode?: 'merge' | 'replace';
  verifiedGuards?: string[];
  ruledOutPaths?: string[];
  activeHypotheses?: string[];
  probeObservations?: string[];
  notes?: string[];
}

export interface ProgressStepBudget {
  baseSteps: number;
  maxExtendedSteps: number;
  extendPerNovelStep?: number;
}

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
  scratchpad?: InvestigationScratchpad;
  effectiveMaxSteps?: number;
  novelStepsCount?: number;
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
  progressBudget?: ProgressStepBudget;
  enableScratchpad?: boolean;
  initialScratchpad?:
    | Partial<Omit<InvestigationScratchpad, 'updatedAtStep' | 'revision'>>
    | InvestigationScratchpad;
  timeoutMs?: number;
  redactor?: SecretRedactor;
  keepLastObservations?: number;
  includeAuthorizedSecurityFraming?: boolean;
  extractOutput?: (result: {
    text: string;
    toolResults: WorkerLoopExtractedStepResult[];
    steps: unknown[];
    scratchpad?: InvestigationScratchpad;
  }) => OUT;
  onStepUsage?: (usage: StepUsageEvent) => Promise<void> | void;
  /**
   * Every tool call a step made, with its raw input and output, once the step finished. Raw means
   * unredacted: a consumer that stores or shows them must redact and mask first.
   */
  onStepToolCalls?: (event: StepToolCallsEvent) => Promise<void> | void;
  /** Checked after every step (once onStepUsage ran): true ends the loop, e.g. a shared budget ran out. */
  shouldStop?: () => boolean;
  abortSignal?: AbortSignal;
}

export interface StepToolCallsEvent {
  stepNumber: number;
  calls: Array<{ toolName: string; input: unknown; output: unknown; isError: boolean }>;
}

export interface WorkerLoopResult<OUT> {
  output: OUT;
  text: string;
  finalPhase: string;
  scratchpad?: InvestigationScratchpad;
  trace: WorkerAttemptTrace;
}

const SCRATCHPAD_SECTION_KEYS = [
  'verifiedGuards',
  'ruledOutPaths',
  'activeHypotheses',
  'probeObservations',
  'notes',
] as const;
type ScratchpadSectionKey = (typeof SCRATCHPAD_SECTION_KEYS)[number];

const MAX_SCRATCHPAD_ITEMS_PER_SECTION = 12;
const MAX_SCRATCHPAD_ITEM_CHARS = 280;
const MAX_RENDERED_SCRATCHPAD_CHARS = 3200;
const SCRATCHPAD_FOOTER = '[/PINNED INVESTIGATION SCRATCHPAD]';
const CLOSED_SCRATCHPAD_BLOCK_REGEX =
  /\[PINNED INVESTIGATION SCRATCHPAD\b[^\]]*\][\s\S]*?\[\/PINNED INVESTIGATION SCRATCHPAD\]/g;
const OPEN_SCRATCHPAD_BLOCK_REGEX =
  /\[PINNED INVESTIGATION SCRATCHPAD\b[^\]]*\][\s\S]*?(?=\n\n\[[A-Z][^\]]*\]|$)/;

const scratchpadPatchInputSchema = z.object({
  mode: z
    .enum(['merge', 'replace'])
    .optional()
    .describe('Use "merge" (default) to append unique items or "replace" to overwrite provided sections.'),
  verifiedGuards: z
    .array(z.string())
    .optional()
    .describe('Verified authentication, authorization, or validation guards observed in code.'),
  ruledOutPaths: z
    .array(z.string())
    .optional()
    .describe('Routes, sinks, or attack vectors proven safe or unreachable.'),
  activeHypotheses: z
    .array(z.string())
    .optional()
    .describe('Current candidate vulnerability or remediation hypotheses under investigation.'),
  probeObservations: z
    .array(z.string())
    .optional()
    .describe('Key concrete findings from code slices, sandbox runs, or HTTP probes.'),
  notes: z
    .array(z.string())
    .optional()
    .describe('Additional concise engineering deductions that must survive history compaction.'),
});

export function createEmptyScratchpad(): InvestigationScratchpad {
  return {
    verifiedGuards: [],
    ruledOutPaths: [],
    activeHypotheses: [],
    probeObservations: [],
    notes: [],
    updatedAtStep: 0,
    revision: 0,
  };
}

function cloneScratchpad(scratchpad: InvestigationScratchpad): InvestigationScratchpad {
  return {
    verifiedGuards: [...scratchpad.verifiedGuards],
    ruledOutPaths: [...scratchpad.ruledOutPaths],
    activeHypotheses: [...scratchpad.activeHypotheses],
    probeObservations: [...scratchpad.probeObservations],
    notes: [...scratchpad.notes],
    updatedAtStep: scratchpad.updatedAtStep,
    revision: scratchpad.revision,
  };
}

export function hasScratchpadEntries(scratchpad: InvestigationScratchpad | undefined): boolean {
  if (!scratchpad) return false;
  return SCRATCHPAD_SECTION_KEYS.some((key) => scratchpad[key].length > 0);
}

function normalizeScratchpadEntry(raw: string, redactor: SecretRedactor): string {
  const scrubbed = redactor.redact(raw).trim();
  if (scrubbed.length === 0) {
    return '';
  }
  const clipped =
    scrubbed.length > MAX_SCRATCHPAD_ITEM_CHARS
      ? scrubbed.slice(0, MAX_SCRATCHPAD_ITEM_CHARS).trimEnd()
      : scrubbed;
  const reScrubbed = redactor.redact(clipped);
  return reScrubbed.length > MAX_SCRATCHPAD_ITEM_CHARS
    ? reScrubbed.slice(0, MAX_SCRATCHPAD_ITEM_CHARS).trimEnd()
    : reScrubbed;
}

function normalizeScratchpadSection(
  existing: readonly string[],
  incoming: readonly string[] | undefined,
  mode: 'merge' | 'replace',
  redactor: SecretRedactor,
): string[] {
  if (incoming === undefined) {
    return normalizeScratchpadList(existing, redactor);
  }
  if (mode === 'replace') {
    return normalizeScratchpadList(incoming, redactor);
  }
  const normExisting = normalizeScratchpadList(existing, redactor);
  const normIncoming = incoming
    .map((item) => normalizeScratchpadEntry(item, redactor))
    .filter((item) => item.length > 0);
  if (normIncoming.length === 0) {
    return normExisting;
  }

  const combined = [...normExisting, ...normIncoming];
  const distinctSet = new Set(combined);
  if (distinctSet.size <= MAX_SCRATCHPAD_ITEMS_PER_SECTION) {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const item of combined) {
      if (seen.has(item)) continue;
      seen.add(item);
      unique.push(item);
    }
    return unique;
  }

  // Overflow (> 12 unique items): keep the 12 newest unique entries.
  const newestReversed: string[] = [];
  const seenFromRight = new Set<string>();
  for (let i = combined.length - 1; i >= 0; i -= 1) {
    const item = combined[i]!;
    if (seenFromRight.has(item)) continue;
    seenFromRight.add(item);
    newestReversed.push(item);
    if (newestReversed.length >= MAX_SCRATCHPAD_ITEMS_PER_SECTION) {
      break;
    }
  }
  return newestReversed.reverse();
}

function normalizeScratchpadList(items: readonly string[], redactor: SecretRedactor): string[] {
  const normalized = items
    .map((item) => normalizeScratchpadEntry(item, redactor))
    .filter((item) => item.length > 0);
  const distinctSet = new Set(normalized);
  if (distinctSet.size <= MAX_SCRATCHPAD_ITEMS_PER_SECTION) {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const item of normalized) {
      if (seen.has(item)) continue;
      seen.add(item);
      unique.push(item);
    }
    return unique;
  }

  const newestReversed: string[] = [];
  const seenFromRight = new Set<string>();
  for (let i = normalized.length - 1; i >= 0; i -= 1) {
    const item = normalized[i]!;
    if (seenFromRight.has(item)) continue;
    seenFromRight.add(item);
    newestReversed.push(item);
    if (newestReversed.length >= MAX_SCRATCHPAD_ITEMS_PER_SECTION) {
      break;
    }
  }
  return newestReversed.reverse();
}

function stringArraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function applyScratchpadPatch(
  current: InvestigationScratchpad,
  patch: InvestigationScratchpadPatch,
  stepNumber: number,
  redactor: SecretRedactor,
): { next: InvestigationScratchpad; changed: boolean } {
  const mode = patch.mode ?? 'merge';
  const nextSections: Record<ScratchpadSectionKey, string[]> = {
    verifiedGuards: normalizeScratchpadSection(
      current.verifiedGuards,
      patch.verifiedGuards,
      mode,
      redactor,
    ),
    ruledOutPaths: normalizeScratchpadSection(
      current.ruledOutPaths,
      patch.ruledOutPaths,
      mode,
      redactor,
    ),
    activeHypotheses: normalizeScratchpadSection(
      current.activeHypotheses,
      patch.activeHypotheses,
      mode,
      redactor,
    ),
    probeObservations: normalizeScratchpadSection(
      current.probeObservations,
      patch.probeObservations,
      mode,
      redactor,
    ),
    notes: normalizeScratchpadSection(current.notes, patch.notes, mode, redactor),
  };

  const changed = SCRATCHPAD_SECTION_KEYS.some(
    (key) => !stringArraysEqual(current[key], nextSections[key]),
  );

  return {
    next: {
      ...nextSections,
      updatedAtStep: changed ? stepNumber : current.updatedAtStep,
      revision: changed ? current.revision + 1 : current.revision,
    },
    changed,
  };
}

function initializeScratchpad(
  initial:
    | Partial<Omit<InvestigationScratchpad, 'updatedAtStep' | 'revision'>>
    | InvestigationScratchpad
    | undefined,
  redactor: SecretRedactor,
): InvestigationScratchpad {
  const empty = createEmptyScratchpad();
  if (!initial) {
    return empty;
  }
  const applied = applyScratchpadPatch(
    empty,
    {
      mode: 'replace',
      verifiedGuards: initial.verifiedGuards,
      ruledOutPaths: initial.ruledOutPaths,
      activeHypotheses: initial.activeHypotheses,
      probeObservations: initial.probeObservations,
      notes: initial.notes,
    },
    0,
    redactor,
  );
  const explicitRevision =
    'revision' in initial && typeof initial.revision === 'number' ? initial.revision : undefined;
  const explicitUpdatedAtStep =
    'updatedAtStep' in initial && typeof initial.updatedAtStep === 'number'
      ? initial.updatedAtStep
      : undefined;
  return {
    ...applied.next,
    revision: explicitRevision ?? applied.next.revision,
    updatedAtStep: explicitUpdatedAtStep ?? applied.next.updatedAtStep,
  };
}

export function renderScratchpadBlock(scratchpad: InvestigationScratchpad | undefined): string {
  if (!scratchpad || !hasScratchpadEntries(scratchpad)) {
    return '';
  }

  const header = `[PINNED INVESTIGATION SCRATCHPAD (rev ${scratchpad.revision}, step ${scratchpad.updatedAtStep})]`;
  const nonEmptySections = SCRATCHPAD_SECTION_KEYS.filter((key) => scratchpad[key].length > 0);

  const fullSectionBlocks = nonEmptySections.map((key) => {
    const lines = scratchpad[key].map((item) => `- ${item}`);
    return `${key}:\n${lines.join('\n')}`;
  });
  const fullRendered = `${header}\n${fullSectionBlocks.join('\n')}\n${SCRATCHPAD_FOOTER}`;
  if (fullRendered.length <= MAX_RENDERED_SCRATCHPAD_CHARS) {
    return fullRendered;
  }

  const structuralOverhead =
    header.length + 1 + SCRATCHPAD_FOOTER.length + 1 + Math.max(0, nonEmptySections.length - 1);
  const totalSectionBudget = Math.max(
    nonEmptySections.length * 32,
    MAX_RENDERED_SCRATCHPAD_CHARS - structuralOverhead,
  );
  const perSectionBudget = Math.floor(totalSectionBudget / nonEmptySections.length);

  const boundedBlocks = nonEmptySections.map((key) => {
    const items = scratchpad[key];
    const sectionHeader = `${key}:`;
    let remaining = perSectionBudget - sectionHeader.length - 1;
    const keptNewestReversed: string[] = [];

    for (let idx = items.length - 1; idx >= 0; idx -= 1) {
      const omissionReserve = idx > 0 ? 36 : 0;
      const availableForLine = remaining - omissionReserve - (keptNewestReversed.length > 0 ? 1 : 0);
      if (availableForLine < 6) {
        if (keptNewestReversed.length === 0) {
          const forcedMax = Math.max(4, remaining - omissionReserve - 2);
          const clippedItem =
            items[idx]!.length > forcedMax
              ? `${items[idx]!.slice(0, Math.max(1, forcedMax - 3))}...`
              : items[idx]!;
          const bullet = `- ${clippedItem}`;
          keptNewestReversed.push(bullet);
          remaining -= bullet.length;
        }
        break;
      }

      const maxItemLen = availableForLine - 2;
      if (items[idx]!.length <= maxItemLen) {
        const bullet = `- ${items[idx]!}`;
        keptNewestReversed.push(bullet);
        remaining -= bullet.length + (keptNewestReversed.length > 1 ? 1 : 0);
      } else if (keptNewestReversed.length === 0) {
        const clippedItem = `${items[idx]!.slice(0, Math.max(1, maxItemLen - 3))}...`;
        const bullet = `- ${clippedItem}`;
        keptNewestReversed.push(bullet);
        remaining -= bullet.length;
        break;
      } else {
        break;
      }
    }

    const omittedCount = items.length - keptNewestReversed.length;
    const orderedBullets = keptNewestReversed.reverse();
    if (omittedCount > 0) {
      orderedBullets.unshift(`- ... (${omittedCount} earlier items omitted)`);
    }
    return `${sectionHeader}\n${orderedBullets.join('\n')}`;
  });

  const bounded = `${header}\n${boundedBlocks.join('\n')}\n${SCRATCHPAD_FOOTER}`;
  if (bounded.length <= MAX_RENDERED_SCRATCHPAD_CHARS) {
    return bounded;
  }

  const maxBodyChars = Math.max(
    0,
    MAX_RENDERED_SCRATCHPAD_CHARS - header.length - SCRATCHPAD_FOOTER.length - 6,
  );
  return `${header}\n${boundedBlocks.join('\n').slice(0, maxBodyChars)}\n...\n${SCRATCHPAD_FOOTER}`;
}

function upsertPinnedScratchpadInSystemContent(existingContent: string, block: string): string {
  if (CLOSED_SCRATCHPAD_BLOCK_REGEX.test(existingContent)) {
    CLOSED_SCRATCHPAD_BLOCK_REGEX.lastIndex = 0;
    let replacedFirst = false;
    return existingContent
      .replace(CLOSED_SCRATCHPAD_BLOCK_REGEX, () => {
        if (!replacedFirst) {
          replacedFirst = true;
          return block;
        }
        return '';
      })
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  if (OPEN_SCRATCHPAD_BLOCK_REGEX.test(existingContent)) {
    return existingContent.replace(OPEN_SCRATCHPAD_BLOCK_REGEX, block);
  }
  return existingContent.trim().length > 0 ? `${existingContent}\n\n${block}` : block;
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

function redactAssistantMessage(
  msg: Extract<ModelMessage, { role: 'assistant' }>,
  redactor: SecretRedactor,
): ModelMessage {
  if (typeof msg.content === 'string') {
    const scrubbed = redactor.redact(msg.content);
    return scrubbed === msg.content ? msg : { ...msg, content: scrubbed };
  }
  if (!Array.isArray(msg.content)) {
    return msg;
  }

  let changed = false;
  const nextParts = msg.content.map((part) => {
    if ((part.type === 'text' || part.type === 'reasoning') && typeof part.text === 'string') {
      const scrubbedText = redactor.redact(part.text);
      if (scrubbedText === part.text) {
        return part;
      }
      changed = true;
      return { ...part, text: scrubbedText };
    }
    if (part.type === 'tool-call') {
      const scrubbedInput = redactor.redactObject(part.input);
      if (stableSerialize(scrubbedInput) === stableSerialize(part.input)) {
        return part;
      }
      changed = true;
      return { ...part, input: scrubbedInput };
    }
    return part;
  });

  if (!changed) {
    return msg;
  }
  return {
    ...msg,
    content: nextParts,
  };
}

export function compactMessageHistory(
  messages: ModelMessage[],
  keepLastObservations = 5,
  redactor?: SecretRedactor,
  pinnedScratchpad?: InvestigationScratchpad,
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
    if (msg.role === 'assistant') {
      return redactor ? redactAssistantMessage(msg, redactor) : msg;
    }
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

  if (pinnedScratchpad && hasScratchpadEntries(pinnedScratchpad) && compactCutoff > 0) {
    const rawBlock = renderScratchpadBlock(pinnedScratchpad);
    const block = redactor ? redactor.redact(rawBlock) : rawBlock;
    const firstMsg = compactedMessages[0];
    if (firstMsg && firstMsg.role === 'system' && typeof firstMsg.content === 'string') {
      const clonedSystemMsg: ModelMessage = {
        ...firstMsg,
        content: upsertPinnedScratchpadInSystemContent(firstMsg.content, block),
      };
      return {
        messages: [clonedSystemMsg, ...compactedMessages.slice(1)],
        offloadedArtifacts,
      };
    }
    return {
      messages: [{ role: 'system', content: block }, ...compactedMessages],
      offloadedArtifacts,
    };
  }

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

  let scratchpad = initializeScratchpad(options.initialScratchpad, redactor);
  let currentStepNumber = 0;
  const scratchpadChangedCallIds = new Set<string>();

  const effectiveTools: ToolSet = { ...options.tools };
  const usedBuiltInScratchpadTool =
    Boolean(options.enableScratchpad) && !(UPDATE_SCRATCHPAD_TOOL_NAME in effectiveTools);

  if (usedBuiltInScratchpadTool) {
    effectiveTools[UPDATE_SCRATCHPAD_TOOL_NAME] = tool({
      description:
        'Pin concise, verified investigation findings (verifiedGuards, ruledOutPaths, activeHypotheses, probeObservations, notes) so key deductions survive history compaction.',
      inputSchema: scratchpadPatchInputSchema,
      execute: async (input, execOptions) => {
        const applied = applyScratchpadPatch(scratchpad, input, currentStepNumber, redactor);
        scratchpad = applied.next;
        if (applied.changed) {
          scratchpadChangedCallIds.add(execOptions.toolCallId);
        }
        return {
          ok: true,
          revision: scratchpad.revision,
          counts: {
            verifiedGuards: scratchpad.verifiedGuards.length,
            ruledOutPaths: scratchpad.ruledOutPaths.length,
            activeHypotheses: scratchpad.activeHypotheses.length,
            probeObservations: scratchpad.probeObservations.length,
            notes: scratchpad.notes.length,
          },
        };
      },
    });
  }

  const allToolNames = Object.keys(effectiveTools);
  const terminalToolsSet = new Set(options.fsm.terminalTools);
  const wrappedTools = wrapToolsWithRedactionAndOffload(
    effectiveTools,
    redactor,
    offloadedArtifacts,
    seenOffloadedCallIds,
    terminalToolsSet,
    rawOutputsByCallId,
  );
  const runwaySteps = options.fsm.submitRunwaySteps ?? 2;
  const keepLastObservations = options.keepLastObservations ?? 5;

  const baseSteps = options.progressBudget
    ? Math.max(1, options.progressBudget.baseSteps)
    : options.maxSteps;
  const maxExtendedSteps = options.progressBudget
    ? Math.max(baseSteps, options.progressBudget.maxExtendedSteps)
    : options.maxSteps;
  const extendPerNovelStep = options.progressBudget
    ? Math.max(1, options.progressBudget.extendPerNovelStep ?? 1)
    : 0;
  let effectiveMaxSteps = baseSteps;
  const seenNovelCallKeys = new Set<string>();
  let novelStepsCount = 0;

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
      currentStepNumber = stepNumber;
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
        stepNumber >= effectiveMaxSteps - runwaySteps &&
        options.fsm.terminalTools.length > 0 &&
        !terminalSucceeded;

      const reminders: string[] = [];
      let activeTools: string[];

      if (runwayActive) {
        activeTools = options.fsm.terminalTools.filter((name) => allToolNames.includes(name));
        reminders.push(
          `SUBMIT RUNWAY: Step budget is nearly exhausted (step ${stepNumber + 1} of ${effectiveMaxSteps}). Call a terminal tool (${activeTools.join(', ')}) immediately to submit your final result.`,
        );
      } else {
        const snapshot: FsmRuntimeSnapshot = {
          stepNumber,
          maxSteps: effectiveMaxSteps,
          currentPhase,
          succeededTools: new Set(succeededTools),
          toolCallCounts: new Map(toolCallCounts),
          lastToolResults: [...lastToolResults],
        };
        const lockedTools = phaseCfg?.unlockRequires ? phaseCfg.unlockRequires(snapshot) : [];
        const lockedSet = new Set(lockedTools);
        const phaseAllowsNonTerminal = phaseAllowed.some((t) => !terminalToolsSet.has(t));
        const phaseCandidates =
          options.enableScratchpad &&
          phaseAllowsNonTerminal &&
          allToolNames.includes(UPDATE_SCRATCHPAD_TOOL_NAME) &&
          !phaseAllowed.includes(UPDATE_SCRATCHPAD_TOOL_NAME)
            ? [...phaseAllowed, UPDATE_SCRATCHPAD_TOOL_NAME]
            : phaseAllowed;
        activeTools = phaseCandidates.filter((name) => !lockedSet.has(name));
        const activeLockedNames = lockedTools.filter((name) => phaseCandidates.includes(name));
        if (activeLockedNames.length > 0) {
          reminders.push(
            `Precondition notice: Tools [${activeLockedNames.join(', ')}] are currently locked until required precondition tools succeed.`,
          );
        }
        if (
          options.enableScratchpad &&
          !hasScratchpadEntries(scratchpad) &&
          activeTools.includes(UPDATE_SCRATCHPAD_TOOL_NAME)
        ) {
          reminders.push(
            `Scratchpad available: Call ${UPDATE_SCRATCHPAD_TOOL_NAME} to pin verifiedGuards, ruledOutPaths, activeHypotheses, and probeObservations across history compaction.`,
          );
        }
      }

      if (doomLoopHint) {
        reminders.push(doomLoopHint);
      }

      stepActiveToolsMap.set(stepNumber, activeTools);
      const instructionParts = [baseInstructions];
      if (options.enableScratchpad && hasScratchpadEntries(scratchpad)) {
        const pinnedBlock = renderScratchpadBlock(scratchpad);
        if (pinnedBlock) {
          instructionParts.push(pinnedBlock);
        }
      }
      if (reminders.length > 0) {
        instructionParts.push(`[RUNTIME GUIDANCE]\n${reminders.join('\n')}`);
      }
      const stepInstructions = instructionParts.join('\n\n');
      const messagesChanged =
        compacted.offloadedArtifacts.length > 0 ||
        compacted.messages.length !== messages.length ||
        compacted.messages.some((m, idx) => m !== messages[idx]);

      return {
        activeTools,
        instructions: stepInstructions,
        ...(messagesChanged ? { messages: compacted.messages } : {}),
      };
    },
    stopWhen: [
      stepCountIs(maxExtendedSteps),
      ({ steps }) => steps.length >= effectiveMaxSteps,
      () => doomLoopTriggered || terminalSucceeded,
      () => options.shouldStop?.() === true,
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

      if (stepOutcomes.length > 0) {
        await options.onStepToolCalls?.({
          stepNumber: step.stepNumber,
          calls: stepOutcomes.map(({ toolName, input, output, isError }) => ({ toolName, input, output, isError })),
        });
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

      if (options.progressBudget !== undefined && !doomLoopTriggered && !terminalSucceeded) {
        let stepMadeNovelProgress = false;
        for (const outcome of stepOutcomes) {
          if (outcome.isError || terminalToolsSet.has(outcome.toolName)) {
            continue;
          }
          if (outcome.toolName === UPDATE_SCRATCHPAD_TOOL_NAME) {
            const mutated = usedBuiltInScratchpadTool
              ? outcome.toolCallId !== undefined && scratchpadChangedCallIds.has(outcome.toolCallId)
              : typeof outcome.output === 'object' &&
                  outcome.output !== null &&
                  'changed' in outcome.output
                ? (outcome.output as { changed?: unknown }).changed === true
                : true;
            if (mutated) {
              stepMadeNovelProgress = true;
            }
          } else {
            const callKey = `${outcome.toolName}:${hashToolInput(outcome.input)}`;
            if (!seenNovelCallKeys.has(callKey)) {
              seenNovelCallKeys.add(callKey);
              stepMadeNovelProgress = true;
            }
          }
        }
        if (stepMadeNovelProgress) {
          novelStepsCount += 1;
          effectiveMaxSteps = Math.min(maxExtendedSteps, effectiveMaxSteps + extendPerNovelStep);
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
      : traceSteps.length >= effectiveMaxSteps
        ? 'max_steps'
        : 'completed';

  const lastStep = result.steps[result.steps.length - 1];
  const finishReason = String(lastStep?.finishReason ?? result.finishReason ?? 'stop');

  const finalScratchpad = options.enableScratchpad ? cloneScratchpad(scratchpad) : undefined;

  const output = options.extractOutput
    ? options.extractOutput({
        text: result.text,
        toolResults: allExtractedResults,
        steps: result.steps,
        ...(finalScratchpad ? { scratchpad: cloneScratchpad(finalScratchpad) } : {}),
      })
    : (result.text as OUT);

  return {
    output,
    text: result.text,
    finalPhase: currentPhase,
    ...(finalScratchpad ? { scratchpad: cloneScratchpad(finalScratchpad) } : {}),
    trace: {
      steps: traceSteps,
      phaseTransitions,
      finishReason,
      haltedReason,
      offloadedArtifacts,
      totalInputTokens,
      totalOutputTokens,
      ...(finalScratchpad ? { scratchpad: finalScratchpad } : {}),
      ...(options.progressBudget !== undefined
        ? { effectiveMaxSteps, novelStepsCount }
        : {}),
    },
  };
}
