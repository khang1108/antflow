import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { z } from 'zod';
import { buildSecurityCodeGraph } from '../../../engine/code-graph';
import { variantScenarioSchema, type VariantScenario } from '../../../engine/contracts/incident';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import {
  classifyPipelineError,
  extractSemanticAstDiff,
  projectForRed,
  type SemanticAstDiff,
} from '../../../incidents/pipeline/incidentBlackboard';
import { runWorkerLoop } from '../../harness/agentHarness';
import { buildContextPack } from '../../harness/contextPack';
import {
  buildEngagementAgentTools,
  gitExec,
  isBudgetError,
  resolveEngagementWorkerPrompt,
  successfulCalls,
  type EngagementAgentDeps,
  type EngagementAgentRuntime,
  type StepLike,
} from '../../harness/engagementRuntime';
import { DAG_LIMITS } from '../../harness/limits';
import type { RedAgent } from '../arbiter/engagementLoop';
import { applyLeafOnlyUpdate, renderPttPromptView, selectNextBreadthTask } from './pttAttackTree';

const MAX_STEPS = DAG_LIMITS.MAX_TOOL_STEPS_PER_AGENT_NODE;

export const RED_ANALYZE_TOOLS = [
  'get_context_pack',
  'query_code_graph',
  'list_repo_tree',
  'search_code',
  'read_file_slice',
  'load_skill',
  'sandbox_http_probe',
  'submit_variants',
] as const;

export const RED_PROBE_AND_SUBMIT_TOOLS = [
  ...RED_ANALYZE_TOOLS,
  'run_in_sandbox',
] as const;

const submitVariantsCallSchema = z.object({
  findingId: z.string(),
  round: z.number(),
  variants: z.array(z.unknown()),
});
const submitVariantsResultSchema = z.object({ accepted: z.array(z.string()) });

async function detectHunkModifiedFunctions(
  appRoot: string,
  baseBranch: string,
  patchedFiles: readonly string[],
): Promise<Array<{ name: string; file: string; change: 'modified' }>> {
  if (patchedFiles.length === 0) return [];
  let diffText = '';
  try {
    diffText = await gitExec(appRoot, ['diff', '--unified=0', '--relative', `refs/heads/${baseBranch}`, 'HEAD']);
  } catch {
    return [];
  }

  const changedRanges = new Map<string, Array<{ start: number; end: number }>>();
  let currentFile: string | null = null;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice('+++ b/'.length).trim();
    } else if (line.startsWith('@@ ') && currentFile) {
      const m = /\+(\d+)(?:,(\d+))?/.exec(line);
      if (m) {
        const start = Number(m[1]);
        const count = m[2] !== undefined ? Number(m[2]) : 1;
        const end = start + Math.max(1, count) - 1;
        const list = changedRanges.get(currentFile) ?? [];
        list.push({ start, end });
        changedRanges.set(currentFile, list);
      }
    }
  }

  const out: Array<{ name: string; file: string; change: 'modified' }> = [];
  for (const relFile of patchedFiles) {
    const ext = path.extname(relFile).toLowerCase();
    if (!['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) continue;
    const ranges = changedRanges.get(relFile);
    if (!ranges || ranges.length === 0) continue;
    const absPath = path.join(appRoot, relFile);
    if (!existsSync(absPath)) continue;

    const sourceText = readFileSync(absPath, 'utf-8');
    const sourceFile = ts.createSourceFile(relFile, sourceText, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      let fnName: string | null = null;
      if (ts.isFunctionDeclaration(node) && node.name) {
        fnName = node.name.text;
      } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
        fnName = node.name.text;
      } else if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      ) {
        fnName = node.name.text;
      }
      if (fnName) {
        const startLine = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
        const endLine = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
        if (ranges.some((r) => r.start <= endLine && r.end >= startLine)) {
          out.push({ name: fnName, file: relFile, change: 'modified' });
        }
      }
      node.forEachChild(visit);
    };
    visit(sourceFile);
  }
  return out;
}

async function computeRoundSemanticAstDiff(
  runtime: EngagementAgentRuntime,
  patchedFiles: readonly string[],
): Promise<SemanticAstDiff> {
  const afterGraph = buildSecurityCodeGraph({
    workspaceRoot: runtime.appRoot,
    targetId: runtime.targetId,
    auditScope: 'full_service',
    ...(runtime.sourceRoots ? { sourceRoots: runtime.sourceRoots } : {}),
    ...(runtime.envFile ? { envFile: runtime.envFile } : {}),
    ...(runtime.envOverrides ? { envOverrides: runtime.envOverrides } : {}),
  });
  const baseDiff = extractSemanticAstDiff({
    beforeGraph: runtime.codeGraph,
    afterGraph,
    changedFiles: patchedFiles,
  });
  const hunkFns = await detectHunkModifiedFunctions(runtime.appRoot, runtime.baseBranch, patchedFiles);
  const existing = new Set(baseDiff.changedFunctions.map((f) => `${f.file}::${f.name}`));
  for (const fn of hunkFns) {
    if (!existing.has(`${fn.file}::${fn.name}`)) {
      baseDiff.changedFunctions.push(fn);
      existing.add(`${fn.file}::${fn.name}`);
    }
  }
  return baseDiff;
}

export function createRedEngagementAgent(
  deps: EngagementAgentDeps,
  runtime: EngagementAgentRuntime,
  accountableHumanId: string,
): RedAgent {
  return {
    async variants({ findingKey, round, context, timeoutMs }) {
      const { worker, resolved, systemPrompt } = await resolveEngagementWorkerPrompt(
        deps,
        runtime,
        'red-team-verifier',
        accountableHumanId,
      );
      const semanticAstDiff = await computeRoundSemanticAstDiff(runtime, context.patchedFilesList);
      runtime.blackboard.changedFiles = [...context.patchedFilesList];
      runtime.blackboard.semanticAstDiff = semanticAstDiff;
      const redProjection = projectForRed(runtime.blackboard);
      const nextTask = redProjection.redPtt ? selectNextBreadthTask(redProjection.redPtt) : null;

      const redContextPack = buildContextPack({
        role: 'red',
        subject: runtime.subject,
        graph: runtime.codeGraph,
        rounds: runtime.getRounds(),
        redContext: context,
      });
      const tools = await buildEngagementAgentTools(deps, runtime, worker.id, 'red-team-verifier', redContextPack);
      const prompt = [
        UNTRUSTED_DATA_INSTRUCTION,
        `Engagement round ${round} for finding "${findingKey}". Blue has patched the files listed in patchedFilesList. ` +
          'The public variants below are replayed automatically, as are deterministic mutations of earlier exploits; ' +
          'propose NEW delivery variants that might bypass the patch.',
        ...(redProjection.redPtt
          ? [`Pentesting Task Tree:\n${renderPttPromptView(redProjection.redPtt)}`]
          : []),
        ...(nextTask
          ? [`Priority attack lane: ${nextTask.label}${nextTask.endpoint ? ` [${nextTask.endpoint}]` : ''}`]
          : []),
        encodeUntrustedData('semantic_ast_diff', redProjection.semanticAstDiff),
        encodeUntrustedData('red_context', context),
        `Inspect context with get_context_pack, read the patched code with read_file_slice, optionally probe with sandbox_http_probe, then call submit_variants ONCE with findingId "${findingKey}", ` +
          `round ${round}, up to 8 variants and NO impactCheck (it is frozen).`,
      ].join('\n\n');

      let steps: readonly StepLike[];
      let inputTokens = 0;
      let outputTokens = 0;
      await runtime.costRecorder?.emitThinking(runtime.ctx, {
        incidentId: runtime.incidentId,
        phase: 'started',
        role: 'red-team-verifier',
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
            initialPhase: 'ANALYZE_DIFF',
            phases: {
              ANALYZE_DIFF: {
                allowedTools: RED_ANALYZE_TOOLS,
                nextPhaseOnSuccess: {
                  get_context_pack: 'PROBE_AND_SUBMIT',
                  query_code_graph: 'PROBE_AND_SUBMIT',
                  list_repo_tree: 'PROBE_AND_SUBMIT',
                  search_code: 'PROBE_AND_SUBMIT',
                  read_file_slice: 'PROBE_AND_SUBMIT',
                  load_skill: 'PROBE_AND_SUBMIT',
                },
              },
              PROBE_AND_SUBMIT: {
                allowedTools: RED_PROBE_AND_SUBMIT_TOOLS,
              },
            },
            terminalTools: ['submit_variants'],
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
          role: 'red-team-verifier',
          modelId: resolved.modelId,
          inputTokens,
          outputTokens,
        });
        steps = loopResult.output;
      } catch (error) {
        // Red's LLM tier is optional: the deterministic tier still runs.
        if (isBudgetError(error)) return [];
        const errClass = classifyPipelineError(error);
        if (errClass === 'infra_retryable' || errClass === 'silent_refusal') return [];
        throw error;
      } finally {
        await runtime.costRecorder?.emitThinking(runtime.ctx, {
          incidentId: runtime.incidentId,
          phase: 'finished',
          role: 'red-team-verifier',
          workerId: worker.id,
          modelId: resolved.modelId,
          round,
          findingId: runtime.findingId,
          findingKey,
          inputTokens,
          outputTokens,
        });
      }

      const variants: VariantScenario[] = [];
      for (const call of successfulCalls(steps, 'submit_variants')) {
        const input = submitVariantsCallSchema.safeParse(call.input);
        const output = submitVariantsResultSchema.safeParse(call.output);
        if (!input.success || !output.success) continue;
        if (input.data.findingId !== findingKey || input.data.round !== round) continue;
        for (const raw of input.data.variants) {
          const parsed = variantScenarioSchema.safeParse(raw);
          if (parsed.success && output.data.accepted.includes(parsed.data.id)) variants.push(parsed.data);
        }
      }
      if (runtime.blackboard.redPtt && nextTask) {
        const node = runtime.blackboard.redPtt.nodes[nextTask.nodeId];
        if (
          node &&
          node.id !== runtime.blackboard.redPtt.rootId &&
          node.children.length === 0 &&
          node.status !== 'confirmed'
        ) {
          runtime.lastActivePttLeafId = nextTask.nodeId;
          runtime.blackboard.redPtt = applyLeafOnlyUpdate(runtime.blackboard.redPtt, {
            op: 'update_leaf',
            nodeId: nextTask.nodeId,
            status: variants.length === 0 ? 'failed' : 'in_progress',
            evidence:
              variants.length === 0
                ? `Round ${round}: no bypass variants proposed`
                : `Round ${round}: proposed ${variants.length} variant(s)`,
          });
        }
      }
      return variants;
    },
  };
}
