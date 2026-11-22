import { ConflictError } from '../../../core/errors';
import type { WorkerRecord } from '../../../repositories/workerRepository';
import type { RequestContext } from '../../../repositories/types';
import type { WorkerService } from '../../workers/workers.service';
import {
  CORE_WORKER_PROFILES,
  encodeRuntimeBindingRef,
  type CoreWorkerProfile,
  type CoreWorkerSlug,
} from './workerProfiles';

// Core profiles are policy templates (action + effect). A concrete DigitalWorker needs a
// resourceScope, and the IAM validator rejects any scope ending in ':*', so each domain gets the
// narrowest pattern that still matches what tools.ts derives per call (session ids are `sess_*`,
// incident ids `inc_*`, workspaces are paths under the findings' worktree root).
function resourceScopeFor(actionScope: string, workspaceRoot: string): string {
  const [domain] = actionScope.split(':');
  switch (domain) {
    case 'workspace':
      return `workspace:${workspaceRoot.replace(/\/+$/, '')}/*`;
    case 'sandbox':
      return 'sandbox:session:sess_*';
    case 'governance':
      return 'governance:session:sess_*';
    case 'intel':
      return 'intel:advisory:osv';
    case 'monitoring':
      return 'monitoring:target:inc_*';
    case 'containment':
      return 'containment:target:inc_*';
    default:
      throw new ConflictError(`No resource scope mapping for core capability '${actionScope}'`);
  }
}

export interface CoreWorkerScopes {
  /** Root under which finding worktrees live; workspace grants are limited to it. */
  workspaceRoot: string;
}

export function requireCoreProfile(slug: CoreWorkerSlug): CoreWorkerProfile {
  const profile = CORE_WORKER_PROFILES.find((candidate) => candidate.slug === slug);
  if (!profile) throw new Error(`Missing core worker profile '${slug}'`);
  return profile;
}

/**
 * Returns the org's active DigitalWorker for a core role, creating it (JD + grants) and
 * walking it through the normal lifecycle (draft -> qualifying -> active) when absent.
 * A core worker is identified by its roleTitle, which is unique across the profiles.
 * Idempotent; a suspended or retired match is never silently replaced.
 */
export async function ensureCoreWorker(
  workers: WorkerService,
  ctx: RequestContext,
  slug: CoreWorkerSlug,
  accountableHumanId: string,
  scopes: CoreWorkerScopes,
): Promise<WorkerRecord> {
  const profile = requireCoreProfile(slug);
  const existing = (await workers.listWorkers(ctx)).find(
    (worker) => worker.roleTitle === profile.roleTitle && worker.lifecycleState !== 'retired',
  );

  let record: WorkerRecord;
  if (existing) {
    if (existing.lifecycleState === 'suspended') {
      throw new ConflictError(`Core worker '${profile.roleTitle}' is suspended; reactivate it before use`);
    }
    record = existing;
  } else {
    const created = await workers.createWorker(ctx, {
      displayName: profile.displayName,
      roleTitle: profile.roleTitle,
      department: profile.department,
      summary: profile.summary,
      accentColor: profile.accentColor,
      accountableHumanId,
      runtimeBindingRef: encodeRuntimeBindingRef({ tier: profile.modelTier, skillPacks: profile.skillPacks }),
      initialJd: profile.jd,
      initialGrants: profile.capabilities.map((capability) => ({
        effect: capability.effect,
        actionScope: capability.actionScope,
        resourceScope: resourceScopeFor(capability.actionScope, scopes.workspaceRoot),
        conditions: {},
      })),
    });
    record = created.worker;
  }

  if (record.lifecycleState === 'draft') {
    record = await workers.transitionLifecycle(ctx, record.id, {
      expectedVersion: record.version,
      nextState: 'qualifying',
      reason: 'Core worker seeded',
    });
  }
  if (record.lifecycleState === 'qualifying') {
    record = await workers.transitionLifecycle(ctx, record.id, {
      expectedVersion: record.version,
      nextState: 'active',
      reason: 'Core worker seeded',
    });
  }
  return record;
}

/** Ensures every v5.0 core role exists and is active. */
export async function ensureCoreWorkers(
  workers: WorkerService,
  ctx: RequestContext,
  accountableHumanId: string,
  scopes: CoreWorkerScopes,
  slugs: readonly CoreWorkerSlug[] = CORE_WORKER_PROFILES.map((profile) => profile.slug),
): Promise<Map<CoreWorkerSlug, WorkerRecord>> {
  const result = new Map<CoreWorkerSlug, WorkerRecord>();
  for (const slug of slugs) {
    result.set(slug, await ensureCoreWorker(workers, ctx, slug, accountableHumanId, scopes));
  }
  return result;
}
