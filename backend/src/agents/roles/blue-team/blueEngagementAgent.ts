import { tool } from 'ai';
import { z } from 'zod';
import { changeClassSchema, remediationPlanSchema } from '../../../engine/contracts/incident';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import { runWorkerLoop, type FsmRuntimeSnapshot } from '../../harness/agentHarness';
import { buildContextPack } from '../../harness/contextPack';
import {
  buildEngagementAgentTools,
  isBudgetError,
  resolveEngagementWorkerPrompt,
  successfulCalls,
  type EngagementAgentDeps,
  type EngagementAgentRuntime,
  type StepLike,
} from '../../harness/engagementRuntime';
import { DAG_LIMITS } from '../../harness/limits';
import type { BlueAgent } from '../arbiter/engagementLoop';

const MAX_STEPS = DAG_LIMITS.MAX_TOOL_STEPS_PER_AGENT_NODE;
const LOCAL_VERIFY_DEADLOCK_CAP = 2;

export const BLUE_READ_TOOLS = [
  'get_context_pack',
  'query_code_graph',
  'list_repo_tree',
  'search_code',
  'read_file_slice',
  'load_skill',
] as const;

export const BLUE_PATCH_AND_VERIFY_TOOLS = [
  ...BLUE_READ_TOOLS,
  'edit_file_block',
  'write_new_file',
  'apply_worktree_patch',
  'run_in_sandbox',
  'sandbox_http_probe',
  'report_unpatchable',
  'submit_remediation_plan',
] as const;

const blueSubmissionSchema = z.object({
  strategy: remediationPlanSchema.shape.strategy,
  targetVersion: z.string().trim().min(1).max(100).optional(),
  filesToChange: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
  risks: z.array(z.string().trim().min(1).max(500)).max(20),
  /** Self-declared; recorded only. The ChangeClassifier decides deterministically. */
  changeKind: changeClassSchema,
});
const unpatchableSchema = z.object({ reason: z.string().trim().min(1).max(1000) });
const applyPatchInputSchema = z.object({ findingId: z.string(), unifiedDiff: z.string() });
const editFileBlockInputSchema = z.object({ findingId: z.string(), relativePath: z.string() });
const writeNewFileInputSchema = z.object({ findingId: z.string(), relativePath: z.string() });

function isEditBlockApplied(_input: unknown, output: unknown): boolean {
  return typeof output === 'object' && output !== null && (output as { applied?: unknown }).applied === true;
}

function isNewFileCreated(_input: unknown, output: unknown): boolean {
  return typeof output === 'object' && output !== null && (output as { created?: unknown }).created === true;
}

function isSandboxPassed(output: unknown): boolean {
  if (typeof output !== 'object' || output === null) return false;
  const r = output as { exitCode?: unknown; timedOut?: unknown };
  return r.exitCode === 0 && r.timedOut !== true;
}

function isHttpProbeOk(output: unknown): boolean {
  if (typeof output !== 'object' || output === null) return false;
  return (output as { ok?: unknown }).ok === true;
}

function isEditToolOutcome(r: { toolName: string; input: unknown; output: unknown; isError: boolean }): boolean {
  if (r.isError) return false;
  return (
    r.toolName === 'apply_worktree_patch' ||
    (r.toolName === 'edit_file_block' && isEditBlockApplied(r.input, r.output)) ||
    (r.toolName === 'write_new_file' && isNewFileCreated(r.input, r.output))
  );
}

export function blueUnlockRequires(snapshot: FsmRuntimeSnapshot): string[] {
  let lastEditIdx = -1;
  for (let i = snapshot.lastToolResults.length - 1; i >= 0; i -= 1) {
    if (isEditToolOutcome(snapshot.lastToolResults[i]!)) {
      lastEditIdx = i;
      break;
    }
  }
  if (lastEditIdx === -1) return ['submit_remediation_plan'];

  const postEditResults = snapshot.lastToolResults.slice(lastEditIdx + 1);
  const verifyPassed = postEditResults.some(
    (r) =>
      !r.isError &&
      ((r.toolName === 'run_in_sandbox' && isSandboxPassed(r.output)) ||
        (r.toolName === 'sandbox_http_probe' && isHttpProbeOk(r.output))),
  );
  const verifyAttempts = postEditResults.filter(
    (r) => r.toolName === 'run_in_sandbox' || r.toolName === 'sandbox_http_probe',
  ).length;

  if (verifyPassed || verifyAttempts >= LOCAL_VERIFY_DEADLOCK_CAP) {
    return [];
  }
  return ['submit_remediation_plan'];
}

export function createBlueEngagementAgent(
  deps: EngagementAgentDeps,
  runtime: EngagementAgentRuntime,
  accountableHumanId: string,
): BlueAgent {
  return {
    async patch({ findingKey, round, context, timeoutMs }) {
      const { worker, resolved, systemPrompt } = await resolveEngagementWorkerPrompt(
        deps,
        runtime,
        'patch-engineer',
        accountableHumanId,
      );
      const blueContextPack = buildContextPack({
        role: 'blue',
        subject: runtime.subject,
        graph: runtime.codeGraph,
        rounds: runtime.getRounds(),
        blueContext: context,
      });
      const tools = {
        ...(await buildEngagementAgentTools(deps, runtime, worker.id, 'patch-engineer', blueContextPack)),
        submit_remediation_plan: tool({
          description:
            'After editing the code and running local verification, submit your RemediationPlan and your own changeKind guess (stateless/stateful). Call exactly once.',
          inputSchema: blueSubmissionSchema,
          execute: async (input) => input,
        }),
        report_unpatchable: tool({
          description: 'Call instead if the finding cannot be fixed safely without human design input.',
          inputSchema: unpatchableSchema,
          execute: async (input) => input,
        }),
      };
      const prompt = [
        UNTRUSTED_DATA_INSTRUCTION,
        `Engagement round ${round} for finding "${findingKey}". The request sequences below still exploit the app ` +
          'according to the frozen impact check. Fix the root cause so that none of them (nor variants of them) works; ' +
          'do not just blocklist these literal payloads.' +
          (context.trustGateFeedback
            ? context.trustGateFeedbackFor === 'dependency_upgrade'
              ? ' The harness first tried a deterministic dependency upgrade; it was REJECTED by independent ' +
                'verification gates (see trustGateFeedback) and has been reverted. You have not submitted a candidate ' +
                'yet: write your own fix, keep the app healthy and the diff in scope.'
              : ' Your previous candidate held against Red but was REJECTED by independent verification gates ' +
                '(see trustGateFeedback); fix the root cause more generally, keep the app healthy and the diff in scope.'
            : ''),
        encodeUntrustedData('blue_context', context),
        `Use get_context_pack, read_file_slice, or search_code to inspect context and code, then edit with edit_file_block / write_new_file / apply_worktree_patch ` +
          `for findingId "${findingKey}" (at most ${context.constraints.maxFilesChanged} files and ${context.constraints.maxLinesChanged} changed lines; never edit an existing test). ` +
          'Next verify locally using sandbox_http_probe or run_in_sandbox, and finally call submit_remediation_plan once. If you cannot patch safely, call report_unpatchable.',
      ].join('\n\n');

      let steps: readonly StepLike[];
      let inputTokens = 0;
      let outputTokens = 0;
      await runtime.costRecorder?.emitThinking(runtime.ctx, {
        incidentId: runtime.incidentId,
        phase: 'started',
        role: 'patch-engineer',
        workerId: worker.id,
        modelId: resolved.modelId,
        round,
        findingId: runtime.findingId,
        findingKey,
      });
      try {
        const loopResult = await runWorkerLoop({
          model: resolved.model,
          callSettings: resolved.callSettings,
          instructions: systemPrompt,
          prompt,
          tools,
          fsm: {
            initialPhase: 'COMPREHEND_AND_LOCALIZE',
            phases: {
              COMPREHEND_AND_LOCALIZE: {
                allowedTools: BLUE_READ_TOOLS,
                nextPhaseOnSuccess: {
                  get_context_pack: 'PATCH_AND_LINT',
                  query_code_graph: 'PATCH_AND_LINT',
                  list_repo_tree: 'PATCH_AND_LINT',
                  search_code: 'PATCH_AND_LINT',
                  read_file_slice: 'PATCH_AND_LINT',
                  load_skill: 'PATCH_AND_LINT',
                },
              },
              PATCH_AND_LINT: {
                allowedTools: BLUE_PATCH_AND_VERIFY_TOOLS,
                unlockRequires: blueUnlockRequires,
                nextPhaseOnSuccess: {
                  edit_file_block: { target: 'LOCAL_VERIFY', when: isEditBlockApplied },
                  write_new_file: { target: 'LOCAL_VERIFY', when: isNewFileCreated },
                  apply_worktree_patch: 'LOCAL_VERIFY',
                },
              },
              LOCAL_VERIFY: {
                allowedTools: BLUE_PATCH_AND_VERIFY_TOOLS,
                unlockRequires: blueUnlockRequires,
                nextPhaseOnSuccess: {
                  sandbox_http_probe: { target: 'SUBMIT_PLAN', when: (_in, out) => isHttpProbeOk(out) },
                  run_in_sandbox: { target: 'SUBMIT_PLAN', when: (_in, out) => isSandboxPassed(out) },
                },
              },
              SUBMIT_PLAN: {
                allowedTools: BLUE_PATCH_AND_VERIFY_TOOLS,
                unlockRequires: blueUnlockRequires,
              },
            },
            terminalTools: ['submit_remediation_plan', 'report_unpatchable'],
            submitRunwaySteps: 2,
          },
          maxSteps: MAX_STEPS,
          progressBudget: { baseSteps: 12, maxExtendedSteps: 20, extendPerNovelStep: 2 },
          enableScratchpad: true,
          timeoutMs,
          ...(runtime.abortSignal ? { abortSignal: runtime.abortSignal } : {}),
          redactor: runtime.redactor,
          keepLastObservations: 5,
          includeAuthorizedSecurityFraming: true,
          onStepUsage: ({ inputTokens: stepIn, outputTokens: stepOut }) => {
            inputTokens += stepIn;
            outputTokens += stepOut;
          },
          extractOutput: ({ steps: rawSteps }) => rawSteps as readonly StepLike[],
        });

        await runtime.costRecorder?.recordLlmUsage(runtime.ctx, {
          incidentId: runtime.incidentId,
          role: 'patch-engineer',
          modelId: resolved.modelId,
          inputTokens,
          outputTokens,
        });
        steps = loopResult.output;
      } catch (error) {
        if (isBudgetError(error)) return { kind: 'no_patch', reason: 'Blue ran out of time' };
        throw error;
      } finally {
        await runtime.costRecorder?.emitThinking(runtime.ctx, {
          incidentId: runtime.incidentId,
          phase: 'finished',
          role: 'patch-engineer',
          workerId: worker.id,
          modelId: resolved.modelId,
          round,
          findingId: runtime.findingId,
          findingKey,
          inputTokens,
          outputTokens,
        });
      }

      const unpatchable = successfulCalls(steps, 'report_unpatchable')
        .map((call) => unpatchableSchema.safeParse(call.output))
        .find((parsed) => parsed.success);
      // Free text from the model: redact before it reaches events, audit or incident state.
      if (unpatchable?.success) {
        return { kind: 'unpatchable', reason: runtime.redactor.redact(unpatchable.data.reason) };
      }

      const appliedPatch = successfulCalls(steps, 'apply_worktree_patch').some((call) => {
        const parsed = applyPatchInputSchema.safeParse(call.input);
        return parsed.success && parsed.data.findingId === findingKey;
      });
      const appliedBlock = successfulCalls(steps, 'edit_file_block').some((call) => {
        const parsed = editFileBlockInputSchema.safeParse(call.input);
        return parsed.success && parsed.data.findingId === findingKey && isEditBlockApplied(call.input, call.output);
      });
      const createdFile = successfulCalls(steps, 'write_new_file').some((call) => {
        const parsed = writeNewFileInputSchema.safeParse(call.input);
        return parsed.success && parsed.data.findingId === findingKey && isNewFileCreated(call.input, call.output);
      });
      const applied = appliedPatch || appliedBlock || createdFile;

      const submissions = successfulCalls(steps, 'submit_remediation_plan')
        .map((call) => blueSubmissionSchema.safeParse(call.output))
        .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
      const submission = submissions[submissions.length - 1];
      if (!applied) return { kind: 'no_patch', reason: 'No successful worktree edit call this round' };
      if (!submission) return { kind: 'no_patch', reason: 'No RemediationPlan was submitted this round' };

      const { changeKind, ...planFields } = submission;
      // Model free text (risks, file names, version): redact before events, round records or audit.
      const plan = remediationPlanSchema.parse(
        runtime.redactor.redactObject({ findingId: findingKey, round, ...planFields }),
      );
      return { kind: 'patched', plan, declaredChangeKind: changeKind };
    },
  };
}
