import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { z } from 'zod';
import { buildSecurityCodeGraph } from '../../../engine/code-graph';
import { variantScenarioSchema, type VariantScenario } from '../../../contracts/incident';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import type { RedAgent } from '../../roles/arbiter/engagementLoop';
import { buildContextPack } from './contextPack';
import { gitExec, successfulCalls, type EngagementAgentDeps, type EngagementAgentRuntime } from './engagementRuntime';
import { classifyPipelineError, extractSemanticAstDiff, projectForRed, type SemanticAstDiff } from './incidentBlackboard';
import { maskForAgent, runEngagementAgent, unmaskAgentScenario } from './engagementAgent';

const submitVariantsCallSchema = z.object({ findingId: z.string(), round: z.number(), variants: z.array(z.unknown()) });
const submitVariantsResultSchema = z.object({ accepted: z.array(z.string()) });
const JS_TS_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);

/** Functions whose body overlaps a changed hunk, so Red sees what the patch actually touched. */
async function hunkModifiedFunctions(
  appRoot: string,
  baseBranch: string,
  patchedFiles: readonly string[],
): Promise<Array<{ name: string; file: string; change: 'modified' }>> {
  if (patchedFiles.length === 0) return [];
  const diffText = await gitExec(appRoot, ['diff', '--unified=0', '--relative', `refs/heads/${baseBranch}`, 'HEAD']).catch(() => '');
  const changedRanges = new Map<string, Array<{ start: number; end: number }>>();
  let currentFile: string | null = null;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice('+++ b/'.length).trim();
    } else if (line.startsWith('@@ ') && currentFile) {
      const m = /\+(\d+)(?:,(\d+))?/.exec(line);
      if (!m) continue;
      const start = Number(m[1]);
      const count = m[2] !== undefined ? Number(m[2]) : 1;
      const list = changedRanges.get(currentFile) ?? [];
      list.push({ start, end: start + Math.max(1, count) - 1 });
      changedRanges.set(currentFile, list);
    }
  }

  const out: Array<{ name: string; file: string; change: 'modified' }> = [];
  for (const relFile of patchedFiles) {
    if (!JS_TS_EXTENSIONS.has(path.extname(relFile).toLowerCase())) continue;
    const ranges = changedRanges.get(relFile);
    const absPath = path.join(appRoot, relFile);
    if (!ranges || ranges.length === 0 || !existsSync(absPath)) continue;
    const sourceFile = ts.createSourceFile(relFile, readFileSync(absPath, 'utf-8'), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      let fnName: string | null = null;
      if (ts.isFunctionDeclaration(node) && node.name) fnName = node.name.text;
      else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) fnName = node.name.text;
      else if (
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
        if (ranges.some((r) => r.start <= endLine && r.end >= startLine)) out.push({ name: fnName, file: relFile, change: 'modified' });
      }
      node.forEachChild(visit);
    };
    visit(sourceFile);
  }
  return out;
}

async function roundSemanticAstDiff(runtime: EngagementAgentRuntime, patchedFiles: readonly string[]): Promise<SemanticAstDiff> {
  const afterGraph = buildSecurityCodeGraph({
    workspaceRoot: runtime.appRoot,
    targetId: runtime.targetId,
    auditScope: 'full_service',
    ...(runtime.sourceRoots ? { sourceRoots: runtime.sourceRoots } : {}),
    ...(runtime.envFile ? { envFile: runtime.envFile } : {}),
    ...(runtime.envOverrides ? { envOverrides: runtime.envOverrides } : {}),
  });
  const diff = extractSemanticAstDiff({ beforeGraph: runtime.codeGraph, afterGraph, changedFiles: patchedFiles });
  const known = new Set(diff.changedFunctions.map((f) => `${f.file}::${f.name}`));
  for (const fn of await hunkModifiedFunctions(runtime.appRoot, runtime.baseBranch, patchedFiles)) {
    if (known.has(`${fn.file}::${fn.name}`)) continue;
    diff.changedFunctions.push(fn);
    known.add(`${fn.file}::${fn.name}`);
  }
  return diff;
}

/**
 * Red's re-attack during an engagement round, run as the `patch-breaker` agent definition owned by
 * the Red Team Operator. Only `submit_variants` calls the harness accepted count; the Arbiter scores
 * every variant against the frozen oracle. Red's LLM tier is optional: on a timeout or provider
 * hiccup the deterministic mutation tier still runs.
 */
export function createPatchBreaker(
  deps: EngagementAgentDeps,
  runtime: EngagementAgentRuntime,
  accountableHumanId: string,
): RedAgent {
  return {
    async variants({ findingKey, round, context, timeoutMs }) {
      runtime.blackboard.changedFiles = [...context.patchedFilesList];
      runtime.blackboard.semanticAstDiff = await roundSemanticAstDiff(runtime, context.patchedFilesList);
      const redProjection = projectForRed(runtime.blackboard);
      const contextPack = buildContextPack({
        role: 'red',
        subject: runtime.subject,
        graph: runtime.codeGraph,
        rounds: runtime.getRounds(),
        redContext: maskForAgent(runtime, context),
      });

      let steps;
      try {
        steps = await runEngagementAgent({
          deps,
          runtime,
          slug: 'red-team-verifier',
          agentName: 'patch-breaker',
          accountableHumanId,
          prompt: [
            UNTRUSTED_DATA_INSTRUCTION,
            `Engagement round ${round} for finding "${findingKey}". Blue has patched the files listed in patchedFilesList. ` +
              'The public variants below are replayed automatically, as are deterministic mutations of earlier exploits; ' +
              'propose NEW delivery variants that might bypass the patch.',
            encodeUntrustedData('semantic_ast_diff', redProjection.semanticAstDiff),
            encodeUntrustedData('red_context', maskForAgent(runtime, context)),
            `Call submit_variants ONCE with findingId "${findingKey}", round ${round}, up to 8 variants and NO impactCheck (it is frozen).`,
          ].join('\n\n'),
          extraTools: {},
          terminalTools: ['submit_variants'],
          contextPack,
          round,
          findingKey,
          timeoutMs,
        });
      } catch (error) {
        const errClass = classifyPipelineError(error);
        if (errClass === 'infra_retryable' || errClass === 'silent_refusal') return [];
        throw error;
      }
      if (!steps) return [];

      const variants: VariantScenario[] = [];
      for (const call of successfulCalls(steps, 'submit_variants')) {
        const input = submitVariantsCallSchema.safeParse(call.input);
        const output = submitVariantsResultSchema.safeParse(call.output);
        if (!input.success || !output.success) continue;
        if (input.data.findingId !== findingKey || input.data.round !== round) continue;
        for (const raw of input.data.variants) {
          const parsed = variantScenarioSchema.safeParse(raw);
          if (!parsed.success || !output.data.accepted.includes(parsed.data.id)) continue;
          const runnable = unmaskAgentScenario(runtime, parsed.data);
          if (runnable) variants.push(runnable);
        }
      }
      return variants;
    },
  };
}
