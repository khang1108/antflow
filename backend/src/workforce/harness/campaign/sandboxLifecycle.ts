import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ValidationError } from '../../../core/errors';
import type { SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor, SandboxServiceHandle } from '../../../engine/sandbox/dockerSandbox';
import type { VariantRequest } from '../../../contracts/incident';
import {
  probeRunningService,
  resolveRuntimeTarget,
  runScenario,
  type ProbeSandboxHttpResult,
  type RunScenarioInput,
  type ScenarioResult,
  type ScenarioRuntime,
} from '../../roles/arbiter/arbiter';

/**
 * Design §3.2: two sandbox lifetimes, never conflated.
 * - **Exploration instance**: one long-lived target container per campaign for matrix/techniques
 *   probing. Allowed to drift (accounts created, objects written), never reset mid-campaign, torn
 *   down at campaign end. It runs on a private copy of the worktree, so whatever it writes can
 *   never leak into a confirmation run. Like every sandbox it has `--network=none`; probes reach it
 *   from a one-shot runner sharing its loopback-only namespace.
 * - **Confirmation instance**: fresh boot every run — `runScenario`'s behavior, kept as-is and
 *   exposed as `runConfirmation`. A finding is only ever confirmed there.
 */

const EXPLORATION_BOOT_TIMEOUT_MS = 45_000;
const COPY_SKIP = new Set(['.git', '.antflow']);

/**
 * Private copy of a worktree for a long-lived instance, so whatever the running app writes never
 * leaks into the worktree (or into a confirmation run).
 */
export function copyWorktreeInto(appRoot: string, workdir: string): void {
  // The sandbox runs as nobody; the copy keeps the worktree's own file modes.
  chmodSync(workdir, 0o755);
  cpSync(appRoot, workdir, {
    recursive: true,
    // Keep relative links (node_modules/.bin) relative, so they resolve inside the container.
    verbatimSymlinks: true,
    filter: (source) => !COPY_SKIP.has(path.basename(source)) || source === appRoot,
  });
}

export interface OpenExplorationInstanceInput {
  /** Must offer `startService` (an isolated executor). */
  sandbox: SandboxExecutor;
  /** The campaign's worktree; copied, never mounted directly. */
  appRoot: string;
  runtime: ScenarioRuntime;
  redactor?: SecretRedactor;
}

export interface ExplorationInstance {
  containerId: string;
  startedAt: string;
  /** Sends requests to the running instance; its state carries over between calls. */
  probe(requests: readonly VariantRequest[], setup?: readonly VariantRequest[]): Promise<ProbeSandboxHttpResult>;
  /** Stops the container and deletes the private copy; idempotent. */
  close(): Promise<void>;
}

export interface SandboxLifecycle {
  openExplorationInstance(input: OpenExplorationInstanceInput): Promise<ExplorationInstance>;
  /** Confirmation instance: delegates to `runScenario`, which boots fresh on every call. */
  runConfirmation(
    sandbox: SandboxExecutor,
    worktreePath: string,
    input: RunScenarioInput,
    options?: { redactor?: SecretRedactor },
  ): Promise<ScenarioResult>;
}

export interface SandboxLifecycleOptions {
  /**
   * Where private worktree copies and probe scratch dirs are made. Must be a path Docker can mount
   * (Docker Desktop does not share the OS temp dir by default), e.g. under the worktrees root.
   */
  scratchRoot?: string;
  probe?: typeof probeRunningService;
}

export function createSandboxLifecycle(options: SandboxLifecycleOptions = {}): SandboxLifecycle {
  const probe = options.probe ?? probeRunningService;

  return {
    async openExplorationInstance(input) {
      const startService = input.sandbox.startService?.bind(input.sandbox);
      if (!startService) throw new ValidationError('This sandbox cannot run a long-lived exploration instance');
      const target = resolveRuntimeTarget(input.runtime);

      if (options.scratchRoot) mkdirSync(options.scratchRoot, { recursive: true });
      const workdir = mkdtempSync(path.join(options.scratchRoot ?? os.tmpdir(), 'antflow-explore-'));
      const scratch = options.scratchRoot ? { scratchRoot: options.scratchRoot } : {};
      let service: SandboxServiceHandle | undefined;
      const teardown = async () => {
        await service?.stop();
        rmSync(workdir, { recursive: true, force: true });
      };
      try {
        copyWorktreeInto(input.appRoot, workdir);
        service = await startService({
          command: target.command,
          hostWorkdir: workdir,
          envFilePath: input.runtime.envFilePath,
          env: { PORT: String(target.port) },
        });
        const containerId = service.containerId;
        // Readiness: the runner waits for the health path before sending anything.
        await probe(
          input.sandbox,
          {
            serviceContainerId: containerId,
            requests: [{ method: 'GET', path: target.readyPath }],
            runtime: input.runtime,
            bootTimeoutMs: EXPLORATION_BOOT_TIMEOUT_MS,
            ...scratch,
          },
          input.redactor ? { redactor: input.redactor } : {},
        );

        let closed: Promise<void> | undefined;
        return {
          containerId,
          startedAt: new Date().toISOString(),
          probe: (requests, setup) =>
            probe(
              input.sandbox,
              { serviceContainerId: containerId, requests, ...(setup ? { setup } : {}), runtime: input.runtime, ...scratch },
              input.redactor ? { redactor: input.redactor } : {},
            ),
          close: () => (closed ??= teardown()),
        };
      } catch (error) {
        await teardown();
        throw error;
      }
    },

    runConfirmation(sandbox, worktreePath, input, runOptions) {
      return runScenario(sandbox, worktreePath, input, runOptions);
    },
  };
}
