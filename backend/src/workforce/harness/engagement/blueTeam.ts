import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';
import { changeClassSchema, remediationPlanSchema, type RemediationPlan } from '../../../contracts/incident';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../../engine/guardrails/dataBoundary';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import type { FsmRuntimeSnapshot, WorkerFsmConfig } from '../agentHarness';
import type { BlueAgent, BlueContext, BlueResult } from '../../roles/arbiter/engagementLoop';
import { buildContextPack } from './contextPack';
import {
  gitExec,
  successfulCalls,
  type EngagementAgentDeps,
  type EngagementAgentRuntime,
  type StepLike,
} from './engagementRuntime';
import { isTestFilePath } from '../tools';
import { maskForAgent, runEngagementAgent } from './engagementAgent';

/**
 * Design §9: the Blue team as three agent definitions owned by the Blue Team Engineer, run in
 * order on the finding's worktree:
 *   root-cause-analyst  -> explains the flaw (no edits; best effort)
 *   patch-author        -> the minimal fix + RemediationPlan (the only step that can fail the round)
 *   regression-writer   -> one NEW test encoding the PoC and the control; kept only if the target's
 *                          own testCommand passes with it, otherwise the harness deletes it.
 * The engagement loop, verification and commit logic are unchanged: this is still one `BlueAgent`.
 */

/** Share of one Blue round's time each step may use; patch-author also gets whatever is left over. */
const ROOT_CAUSE_SHARE = 0.2;
const REGRESSION_RESERVE_SHARE = 0.2;
const LOCAL_VERIFY_DEADLOCK_CAP = 2;

const rootCauseSchema = z.object({
  summary: z.string().trim().min(1).max(1500),
  locations: z
    .array(z.object({ file: z.string().trim().min(1).max(300), line: z.number().int().positive().optional(), why: z.string().trim().min(1).max(400) }))
    .min(1)
    .max(8),
  controlToPreserve: z.string().trim().min(1).max(600),
  fixApproach: z.string().trim().min(1).max(1000),
});
type RootCause = z.infer<typeof rootCauseSchema>;

const blueSubmissionSchema = z.object({
  strategy: remediationPlanSchema.shape.strategy,
  targetVersion: z.string().trim().min(1).max(100).optional(),
  filesToChange: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
  risks: z.array(z.string().trim().min(1).max(500)).max(20),
  /** Self-declared; recorded only. The ChangeClassifier decides deterministically. */
  changeKind: changeClassSchema,
});
const unpatchableSchema = z.object({ reason: z.string().trim().min(1).max(1000) });
const regressionSubmissionSchema = z.object({
  path: z.string().trim().min(1).max(300),
  passed: z.boolean(),
  coversExploit: z.string().trim().min(1).max(400),
  coversControl: z.string().trim().min(1).max(400),
});
const findingIdInputSchema = z.object({ findingId: z.string() });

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
  return typeof output === 'object' && output !== null && (output as { ok?: unknown }).ok === true;
}
function isEditToolOutcome(r: { toolName: string; input: unknown; output: unknown; isError: boolean }): boolean {
  if (r.isError) return false;
  return (
    r.toolName === 'apply_worktree_patch' ||
    (r.toolName === 'edit_file_block' && isEditBlockApplied(r.input, r.output)) ||
    (r.toolName === 'write_new_file' && isNewFileCreated(r.input, r.output))
  );
}

/** patch-author may submit only after an edit and a passing (or twice-attempted) local verify. */
export function blueUnlockRequires(snapshot: FsmRuntimeSnapshot): string[] {
  let lastEditIdx = -1;
  for (let i = snapshot.lastToolResults.length - 1; i >= 0; i -= 1) {
    if (isEditToolOutcome(snapshot.lastToolResults[i]!)) {
      lastEditIdx = i;
      break;
    }
  }
  if (lastEditIdx === -1) return ['submit_remediation_plan'];
  const postEdit = snapshot.lastToolResults.slice(lastEditIdx + 1);
  const verifyPassed = postEdit.some(
    (r) =>
      !r.isError &&
      ((r.toolName === 'run_in_sandbox' && isSandboxPassed(r.output)) ||
        (r.toolName === 'sandbox_http_probe' && isHttpProbeOk(r.output))),
  );
  const verifyAttempts = postEdit.filter((r) => r.toolName === 'run_in_sandbox' || r.toolName === 'sandbox_http_probe').length;
  return verifyPassed || verifyAttempts >= LOCAL_VERIFY_DEADLOCK_CAP ? [] : ['submit_remediation_plan'];
}

const READ_TOOLS = ['get_context_pack', 'query_code_graph', 'list_repo_tree', 'search_code', 'read_file_slice', 'load_skill'];

/** patch-author's phased loop: localize -> edit -> verify -> submit. */
function patchAuthorFsm(toolNames: readonly string[]): WorkerFsmConfig {
  const read = READ_TOOLS.filter((name) => toolNames.includes(name));
  const all = [...toolNames];
  return {
    initialPhase: 'COMPREHEND_AND_LOCALIZE',
    phases: {
      COMPREHEND_AND_LOCALIZE: {
        allowedTools: read,
        nextPhaseOnSuccess: Object.fromEntries(read.map((name) => [name, 'PATCH_AND_LINT'])),
      },
      PATCH_AND_LINT: {
        allowedTools: all,
        unlockRequires: blueUnlockRequires,
        nextPhaseOnSuccess: {
          edit_file_block: { target: 'LOCAL_VERIFY', when: isEditBlockApplied },
          write_new_file: { target: 'LOCAL_VERIFY', when: isNewFileCreated },
          apply_worktree_patch: 'LOCAL_VERIFY',
        },
      },
      LOCAL_VERIFY: {
        allowedTools: all,
        unlockRequires: blueUnlockRequires,
        nextPhaseOnSuccess: {
          sandbox_http_probe: { target: 'SUBMIT_PLAN', when: (_in, out) => isHttpProbeOk(out) },
          run_in_sandbox: { target: 'SUBMIT_PLAN', when: (_in, out) => isSandboxPassed(out) },
        },
      },
      SUBMIT_PLAN: { allowedTools: all, unlockRequires: blueUnlockRequires },
    },
    terminalTools: ['submit_remediation_plan', 'report_unpatchable'],
    submitRunwaySteps: 2,
  };
}

function lastValid<T>(steps: readonly StepLike[], toolName: string, schema: z.ZodType<T>): T | undefined {
  const parsed = successfulCalls(steps, toolName).flatMap((call) => {
    const result = schema.safeParse(call.output);
    return result.success ? [result.data] : [];
  });
  return parsed[parsed.length - 1];
}

async function untrackedFiles(appRoot: string): Promise<Set<string>> {
  const out = await gitExec(appRoot, ['ls-files', '--others', '--exclude-standard']).catch(() => '');
  return new Set(out.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0));
}

/**
 * Temporarily reverts every change since `baseBranch` (committed rounds and the uncommitted patch,
 * except the paths in `keep`), runs the suite, then restores the patched tree byte-for-byte.
 * True only when the suite fails without the fix. Fails closed on any git error.
 */
export async function testFailsWithoutPatch(input: {
  appRoot: string;
  baseBranch: string;
  keep: ReadonlySet<string>;
  runTests: () => Promise<'failed' | 'not_failed'>;
}): Promise<boolean> {
  const { appRoot, baseBranch, keep } = input;
  if (!/^[A-Za-z0-9._/-]{1,200}$/.test(baseBranch) || baseBranch.startsWith('-')) return false;
  const base = `refs/heads/${baseBranch}`;
  const status = await gitExec(appRoot, ['diff', '--name-status', '--relative', '--no-renames', base, '--']).catch(() => null);
  if (status === null) return false;
  const tracked = status
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\t/))
    .filter((parts): parts is [string, string] => parts.length === 2 && (parts[1] ?? '').length > 0)
    .map(([code, file]) => ({ file, inBase: code !== 'A' }));
  const untracked = [...(await untrackedFiles(appRoot))].map((file) => ({ file, inBase: false }));
  const touched = [...tracked, ...untracked].filter((entry) => !keep.has(entry.file));
  if (touched.length === 0) return false;

  const saved = touched.map(({ file, inBase }) => {
    const abs = resolveContainedPath(appRoot, file, { allowRoot: false });
    return { file, inBase, abs, content: existsSync(abs) ? readFileSync(abs) : null };
  });
  const fromBase = saved.filter((entry) => entry.inBase).map((entry) => entry.file);
  try {
    for (const entry of saved) {
      if (!entry.inBase) rmSync(entry.abs, { force: true });
    }
    if (fromBase.length > 0) await gitExec(appRoot, ['checkout', base, '--', ...fromBase]);
    return (await input.runTests()) === 'failed';
  } catch {
    return false;
  } finally {
    for (const entry of saved) {
      if (entry.content === null) {
        rmSync(entry.abs, { force: true });
      } else {
        mkdirSync(path.dirname(entry.abs), { recursive: true });
        writeFileSync(entry.abs, entry.content);
      }
    }
    // `checkout <base> -- <file>` also stages the base version; unstage so the round commit sees the patch.
    if (fromBase.length > 0) await gitExec(appRoot, ['reset', '-q', '--', ...fromBase]).catch(() => '');
  }
}

export function createBlueTeam(
  deps: EngagementAgentDeps,
  runtime: EngagementAgentRuntime,
  accountableHumanId: string,
): BlueAgent {
  const common = { deps, runtime, slug: 'patch-engineer' as const, accountableHumanId };

  async function analyzeRootCause(findingKey: string, round: number, context: BlueContext, timeoutMs: number): Promise<RootCause | null> {
    const contextPack = buildContextPack({
      role: 'blue',
      subject: runtime.subject,
      graph: runtime.codeGraph,
      rounds: runtime.getRounds(),
      blueContext: maskForAgent(runtime, context),
    });
    const steps = await runEngagementAgent({
      ...common,
      agentName: 'root-cause-analyst',
      prompt: [
        UNTRUSTED_DATA_INSTRUCTION,
        `Engagement round ${round} for finding "${findingKey}": explain why the request sequences below exploit the app.`,
        encodeUntrustedData('blue_context', maskForAgent(runtime, context)),
        'Inspect the code, then call submit_root_cause exactly once.',
      ].join('\n\n'),
      extraTools: {
        submit_root_cause: tool({
          description: 'Submit the root-cause analysis (file/line locations, the control to preserve, the fix approach). Call exactly once.',
          inputSchema: rootCauseSchema,
          execute: async (input) => input,
        }),
      },
      terminalTools: ['submit_root_cause'],
      contextPack,
      round,
      findingKey,
      timeoutMs,
    }).catch(() => null);
    if (!steps) return null;
    const found = lastValid(steps, 'submit_root_cause', rootCauseSchema);
    // Model free text: redact before it is shown to the next agent or persisted anywhere.
    return found ? runtime.redactor.redactObject(found) : null;
  }

  async function authorPatch(
    findingKey: string,
    round: number,
    context: BlueContext,
    rootCause: RootCause | null,
    timeoutMs: number,
  ): Promise<BlueResult> {
    const contextPack = buildContextPack({
      role: 'blue',
      subject: runtime.subject,
      graph: runtime.codeGraph,
      rounds: runtime.getRounds(),
      blueContext: maskForAgent(runtime, context),
    });
    const steps = await runEngagementAgent({
      ...common,
      agentName: 'patch-author',
      prompt: [
        UNTRUSTED_DATA_INSTRUCTION,
        `Engagement round ${round} for finding "${findingKey}". The request sequences below exploit the app. ` +
          'Fix the root cause so that none of them (nor variants of them) works while the legitimate behaviour keeps ' +
          'working; an independent judge replays them and its own variants on a fresh system. Do not just blocklist ' +
          'these literal payloads.' +
          (context.verificationFeedback
            ? context.verificationFeedbackFor === 'dependency_upgrade'
              ? ' The harness first tried a deterministic dependency upgrade; independent verification REJECTED it ' +
                '(see verificationFeedback) and it has been reverted. Write your own fix.'
              : ' Your previous candidate was REJECTED by independent verification (see verificationFeedback); ' +
                'fix the root cause more generally and keep the fix repo tests passing.'
            : ''),
        encodeUntrustedData('blue_context', maskForAgent(runtime, context)),
        ...(rootCause ? [encodeUntrustedData('root_cause_analysis', rootCause)] : []),
        `Edit for findingId "${findingKey}" (at most ${context.constraints.maxFilesChanged} files and ` +
          `${context.constraints.maxLinesChanged} changed lines; never edit an existing test), verify locally, ` +
          'then call submit_remediation_plan once. If you cannot patch safely, call report_unpatchable.',
      ].join('\n\n'),
      extraTools: {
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
      },
      terminalTools: ['submit_remediation_plan', 'report_unpatchable'],
      fsm: patchAuthorFsm,
      contextPack,
      round,
      findingKey,
      timeoutMs,
    });
    if (!steps) return { kind: 'no_patch', reason: 'Blue ran out of time or ended without its declared output (a remediation plan or an unpatchable report)' };

    const unpatchable = lastValid(steps, 'report_unpatchable', unpatchableSchema);
    if (unpatchable) return { kind: 'unpatchable', reason: runtime.redactor.redact(unpatchable.reason) };

    const forFinding = (call: { input: unknown }) => {
      const parsed = findingIdInputSchema.safeParse(call.input);
      return parsed.success && parsed.data.findingId === findingKey;
    };
    const applied =
      successfulCalls(steps, 'apply_worktree_patch').some(forFinding) ||
      successfulCalls(steps, 'edit_file_block').some((call) => forFinding(call) && isEditBlockApplied(call.input, call.output)) ||
      successfulCalls(steps, 'write_new_file').some((call) => forFinding(call) && isNewFileCreated(call.input, call.output));
    const submission = lastValid(steps, 'submit_remediation_plan', blueSubmissionSchema);
    if (!applied) return { kind: 'no_patch', reason: 'No successful worktree edit call this round' };
    if (!submission) return { kind: 'no_patch', reason: 'No RemediationPlan was submitted this round' };

    const { changeKind, ...planFields } = submission;
    const plan = remediationPlanSchema.parse(runtime.redactor.redactObject({ findingId: findingKey, round, ...planFields }));
    return { kind: 'patched', plan, declaredChangeKind: changeKind };
  }

  /**
   * Adds one regression test. The harness, not the agent, decides whether it stays: every file the
   * writer created must be a new test file, the target's own testCommand must pass with it, and the
   * same command must fail once the fix is reverted (the test actually encodes the PoC).
   */
  async function writeRegressionTest(
    findingKey: string,
    round: number,
    context: BlueContext,
    rootCause: RootCause | null,
    plan: RemediationPlan,
    timeoutMs: number,
  ): Promise<RemediationPlan['regressionTest'] | null> {
    if (!runtime.testCommand || timeoutMs < 5_000) return null;
    const before = await untrackedFiles(runtime.appRoot);
    let submission: z.infer<typeof regressionSubmissionSchema> | undefined;
    try {
      const steps = await runEngagementAgent({
        ...common,
        agentName: 'regression-writer',
        prompt: [
          UNTRUSTED_DATA_INSTRUCTION,
          `Engagement round ${round} for finding "${findingKey}". The fix is already applied on this worktree ` +
            `(files: ${plan.filesToChange.join(', ')}). The project's test command is \`${runtime.testCommand}\`.`,
          encodeUntrustedData('winning_exploits', maskForAgent(runtime, context.winningExploits)),
          ...(rootCause ? [encodeUntrustedData('root_cause_analysis', rootCause)] : []),
          `Write ONE new test file with write_new_file (findingId "${findingKey}"), run the test command with ` +
            'run_in_sandbox, then call submit_regression_test once.',
        ].join('\n\n'),
        extraTools: {
          submit_regression_test: tool({
            description: 'Report the regression test you created and whether the test command passed with it. Call exactly once.',
            inputSchema: regressionSubmissionSchema,
            execute: async (input) => input,
          }),
        },
        terminalTools: ['submit_regression_test'],
        round,
        findingKey,
        timeoutMs,
      });
      submission = steps ? lastValid(steps, 'submit_regression_test', regressionSubmissionSchema) : undefined;
    } catch {
      submission = undefined;
    }

    const created = [...(await untrackedFiles(runtime.appRoot))].filter((file) => !before.has(file));
    const discard = () => {
      for (const file of created) {
        rmSync(resolveContainedPath(runtime.appRoot, file, { allowRoot: false }), { force: true });
      }
    };
    const testFiles = created.filter((file) => isTestFilePath(file));
    if (!submission?.passed || created.length === 0 || testFiles.length !== created.length) {
      discard();
      return null;
    }
    const check = await runtime
      .sandboxFor('patch-engineer')
      .run({
        command: ['sh', '-c', runtime.testCommand],
        hostWorkdir: runtime.appRoot,
        ...(runtime.envFilePath ? { envFilePath: runtime.envFilePath } : {}),
      })
      .catch(() => null);
    if (!check || check.exitCode !== 0 || check.timedOut) {
      discard();
      return null;
    }
    // A regression test that also passes without the fix proves nothing: it must fail on base.
    const testCommand = runtime.testCommand;
    const failsUnpatched = await testFailsWithoutPatch({
      appRoot: runtime.appRoot,
      baseBranch: runtime.baseBranch,
      keep: new Set([...before, ...testFiles]),
      runTests: async () => {
        const result = await runtime
          .sandboxFor('patch-engineer')
          .run({
            command: ['sh', '-c', testCommand],
            hostWorkdir: runtime.appRoot,
            ...(runtime.envFilePath ? { envFilePath: runtime.envFilePath } : {}),
          })
          .catch(() => null);
        return result !== null && !result.timedOut && result.exitCode !== 0 ? 'failed' : 'not_failed';
      },
    });
    if (!failsUnpatched) {
      discard();
      return null;
    }
    return {
      path: path.posix.normalize(testFiles[0]!),
      failsOnUnpatched: true as const,
      coversExploit: runtime.redactor.redact(submission.coversExploit),
      coversControl: runtime.redactor.redact(submission.coversControl),
    };
  }

  return {
    async patch({ findingKey, round, context, timeoutMs }) {
      const startedAt = Date.now();
      const remaining = () => Math.max(0, timeoutMs - (Date.now() - startedAt));
      const rootCause = await analyzeRootCause(findingKey, round, context, Math.floor(timeoutMs * ROOT_CAUSE_SHARE));
      const patched = await authorPatch(
        findingKey,
        round,
        context,
        rootCause,
        Math.max(1, remaining() - Math.floor(timeoutMs * REGRESSION_RESERVE_SHARE)),
      );
      if (patched.kind !== 'patched') return patched;
      const regressionTest = await writeRegressionTest(findingKey, round, context, rootCause, patched.plan, remaining());
      if (!regressionTest) return patched;
      return {
        ...patched,
        plan: { ...patched.plan, filesToChange: [...new Set([...patched.plan.filesToChange, regressionTest.path])], regressionTest },
      };
    },
  };
}
