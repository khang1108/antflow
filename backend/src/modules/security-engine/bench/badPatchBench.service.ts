import { randomUUID } from 'node:crypto';
import { ConflictError, NotFoundError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import type { JobQueue } from '../../../jobs/jobQueue';
import type { RequestContext } from '../../../repositories/types';
import type { SecurityTargetsRepository } from '../../incidents/securityTargets.repository';
import type { BenchRun } from '../contracts/incident';
import { createSecretRedactor } from '../guardrails/secretRedactor';
import type { SandboxExecutor } from '../sandbox/dockerSandbox';
import { loadBenchDefinition, runBadPatchBench, unexpectedCatchPatchIds } from './badPatchBench';
import type { BenchRunsRepository } from './benchRuns.repository';

export interface BadPatchBenchServiceDeps {
  queue: JobQueue;
  repo: BenchRunsRepository;
  targets: SecurityTargetsRepository;
  clock: Clock;
  /** Without a sandbox the bench cannot run (same rule as the exploit/engagement steps). */
  sandbox?: SandboxExecutor;
  fixturesRoot: string;
  worktreesRoot: string;
  benchRoot: string;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
}

export interface BenchRunFailure {
  runId: string;
  targetId: string;
  failedAt: string;
  reason: string;
}

export interface BadPatchBenchService {
  /** Validates and enqueues a bench run on the shared job queue; resolves with the run id (HTTP 202). */
  start(ctx: RequestContext, targetId: string): Promise<{ runId: string; targetId: string }>;
  latest(
    ctx: RequestContext,
    targetId?: string,
  ): Promise<{
    run: BenchRun | null;
    /** Full-gate bad patches caught only by gates other than their expected ones (derived from `run.results`). */
    unexpectedCatchPatchIds: string[];
    running: Array<{ runId: string; targetId: string }>;
    lastFailure: BenchRunFailure | null;
  }>;
}

export function createBadPatchBenchService(deps: BadPatchBenchServiceDeps): BadPatchBenchService {
  // In-process status only; completed runs are persisted in bench_runs.
  const running = new Map<string, { orgId: string; runId: string; targetId: string }>();
  const failures = new Map<string, BenchRunFailure>();
  const jobName = (orgId: string, targetId: string) => `bench:${orgId}:${targetId}`;

  return {
    async start(ctx, targetId) {
      const target = await deps.targets.getByTargetId(ctx.orgId, targetId);
      if (!target) throw new NotFoundError(`Target '${targetId}' is not registered`);
      const sandbox = deps.sandbox;
      if (!sandbox) throw new ConflictError('Bad Patch Bench needs the sandbox executor, which is not configured');
      // Fail fast on a missing or malformed bench before anything is queued.
      loadBenchDefinition(deps.benchRoot, targetId);

      const runId = `bench_${randomUUID()}`;
      const name = jobName(ctx.orgId, targetId);
      if (deps.queue.has(name)) throw new ConflictError(`A Bad Patch Bench run for '${targetId}' is already in progress`);
      running.set(name, { orgId: ctx.orgId, runId, targetId });
      const enqueued = deps.queue.enqueue(name, async () => {
        let redactor = createSecretRedactor();
        try {
          redactor = createSecretRedactor(deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : []);
          const run = await runBadPatchBench(
            {
              sandbox,
              clock: deps.clock,
              fixturesRoot: deps.fixturesRoot,
              worktreesRoot: deps.worktreesRoot,
              benchRoot: deps.benchRoot,
              redactor,
            },
            { runId, targetId, manifest: target.manifest },
          );
          await deps.repo.insert(ctx.orgId, run);
          failures.delete(name);
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown bench error';
          failures.set(name, {
            runId,
            targetId,
            failedAt: deps.clock.now().toISOString(),
            reason: redactor.redact(message).slice(0, 300),
          });
        } finally {
          running.delete(name);
        }
      });
      if (!enqueued) {
        running.delete(name);
        throw new ConflictError(`A Bad Patch Bench run for '${targetId}' is already in progress`);
      }
      return { runId, targetId };
    },

    async latest(ctx, targetId) {
      const run = await deps.repo.latest(ctx.orgId, targetId);
      const inOrg = (key: string) => key.startsWith(`bench:${ctx.orgId}:`) && (!targetId || key === jobName(ctx.orgId, targetId));
      const active = [...running.entries()]
        .filter(([key]) => inOrg(key))
        .map(([, value]) => ({ runId: value.runId, targetId: value.targetId }));
      const failed = [...failures.entries()]
        .filter(([key]) => inOrg(key))
        .map(([, value]) => value)
        .sort((a, b) => (a.failedAt < b.failedAt ? 1 : -1));
      const lastFailure = failed[0] && (!run || failed[0].failedAt > run.completedAt) ? failed[0] : null;
      return {
        run,
        unexpectedCatchPatchIds: run ? unexpectedCatchPatchIds(run.results.map((result) => result.gate)) : [],
        running: active,
        lastFailure,
      };
    },
  };
}
