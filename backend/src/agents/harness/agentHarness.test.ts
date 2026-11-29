import { describe, expect, it } from 'vitest';
import { MockLanguageModelV3 } from 'ai/test';
import type { LanguageModelV3GenerateResult } from '@ai-sdk/provider';
import { tool, type ModelMessage } from 'ai';
import { z } from 'zod';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import {
  AUTHORIZED_SECURITY_FRAMING,
  SilentModelRefusalError,
  compactMessageHistory,
  purifySandboxReport,
  runWorkerLoop,
  type StepUsageEvent,
} from './agentHarness';

function textResult(text: string, outputTokens: number, inputTokens = 100): LanguageModelV3GenerateResult {
  return {
    content: text ? [{ type: 'text', text }] : [],
    finishReason: { unified: 'stop', raw: 'end_turn' },
    usage: {
      inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
    },
    warnings: [],
  };
}

function toolCallsResult(
  calls: Array<{ toolCallId: string; toolName: string; input: unknown }>,
  inputTokens = 120,
  outputTokens = 40,
): LanguageModelV3GenerateResult {
  return {
    content: calls.map((c) => ({
      type: 'tool-call' as const,
      toolCallId: c.toolCallId,
      toolName: c.toolName,
      input: JSON.stringify(c.input),
    })),
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: inputTokens, noCache: inputTokens, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: outputTokens, text: outputTokens, reasoning: 0 },
    },
    warnings: [],
  };
}

function toolNamesSentToModel(model: MockLanguageModelV3, callIndex: number): string[] {
  const call = model.doGenerateCalls[callIndex];
  return (call?.tools ?? []).map((t) => t.name).sort();
}

describe('REQ-001: Hybrid-FSM tool-gating & submit runway', () => {
  it('REQ_001_restricts_active_tools_to_initial_phase_and_transitions_on_matching_success', async () => {
    const tools = {
      inspect: tool({
        description: 'Inspect code state',
        inputSchema: z.object({ ready: z.boolean() }),
        execute: async (input) => ({ ready: input.ready }),
      }),
      read_slice: tool({
        description: 'Read slice',
        inputSchema: z.object({ path: z.string() }),
        execute: async () => ({ content: 'slice' }),
      }),
      finalize: tool({
        description: 'Submit final result',
        inputSchema: z.object({ verdict: z.string() }),
        execute: async (input) => input,
      }),
    };

    const model = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'c1', toolName: 'inspect', input: { ready: false } }]),
        toolCallsResult([{ toolCallId: 'c2', toolName: 'inspect', input: { ready: true } }]),
        toolCallsResult([{ toolCallId: 'c3', toolName: 'finalize', input: { verdict: 'done' } }]),
      ],
    });

    const result = await runWorkerLoop<typeof tools, { verdict: string }>({
      model,
      instructions: 'Follow FSM phases.',
      prompt: 'Analyze target.',
      tools,
      maxSteps: 6,
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: {
            allowedTools: ['inspect', 'read_slice'],
            nextPhaseOnSuccess: {
              inspect: {
                target: 'SUBMIT',
                when: (_input, output) =>
                  typeof output === 'object' &&
                  output !== null &&
                  'ready' in output &&
                  (output as { ready: boolean }).ready === true,
              },
            },
          },
          SUBMIT: {
            allowedTools: ['finalize'],
          },
        },
        terminalTools: ['finalize'],
      },
      extractOutput: ({ toolResults }) => {
        const last = toolResults.find((r) => r.toolName === 'finalize');
        return (last?.output ?? { verdict: '' }) as { verdict: string };
      },
    });

    expect(toolNamesSentToModel(model, 0)).toEqual(['inspect', 'read_slice']);
    expect(toolNamesSentToModel(model, 1)).toEqual(['inspect', 'read_slice']);
    expect(toolNamesSentToModel(model, 2)).toEqual(['finalize']);
    expect(result.finalPhase).toBe('SUBMIT');
    expect(result.output).toEqual({ verdict: 'done' });
    expect(result.trace.phaseTransitions).toEqual([
      { stepNumber: 1, fromPhase: 'EXPLORE', toPhase: 'SUBMIT', triggerTool: 'inspect' },
    ]);
  });

  it('REQ_001_unlock_requires_locks_submit_tool_with_reminder_until_preconditions_pass', async () => {
    const tools = {
      edit_code: tool({
        description: 'Apply edit',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async () => ({ applied: true }),
      }),
      run_verify: tool({
        description: 'Verify fix',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async () => ({ exitCode: 0 }),
      }),
      submit_plan: tool({
        description: 'Submit remediation plan',
        inputSchema: z.object({ summary: z.string() }),
        execute: async (input) => input,
      }),
    };

    const model = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'c1', toolName: 'edit_code', input: { ok: true } }]),
        toolCallsResult([{ toolCallId: 'c2', toolName: 'run_verify', input: { ok: true } }]),
        toolCallsResult([{ toolCallId: 'c3', toolName: 'submit_plan', input: { summary: 'patched' } }]),
      ],
    });

    const result = await runWorkerLoop<typeof tools, { summary: string }>({
      model,
      instructions: 'Fix and verify.',
      prompt: 'Remediate bug.',
      tools,
      maxSteps: 6,
      fsm: {
        initialPhase: 'PATCH',
        phases: {
          PATCH: {
            allowedTools: ['edit_code', 'run_verify', 'submit_plan'],
            unlockRequires: (ctx) =>
              ctx.succeededTools.has('edit_code') && ctx.succeededTools.has('run_verify')
                ? []
                : ['submit_plan'],
          },
        },
        terminalTools: ['submit_plan'],
      },
      extractOutput: ({ toolResults }) => {
        const last = toolResults.find((r) => r.toolName === 'submit_plan');
        return (last?.output ?? { summary: '' }) as { summary: string };
      },
    });

    expect(toolNamesSentToModel(model, 0)).toEqual(['edit_code', 'run_verify']);
    expect(toolNamesSentToModel(model, 1)).toEqual(['edit_code', 'run_verify']);
    expect(JSON.stringify(model.doGenerateCalls[1]?.prompt ?? [])).toMatch(/submit_plan|locked|precondition/i);
    expect(toolNamesSentToModel(model, 2)).toEqual(['edit_code', 'run_verify', 'submit_plan']);
    expect(result.output).toEqual({ summary: 'patched' });
  });

  it('REQ_001_submit_runway_forces_terminal_tools_and_injects_reminder_before_budget_exhaustion', async () => {
    const tools = {
      inspect: tool({
        description: 'Inspect',
        inputSchema: z.object({ i: z.number() }),
        execute: async (input) => ({ seen: input.i }),
      }),
      submit_result: tool({
        description: 'Terminal submit',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    const model = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'c1', toolName: 'inspect', input: { i: 1 } }]),
        toolCallsResult([{ toolCallId: 'c2', toolName: 'inspect', input: { i: 2 } }]),
        toolCallsResult([{ toolCallId: 'c3', toolName: 'inspect', input: { i: 3 } }]),
        toolCallsResult([{ toolCallId: 'c4', toolName: 'submit_result', input: { ok: true } }]),
      ],
    });

    const result = await runWorkerLoop<typeof tools, { ok: boolean }>({
      model,
      instructions: 'Inspect then submit.',
      prompt: 'Run check.',
      tools,
      maxSteps: 5,
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: {
            allowedTools: ['inspect', 'submit_result'],
          },
        },
        terminalTools: ['submit_result'],
        submitRunwaySteps: 2,
      },
      extractOutput: ({ toolResults }) => {
        const last = toolResults.find((r) => r.toolName === 'submit_result');
        return (last?.output ?? { ok: false }) as { ok: boolean };
      },
    });

    expect(toolNamesSentToModel(model, 2)).toEqual(['inspect', 'submit_result']);
    expect(toolNamesSentToModel(model, 3)).toEqual(['submit_result']);
    expect(JSON.stringify(model.doGenerateCalls[3]?.prompt ?? [])).toMatch(/submit_result|final|runway|budget/i);
    expect(result.output).toEqual({ ok: true });
    expect(result.trace.haltedReason).toBe('completed');
  });
});

describe('REQ-002: SWE-agent 5-observation window, OutputOffloader & purifySandboxReport', () => {
  it('REQ_002_purify_sandbox_report_strips_ansi_normalizes_hex_prunes_node_internals_and_caps_4000_chars', () => {
    const internalFrames = Array.from(
      { length: 12 },
      (_, idx) => `    at processTicksAndRejections (node:internal/process/task_queues:${90 + idx}:5)`,
    ).join('\n');
    const noisePadding = 'debug-line '.repeat(500);
    const raw = [
      '\u001b[31mAssertionError: expected status 403 but got 200\u001b[0m',
      'Pointer dump: 0x7fff5fbff8a0 -> 0xdeadbeef0012',
      'HTTP/1.1 500 Internal Server Error',
      '    at transferHandler (src/routes/wallet.ts:42:9)',
      internalFrames,
      noisePadding,
    ].join('\n');

    const purified = purifySandboxReport(raw);

    expect(purified).not.toMatch(/\u001b\[[0-9;]*m/);
    expect(purified).not.toContain('0x7fff5fbff8a0');
    expect(purified).not.toContain('0xdeadbeef0012');
    expect(purified).toContain('0xADDR');
    expect(purified).toContain('src/routes/wallet.ts:42:9');
    expect(purified).toContain('HTTP/1.1 500');
    const internalMatches = purified.match(/node:internal\//g) ?? [];
    expect(internalMatches.length).toBeLessThanOrEqual(2);
    expect(purified.length).toBeLessThanOrEqual(4000);
  });

  it('REQ_002_compact_message_history_keeps_last_5_observations_verbatim_and_offloads_older_oversized_with_redaction', () => {
    const secret = 'sk-ant-api03-verysecretvalue123456';
    const makeToolMessage = (idx: number, payload: string): ModelMessage => ({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: `call_${idx}`,
          toolName: `tool_${idx}`,
          output: { type: 'text', value: payload },
        },
      ],
    });

    const olderOversized1 = `obs1_header ${secret} ` + 'A'.repeat(950);
    const olderOversized2 = `obs2_header ` + 'B'.repeat(950);
    const recentObservations = [3, 4, 5, 6, 7].map((i) => makeToolMessage(i, `recent_${i}_` + 'R'.repeat(900)));

    const inputMessages: ModelMessage[] = [
      { role: 'system', content: 'system instructions' },
      { role: 'user', content: 'user prompt' },
      makeToolMessage(1, olderOversized1),
      makeToolMessage(2, olderOversized2),
      ...recentObservations,
    ];

    const compacted = compactMessageHistory(inputMessages, 5, createSecretRedactor());

    expect(compacted.messages[0]).toEqual(inputMessages[0]);
    expect(compacted.messages[1]).toEqual(inputMessages[1]);
    expect(compacted.messages.slice(-5)).toEqual(recentObservations);

    const compactedOld1 = JSON.stringify(compacted.messages[2]);
    const compactedOld2 = JSON.stringify(compacted.messages[3]);
    expect(compactedOld1).toMatch(/\[Old output omitted \(\d+ chars, tool=tool_1, artifactId=[^\]]+\)\]/);
    expect(compactedOld2).toMatch(/\[Old output omitted \(\d+ chars, tool=tool_2, artifactId=[^\]]+\)\]/);
    expect(compactedOld1).not.toContain(secret);

    expect(compacted.offloadedArtifacts).toHaveLength(2);
    expect(compacted.offloadedArtifacts[0]?.toolName).toBe('tool_1');
    expect(compacted.offloadedArtifacts[0]?.content).not.toContain(secret);
    expect(compacted.offloadedArtifacts[0]?.content).toContain('[REDACTED_API_KEY]');
  });

  it('REQ_002_run_worker_loop_offloads_and_redacts_oversized_tool_outputs_over_6000_chars', async () => {
    const awsKey = 'AKIA1234567890ABCDEF';
    const oversizedPayload = `HEAD_MARKER ${awsKey} ` + 'X'.repeat(6500) + ' TAIL_MARKER';

    const tools = {
      big_read: tool({
        description: 'Reads large output',
        inputSchema: z.object({ id: z.string() }),
        execute: async () => oversizedPayload,
      }),
      done: tool({
        description: 'Submit',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    const model = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'c1', toolName: 'big_read', input: { id: '1' } }]),
        toolCallsResult([{ toolCallId: 'c2', toolName: 'done', input: { ok: true } }]),
      ],
    });

    const result = await runWorkerLoop<typeof tools, { ok: boolean }>({
      model,
      instructions: 'Inspect carefully.',
      prompt: 'Start.',
      tools,
      maxSteps: 4,
      redactor: createSecretRedactor(),
      fsm: {
        initialPhase: 'READ',
        phases: { READ: { allowedTools: ['big_read', 'done'] } },
        terminalTools: ['done'],
      },
    });

    const secondCallPrompt = JSON.stringify(model.doGenerateCalls[1]?.prompt ?? []);
    expect(secondCallPrompt).toContain('HEAD_MARKER');
    expect(secondCallPrompt).toContain('TAIL_MARKER');
    expect(secondCallPrompt).not.toContain(awsKey);
    expect(secondCallPrompt).not.toContain('X'.repeat(4000));
    expect(secondCallPrompt).toMatch(/artifactId/i);

    expect(result.trace.offloadedArtifacts.length).toBeGreaterThanOrEqual(1);
    const artifact = result.trace.offloadedArtifacts[0]!;
    expect(artifact.content).not.toContain(awsKey);
    expect(artifact.content).toContain('[REDACTED_AWS_KEY]');
  });
});

describe('REQ-003: DoomLoopDetector, SilentModelRefusalError, Security Framing & Trace', () => {
  it('REQ_003_exports_authorized_security_framing_and_attaches_when_enabled', async () => {
    expect(AUTHORIZED_SECURITY_FRAMING.length).toBeGreaterThan(20);
    expect(AUTHORIZED_SECURITY_FRAMING).toMatch(/authorized|sandbox/i);

    const tools = {
      done: tool({
        description: 'Submit',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };
    const model = new MockLanguageModelV3({
      doGenerate: [toolCallsResult([{ toolCallId: 'c1', toolName: 'done', input: { ok: true } }])],
    });

    await runWorkerLoop({
      model,
      instructions: 'Base instructions.',
      prompt: 'Check.',
      tools,
      maxSteps: 2,
      includeAuthorizedSecurityFraming: true,
      fsm: {
        initialPhase: 'ONLY',
        phases: { ONLY: { allowedTools: ['done'] } },
        terminalTools: ['done'],
      },
    });

    const firstPrompt = JSON.stringify(model.doGenerateCalls[0]?.prompt ?? []);
    expect(firstPrompt).toContain(AUTHORIZED_SECURITY_FRAMING);
  });

  it('REQ_003_doom_loop_injects_remediation_hint_after_2_identical_failures_and_halts_at_3', async () => {
    const tools = {
      failing_probe: tool({
        description: 'Failing probe',
        inputSchema: z.object({ path: z.string() }),
        execute: async (): Promise<{ ok: boolean }> => {
          throw new Error('ENOENT: missing file');
        },
      }),
      done: tool({
        description: 'Submit',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    const repeatedCalls = Array.from({ length: 8 }, (_, idx) =>
      toolCallsResult([{ toolCallId: `c${idx}`, toolName: 'failing_probe', input: { path: '/nope' } }]),
    );
    const model = new MockLanguageModelV3({ doGenerate: repeatedCalls });

    const result = await runWorkerLoop({
      model,
      instructions: 'Probe target.',
      prompt: 'Go.',
      tools,
      maxSteps: 8,
      fsm: {
        initialPhase: 'PROBE',
        phases: { PROBE: { allowedTools: ['failing_probe', 'done'] } },
        terminalTools: ['done'],
      },
    });

    expect(model.doGenerateCalls.length).toBeLessThanOrEqual(4);
    expect(JSON.stringify(model.doGenerateCalls[2]?.prompt ?? [])).toMatch(
      /failing_probe|repeat|different|remediat/i,
    );
    expect(result.trace.haltedReason).toBe('doom_loop');
  });

  it('REQ_003_doom_loop_halts_on_3_consecutive_identical_non_terminal_repeating_calls', async () => {
    const tools = {
      read_same: tool({
        description: 'Reads same thing',
        inputSchema: z.object({ line: z.number() }),
        execute: async () => ({ content: 'unchanged' }),
      }),
      done: tool({
        description: 'Submit',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    const repeatedCalls = Array.from({ length: 8 }, (_, idx) =>
      toolCallsResult([{ toolCallId: `c${idx}`, toolName: 'read_same', input: { line: 10 } }]),
    );
    const model = new MockLanguageModelV3({ doGenerate: repeatedCalls });

    const result = await runWorkerLoop({
      model,
      instructions: 'Read then submit.',
      prompt: 'Go.',
      tools,
      maxSteps: 8,
      fsm: {
        initialPhase: 'READ',
        phases: { READ: { allowedTools: ['read_same', 'done'] } },
        terminalTools: ['done'],
      },
    });

    expect(model.doGenerateCalls.length).toBeLessThanOrEqual(4);
    expect(result.trace.haltedReason).toBe('doom_loop');
  });

  it('REQ_003_throws_silent_model_refusal_error_on_zero_tokens_and_empty_steps', async () => {
    const tools = {
      done: tool({
        description: 'Submit',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    const model = new MockLanguageModelV3({
      doGenerate: [textResult('', 0)],
    });

    await expect(
      runWorkerLoop({
        model,
        instructions: 'Analyze.',
        prompt: 'Go.',
        tools,
        maxSteps: 3,
        fsm: {
          initialPhase: 'ONLY',
          phases: { ONLY: { allowedTools: ['done'] } },
          terminalTools: ['done'],
        },
      }),
    ).rejects.toThrow(SilentModelRefusalError);
  });

  it('REQ_003_invokes_on_step_usage_per_step_and_returns_structured_trace', async () => {
    const usageEvents: StepUsageEvent[] = [];
    const tools = {
      inspect: tool({
        description: 'Inspect',
        inputSchema: z.object({ q: z.string() }),
        execute: async () => ({ ok: true }),
      }),
      done: tool({
        description: 'Done',
        inputSchema: z.object({ answer: z.string() }),
        execute: async (input) => input,
      }),
    };

    const model = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'c1', toolName: 'inspect', input: { q: 'routes' } }], 210, 35),
        toolCallsResult([{ toolCallId: 'c2', toolName: 'done', input: { answer: 'ok' } }], 150, 25),
      ],
    });

    const result = await runWorkerLoop<typeof tools, { answer: string }>({
      model,
      instructions: 'Inspect and finish.',
      prompt: 'Run.',
      tools,
      maxSteps: 4,
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: {
            allowedTools: ['inspect'],
            nextPhaseOnSuccess: { inspect: 'FINALIZE' },
          },
          FINALIZE: {
            allowedTools: ['done'],
          },
        },
        terminalTools: ['done'],
      },
      onStepUsage: (usage) => {
        usageEvents.push(usage);
      },
      extractOutput: ({ toolResults }) => {
        const last = toolResults.find((r) => r.toolName === 'done');
        return (last?.output ?? { answer: '' }) as { answer: string };
      },
    });

    expect(usageEvents).toEqual([
      { stepNumber: 0, phase: 'EXPLORE', inputTokens: 210, outputTokens: 35 },
      { stepNumber: 1, phase: 'FINALIZE', inputTokens: 150, outputTokens: 25 },
    ]);
    expect(result.trace.steps).toHaveLength(2);
    expect(result.trace.totalInputTokens).toBe(360);
    expect(result.trace.totalOutputTokens).toBe(60);
    expect(result.trace.haltedReason).toBe('completed');
    expect(result.trace.offloadedArtifacts).toEqual([]);
  });

  it('REQ_002_preserves_oversized_terminal_tool_output_above_6000_chars_and_keeps_full_lastToolResults', async () => {
    const hugeSummary = 'PLAN_DETAIL_' + 'Z'.repeat(6500) + '_END';
    let seenMoreThan20ResultsInSnapshot = false;

    const tools = {
      step_read: tool({
        description: 'Reads slice',
        inputSchema: z.object({ n: z.number() }),
        execute: async ({ n }) => ({ slice: n }),
      }),
      submit_plan: tool({
        description: 'Submit final structured plan',
        inputSchema: z.object({ summary: z.string(), files: z.array(z.string()) }),
        execute: async (input) => input,
      }),
    };

    const doGenerate: Array<ReturnType<typeof toolCallsResult>> = [];
    for (let i = 1; i <= 22; i += 1) {
      doGenerate.push(toolCallsResult([{ toolCallId: `r_${i}`, toolName: 'step_read', input: { n: i } }]));
    }
    doGenerate.push(
      toolCallsResult([
        { toolCallId: 'sub_1', toolName: 'submit_plan', input: { summary: hugeSummary, files: ['src/app.ts'] } },
      ]),
    );

    const model = new MockLanguageModelV3({ doGenerate });
    const result = await runWorkerLoop<typeof tools, { summary: string; files: string[] }>({
      model,
      instructions: 'Inspect and submit.',
      prompt: 'Go.',
      tools,
      maxSteps: 25,
      fsm: {
        initialPhase: 'WORK',
        phases: {
          WORK: {
            allowedTools: ['step_read', 'submit_plan'],
            unlockRequires: (snap) => {
              if (snap.lastToolResults.length > 20) seenMoreThan20ResultsInSnapshot = true;
              return snap.lastToolResults.some((r) => r.toolName === 'step_read') ? [] : ['submit_plan'];
            },
          },
        },
        terminalTools: ['submit_plan'],
        submitRunwaySteps: 1,
      },
      extractOutput: ({ toolResults }) => {
        const sub = toolResults.find((r) => r.toolName === 'submit_plan');
        return sub?.output as { summary: string; files: string[] };
      },
    });

    expect(seenMoreThan20ResultsInSnapshot).toBe(true);
    expect(result.output).toEqual({ summary: hugeSummary, files: ['src/app.ts'] });
  });
});

import {
  UPDATE_SCRATCHPAD_TOOL_NAME,
  applyScratchpadPatch,
  createEmptyScratchpad,
  type InvestigationScratchpad,
} from './agentHarness';

describe('REQ-V70-2A: Pinned InvestigationScratchpad, Compaction Survival & Progress-Aware Step Budget', () => {
  it('REQ_V70_2A_pinned_scratchpad_survives_18_step_compaction_and_redacts_all_secrets', async () => {
    const anthropicSecret = 'sk-ant-api03-supersecretkey123456';
    const awsSecret = 'AKIAIOSFODNN7EXAMPLE';
    const orgCustomSecret = 'ORG_CUSTOM_TOKEN_XYZ987';
    const redactor = createSecretRedactor([orgCustomSecret]);

    const tools = {
      read_slice: tool({
        description: 'Read a file slice',
        inputSchema: z.object({ path: z.string() }),
        execute: async ({ path: targetPath }) => {
          if (targetPath === 'src/secrets-config.ts') {
            return (
              `STEP0_SECRETS_OBSERVATION ${anthropicSecret} ${awsSecret} ${orgCustomSecret} ` +
              'S'.repeat(950)
            );
          }
          return `OBS_MARKER_${targetPath}_` + 'M'.repeat(950);
        },
      }),
      done: tool({
        description: 'Submit final verdict',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    const doGenerate: LanguageModelV3GenerateResult[] = [
      // Step 0: observation containing raw secrets
      toolCallsResult([
        { toolCallId: 's0', toolName: 'read_slice', input: { path: 'src/secrets-config.ts' } },
      ]),
      // Step 1: update_scratchpad pinning verified guards, ruled-out paths, hypotheses, and secret-bearing notes
      toolCallsResult([
        {
          toolCallId: 's1',
          toolName: UPDATE_SCRATCHPAD_TOOL_NAME,
          input: {
            verifiedGuards: ['POST /orders guarded by requireSession (src/auth.ts:18)'],
            ruledOutPaths: ['GET /health static response'],
            activeHypotheses: ['Race on POST /redeem without TX_SCOPE'],
            probeObservations: [`Observed header ${anthropicSecret} and ${orgCustomSecret}`],
            notes: [`AWS key ${awsSecret} seen`],
          },
        },
      ]),
    ];

    // Steps 2..16: 15 distinct read_slice calls (> 900 chars each)
    for (let stepIdx = 2; stepIdx <= 16; stepIdx += 1) {
      doGenerate.push(
        toolCallsResult([
          {
            toolCallId: `s${stepIdx}`,
            toolName: 'read_slice',
            input: { path: `src/module_${stepIdx}.ts` },
          },
        ]),
      );
    }

    // Step 17: terminal tool done
    doGenerate.push(
      toolCallsResult([{ toolCallId: 's17', toolName: 'done', input: { ok: true } }]),
    );

    const model = new MockLanguageModelV3({ doGenerate });

    const result = await runWorkerLoop<typeof tools, { ok: boolean }>({
      model,
      instructions: 'Audit service carefully and pin deductions.',
      prompt: 'Begin 18-step investigation.',
      tools,
      maxSteps: 20,
      enableScratchpad: true,
      keepLastObservations: 5,
      redactor,
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: {
            allowedTools: ['read_slice', 'done'],
          },
        },
        terminalTools: ['done'],
      },
      extractOutput: ({ toolResults }) => {
        const last = toolResults.find((r) => r.toolName === 'done');
        return (last?.output ?? { ok: false }) as { ok: boolean };
      },
    });

    expect(result.trace.steps).toHaveLength(18);
    expect(result.trace.haltedReason).toBe('completed');
    expect(result.output).toEqual({ ok: true });

    const prompt16 = JSON.stringify(model.doGenerateCalls[16]?.prompt ?? []);
    const prompt17 = JSON.stringify(model.doGenerateCalls[17]?.prompt ?? []);

    // Older observations (steps 0..11) compacted while recent 5 remain
    expect(prompt16).toContain('[Old output omitted (');
    expect(prompt17).toContain('[Old output omitted (');
    expect(prompt17).not.toContain('STEP0_SECRETS_OBSERVATION');
    for (let oldStep = 2; oldStep <= 11; oldStep += 1) {
      expect(prompt17).not.toContain(`OBS_MARKER_src/module_${oldStep}.ts_`);
    }
    expect(prompt17).toContain('OBS_MARKER_src/module_16.ts_');

    // Pinned scratchpad survives verbatim in prompts at steps 16 & 17
    for (const targetPrompt of [prompt16, prompt17]) {
      expect(targetPrompt).toContain('[PINNED INVESTIGATION SCRATCHPAD');
      expect(targetPrompt).toContain('POST /orders guarded by requireSession (src/auth.ts:18)');
      expect(targetPrompt).toContain('GET /health static response');
      expect(targetPrompt).toContain('Race on POST /redeem without TX_SCOPE');
    }

    // Zero raw secrets anywhere in ANY doGenerateCalls, scratchpad, trace.scratchpad, or offloadedArtifacts
    const serializedPayloads = [
      ...model.doGenerateCalls.map((call) => JSON.stringify(call.prompt)),
      JSON.stringify(result.scratchpad),
      JSON.stringify(result.trace.scratchpad),
      JSON.stringify(result.trace.offloadedArtifacts),
    ];

    for (const serialized of serializedPayloads) {
      expect(serialized).not.toContain(anthropicSecret);
      expect(serialized).not.toContain(awsSecret);
      expect(serialized).not.toContain(orgCustomSecret);
    }
  });

  it('REQ_V70_2A_scratchpad_enforces_bounds_clipping_replace_mode_and_excludes_tool_in_runway_and_finalize', async () => {
    const redactor = createSecretRedactor();
    let pad: InvestigationScratchpad = createEmptyScratchpad();

    // Merge 15 items + 1 duplicate + 1 >280-char item -> retains newest 12 unique items, clipped <= 280 chars
    const initialTen = Array.from({ length: 10 }, (_, idx) => `guard_${idx + 1}`);
    pad = applyScratchpadPatch(
      pad,
      {
        verifiedGuards: initialTen,
        notes: ['persist_across_partial_replace'],
      },
      1,
      redactor,
    ).next;

    const longHypothesis = 'H_LONG_' + 'X'.repeat(340);
    const overflowFive = ['guard_10', 'guard_11', 'guard_12', 'guard_13', 'guard_14', 'guard_15'];
    const merged = applyScratchpadPatch(
      pad,
      {
        mode: 'merge',
        verifiedGuards: overflowFive,
        activeHypotheses: [longHypothesis],
      },
      2,
      redactor,
    );

    expect(merged.changed).toBe(true);
    expect(merged.next.verifiedGuards).toHaveLength(12);
    expect(merged.next.verifiedGuards).toEqual([
      'guard_4',
      'guard_5',
      'guard_6',
      'guard_7',
      'guard_8',
      'guard_9',
      'guard_10',
      'guard_11',
      'guard_12',
      'guard_13',
      'guard_14',
      'guard_15',
    ]);
    expect(merged.next.activeHypotheses[0]?.length).toBeLessThanOrEqual(280);

    // mode: 'replace' overwrites provided section while leaving omitted sections intact
    const replaced = applyScratchpadPatch(
      merged.next,
      {
        mode: 'replace',
        verifiedGuards: ['replaced_guard_only'],
      },
      3,
      redactor,
    );
    expect(replaced.next.verifiedGuards).toEqual(['replaced_guard_only']);
    expect(replaced.next.notes).toEqual(['persist_across_partial_replace']);

    // Verify update_scratchpad is excluded during terminal-only FINALIZE phase
    const tools = {
      inspect: tool({
        description: 'Inspect',
        inputSchema: z.object({ step: z.number() }),
        execute: async ({ step }) => ({ step }),
      }),
      done: tool({
        description: 'Finalize',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    const finalizeModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'f1', toolName: 'inspect', input: { step: 1 } }]),
        toolCallsResult([{ toolCallId: 'f2', toolName: 'done', input: { ok: true } }]),
      ],
    });

    await runWorkerLoop({
      model: finalizeModel,
      instructions: 'Inspect then finalize.',
      prompt: 'Start.',
      tools,
      maxSteps: 6,
      enableScratchpad: true,
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: {
            allowedTools: ['inspect'],
            nextPhaseOnSuccess: { inspect: 'FINALIZE' },
          },
          FINALIZE: {
            allowedTools: ['done'],
          },
        },
        terminalTools: ['done'],
      },
    });

    expect(toolNamesSentToModel(finalizeModel, 0)).toEqual(['inspect', UPDATE_SCRATCHPAD_TOOL_NAME]);
    expect(toolNamesSentToModel(finalizeModel, 1)).toEqual(['done']);

    // Verify update_scratchpad is also excluded during SUBMIT RUNWAY
    const runwayModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([{ toolCallId: 'r1', toolName: 'inspect', input: { step: 1 } }]),
        toolCallsResult([{ toolCallId: 'r2', toolName: 'inspect', input: { step: 2 } }]),
        toolCallsResult([{ toolCallId: 'r3', toolName: 'done', input: { ok: true } }]),
      ],
    });

    await runWorkerLoop({
      model: runwayModel,
      instructions: 'Inspect then submit on runway.',
      prompt: 'Start.',
      tools,
      maxSteps: 4,
      enableScratchpad: true,
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: {
            allowedTools: ['inspect', 'done'],
          },
        },
        terminalTools: ['done'],
        submitRunwaySteps: 2,
      },
    });

    expect(toolNamesSentToModel(runwayModel, 0)).toEqual([
      'done',
      'inspect',
      UPDATE_SCRATCHPAD_TOOL_NAME,
    ]);
    expect(toolNamesSentToModel(runwayModel, 2)).toEqual(['done']);
  });

  it('REQ_V70_2A_standalone_compact_message_history_pins_scratchpad_immutably_and_replaces_prior_pinned_block', () => {
    const redactor = createSecretRedactor(['CUSTOM_PIN_SECRET_1122']);
    const makeToolObs = (idx: number): ModelMessage => ({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: `obs_${idx}`,
          toolName: 'read_slice',
          output: { type: 'text', value: `OBS_${idx}_` + 'P'.repeat(900) },
        },
      ],
    });

    const inputMessages: ModelMessage[] = [
      { role: 'system', content: 'Base system prompt.' },
      { role: 'user', content: 'Audit target.' },
      ...Array.from({ length: 7 }, (_, idx) => makeToolObs(idx + 1)),
    ];
    const snapshotBefore = JSON.stringify(inputMessages);

    const scratchpadRev1 = applyScratchpadPatch(
      createEmptyScratchpad(),
      {
        verifiedGuards: ['Guard rev 1'],
        notes: ['Token CUSTOM_PIN_SECRET_1122 scrubbed'],
      },
      2,
      redactor,
    ).next;

    const pass1 = compactMessageHistory(inputMessages, 5, redactor, scratchpadRev1);

    // Input messages remain 100% unmutated
    expect(JSON.stringify(inputMessages)).toBe(snapshotBefore);

    const sysPass1 =
      pass1.messages[0]?.role === 'system' && typeof pass1.messages[0].content === 'string'
        ? pass1.messages[0].content
        : '';
    expect(sysPass1).toContain('[PINNED INVESTIGATION SCRATCHPAD (rev 1, step 2)]');
    expect(sysPass1).toContain('Guard rev 1');
    expect(sysPass1).not.toContain('CUSTOM_PIN_SECRET_1122');

    // Repeated compaction pass with updated scratchpad replaces prior block instead of duplicating
    const scratchpadRev2 = applyScratchpadPatch(
      scratchpadRev1,
      {
        activeHypotheses: ['Hypothesis rev 2'],
      },
      6,
      redactor,
    ).next;

    const secondPassInput: ModelMessage[] = [...pass1.messages, makeToolObs(8)];
    const pass2 = compactMessageHistory(secondPassInput, 5, redactor, scratchpadRev2);
    const sysPass2 =
      pass2.messages[0]?.role === 'system' && typeof pass2.messages[0].content === 'string'
        ? pass2.messages[0].content
        : '';

    const headerMatches = sysPass2.match(/\[PINNED INVESTIGATION SCRATCHPAD\b/g) ?? [];
    expect(headerMatches).toHaveLength(1);
    expect(sysPass2).toContain('[PINNED INVESTIGATION SCRATCHPAD (rev 2, step 6)]');
    expect(sysPass2).not.toContain('(rev 1, step 2)');
    expect(sysPass2).toContain('Guard rev 1');
    expect(sysPass2).toContain('Hypothesis rev 2');
  });

  it('REQ_V70_2A_progress_budget_extends_to_30_steps_ignores_duplicates_and_noops_and_enforces_hard_cap', async () => {
    const tools = {
      inspect: tool({
        description: 'Inspect module',
        inputSchema: z.object({ idx: z.number() }),
        execute: async ({ idx }) => ({ inspected: idx }),
      }),
      submit_result: tool({
        description: 'Submit final result',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    // Sub-case 1: 26 novel calls (1 scratchpad mutation + 25 unique inspect calls) + terminal submit at step 26 = 27 steps
    const novelRunCalls: LanguageModelV3GenerateResult[] = [
      toolCallsResult([
        {
          toolCallId: 'n_0',
          toolName: UPDATE_SCRATCHPAD_TOOL_NAME,
          input: { notes: ['Initial novel deduction'] },
        },
      ]),
    ];
    for (let i = 1; i <= 25; i += 1) {
      novelRunCalls.push(
        toolCallsResult([{ toolCallId: `n_${i}`, toolName: 'inspect', input: { idx: i } }]),
      );
    }
    novelRunCalls.push(
      toolCallsResult([{ toolCallId: 'n_26', toolName: 'submit_result', input: { ok: true } }]),
    );

    const novelModel = new MockLanguageModelV3({ doGenerate: novelRunCalls });
    const novelResult = await runWorkerLoop<typeof tools, { ok: boolean }>({
      model: novelModel,
      instructions: 'Explore thoroughly.',
      prompt: 'Run deep audit.',
      tools,
      maxSteps: 10,
      progressBudget: { baseSteps: 10, maxExtendedSteps: 30, extendPerNovelStep: 2 },
      enableScratchpad: true,
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: { allowedTools: ['inspect', 'submit_result'] },
        },
        terminalTools: ['submit_result'],
      },
      extractOutput: ({ toolResults }) => {
        const last = toolResults.find((r) => r.toolName === 'submit_result');
        return (last?.output ?? { ok: false }) as { ok: boolean };
      },
    });

    expect(novelResult.trace.steps).toHaveLength(27);
    expect(novelResult.trace.effectiveMaxSteps).toBe(30);
    expect(novelResult.trace.novelStepsCount).toBe(26);
    expect(novelResult.trace.haltedReason).toBe('completed');
    expect(novelResult.output).toEqual({ ok: true });

    // Sub-case 2: duplicate (toolName, input) and no-op update_scratchpad do NOT extend budget
    const dupModel = new MockLanguageModelV3({
      doGenerate: [
        toolCallsResult([
          {
            toolCallId: 'd_0',
            toolName: UPDATE_SCRATCHPAD_TOOL_NAME,
            input: { verifiedGuards: ['requireSession'] },
          },
        ]),
        toolCallsResult([{ toolCallId: 'd_1', toolName: 'inspect', input: { idx: 1 } }]),
        // No-op scratchpad merge (identical item already present)
        toolCallsResult([
          {
            toolCallId: 'd_2',
            toolName: UPDATE_SCRATCHPAD_TOOL_NAME,
            input: { verifiedGuards: ['requireSession'] },
          },
        ]),
        // Duplicate (toolName, input) seen at step 1
        toolCallsResult([{ toolCallId: 'd_3', toolName: 'inspect', input: { idx: 1 } }]),
        toolCallsResult([{ toolCallId: 'd_4', toolName: 'submit_result', input: { ok: true } }]),
      ],
    });

    const dupResult = await runWorkerLoop({
      model: dupModel,
      instructions: 'Check duplicates.',
      prompt: 'Go.',
      tools,
      maxSteps: 8,
      progressBudget: { baseSteps: 8, maxExtendedSteps: 30, extendPerNovelStep: 2 },
      enableScratchpad: true,
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: { allowedTools: ['inspect', 'submit_result'] },
        },
        terminalTools: ['submit_result'],
      },
    });

    expect(dupResult.trace.novelStepsCount).toBe(2);
    expect(dupResult.trace.effectiveMaxSteps).toBe(12);
    expect(dupResult.trace.haltedReason).toBe('completed');

    // Sub-case 3: hard cap at maxExtendedSteps yields haltedReason === 'max_steps' when terminal tool is never called
    const capCalls = Array.from({ length: 16 }, (_, idx) =>
      toolCallsResult([{ toolCallId: `cap_${idx}`, toolName: 'inspect', input: { idx } }]),
    );
    const capModel = new MockLanguageModelV3({ doGenerate: capCalls });
    const capResult = await runWorkerLoop({
      model: capModel,
      instructions: 'Never call terminal tool.',
      prompt: 'Explore forever.',
      tools,
      maxSteps: 6,
      progressBudget: { baseSteps: 6, maxExtendedSteps: 12, extendPerNovelStep: 2 },
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: { allowedTools: ['inspect', 'submit_result'] },
        },
        terminalTools: ['submit_result'],
        submitRunwaySteps: 0,
      },
    });

    expect(capResult.trace.steps).toHaveLength(12);
    expect(capResult.trace.effectiveMaxSteps).toBe(12);
    expect(capResult.trace.haltedReason).toBe('max_steps');
  });

  it('REQ_V70_2A_doom_loop_halts_immediately_after_3_identical_calls_despite_remaining_extended_budget', async () => {
    const tools = {
      inspect: tool({
        description: 'Inspect module',
        inputSchema: z.object({ idx: z.number() }),
        execute: async ({ idx }) => ({ inspected: idx }),
      }),
      submit_result: tool({
        description: 'Submit final result',
        inputSchema: z.object({ ok: z.boolean() }),
        execute: async (input) => input,
      }),
    };

    const model = new MockLanguageModelV3({
      doGenerate: [
        // 2 novel calls -> effectiveMaxSteps extends from 10 to 14
        toolCallsResult([{ toolCallId: 'dl_0', toolName: 'inspect', input: { idx: 1 } }]),
        toolCallsResult([{ toolCallId: 'dl_1', toolName: 'inspect', input: { idx: 2 } }]),
        // 3 consecutive identical non-terminal calls (repeating idx: 1)
        toolCallsResult([{ toolCallId: 'dl_2', toolName: 'inspect', input: { idx: 1 } }]),
        toolCallsResult([{ toolCallId: 'dl_3', toolName: 'inspect', input: { idx: 1 } }]),
        toolCallsResult([{ toolCallId: 'dl_4', toolName: 'inspect', input: { idx: 1 } }]),
        // Extra calls that must never execute
        toolCallsResult([{ toolCallId: 'dl_5', toolName: 'inspect', input: { idx: 3 } }]),
        toolCallsResult([{ toolCallId: 'dl_6', toolName: 'submit_result', input: { ok: true } }]),
      ],
    });

    const result = await runWorkerLoop({
      model,
      instructions: 'Inspect and avoid loops.',
      prompt: 'Start.',
      tools,
      maxSteps: 10,
      progressBudget: { baseSteps: 10, maxExtendedSteps: 30, extendPerNovelStep: 2 },
      fsm: {
        initialPhase: 'EXPLORE',
        phases: {
          EXPLORE: { allowedTools: ['inspect', 'submit_result'] },
        },
        terminalTools: ['submit_result'],
      },
    });

    expect(result.trace.effectiveMaxSteps).toBe(14);
    expect(result.trace.novelStepsCount).toBe(2);
    expect(JSON.stringify(model.doGenerateCalls[4]?.prompt ?? [])).toMatch(
      /Remediation hint.*inspect/i,
    );
    expect(result.trace.haltedReason).toBe('doom_loop');
    expect(result.trace.steps.length).toBeLessThanOrEqual(6);
    expect(result.trace.steps).toHaveLength(5);
  });
});
