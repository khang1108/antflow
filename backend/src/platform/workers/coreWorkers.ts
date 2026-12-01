import { ConflictError } from '../../core/errors';
import type { CapabilityGrantRecord } from './capabilityGrant.repository';
import type { WorkerRecord } from './worker.repository';
import type { RequestContext } from '../../core/context';
import type { WorkerService } from './workers.service';
import { encodeRuntimeBindingRef } from './workerProfiles';
import { CORE_WORKER_PROFILES, type CoreWorkerProfile, type CoreWorkerSlug } from '../../workforce/registry';

// Core profiles are policy templates (action + effect). A concrete DigitalWorker needs a
// resourceScope, and the IAM validator rejects any scope ending in ':*', so each domain gets the
// narrowest pattern that still matches what tools.ts derives per call (session ids are `sess_*`
// for incident work sessions, `audit_*` for audit-run campaigns and `advchain_*` for advisory-chain
// campaigns; incident ids `inc_*`, workspaces are paths under the findings' worktree root). Monitoring also
// covers anomaly clusters (`anom_*`): Flow C triage reads a cluster's telemetry before any incident exists.
function resourceScopesFor(actionScope: string, workspaceRoot: string): string[] {
  const [domain] = actionScope.split(':');
  switch (domain) {
    case 'workspace':
      return [`workspace:${workspaceRoot.replace(/\/+$/, '')}/*`];
    case 'sandbox':
      return ['sandbox:session:sess_*', 'sandbox:session:audit_*', 'sandbox:session:advchain_*'];
    case 'governance':
      return ['governance:session:sess_*'];
    case 'intel':
      return ['intel:advisory:osv'];
    case 'monitoring':
      return ['monitoring:target:inc_*', 'monitoring:cluster:anom_*'];
    case 'containment':
      return ['containment:target:inc_*'];
    case 'redteam':
      return ['redteam:campaign:camp_*'];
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

const EFFECT_STRICTNESS = { allow: 0, require_approval: 1, deny: 2 } as const;
const STALE_WORKSPACE_GRANT_RE = /^workspace:\/[^*]+\/\*$/;

function isStaleWorkspaceGrant(
  profile: CoreWorkerProfile,
  grant: CapabilityGrantRecord,
  workspaceRoot: string,
): boolean {
  if (grant.revokedAt || grant.effect === 'deny') return false;
  if (!grant.actionScope.startsWith('workspace:') || !STALE_WORKSPACE_GRANT_RE.test(grant.resourceScope)) {
    return false;
  }
  const template = profile.capabilities.find(
    (capability) => capability.actionScope === grant.actionScope && capability.effect !== 'deny',
  );
  if (!template || EFFECT_STRICTNESS[grant.effect] < EFFECT_STRICTNESS[template.effect]) {
    return false;
  }
  const expectedScopes = resourceScopesFor(template.actionScope, workspaceRoot);
  return !expectedScopes.includes(grant.resourceScope);
}

/**
 * A pre-existing worker is only trusted as a core role if its live grants are no broader than
 * the profile: every allow/require_approval grant must be one the profile issues — same action
 * (no wildcards), same resource scope (modulo stale host/container worktreesRoot grants healed
 * below), and an effect at least as strict. Anyone can create a worker titled "Red Team Operator";
 * matching the title alone would let it carry extra powers into the pipeline. Extra deny grants
 * only narrow the worker and are fine.
 */
/**
 * Action scopes the product no longer issues (design §14.7 removed the invariant operationalizer).
 * Workers seeded before the removal still hold them; they are revoked on the next ensureCoreWorker.
 */
export const RETIRED_ACTION_SCOPES: ReadonlySet<string> = new Set(['redteam:invariant:operationalize']);

function assertGrantsWithinProfile(
  profile: CoreWorkerProfile,
  grants: readonly CapabilityGrantRecord[],
  workspaceRoot: string,
): void {
  for (const grant of grants) {
    if (grant.revokedAt || grant.effect === 'deny') continue;
    if (isStaleWorkspaceGrant(profile, grant, workspaceRoot)) continue;
    const template = profile.capabilities.find(
      (capability) => capability.actionScope === grant.actionScope && capability.effect !== 'deny',
    );
    const expectedScopes = template ? resourceScopesFor(template.actionScope, workspaceRoot) : [];
    if (
      !template ||
      !expectedScopes.includes(grant.resourceScope) ||
      EFFECT_STRICTNESS[grant.effect] < EFFECT_STRICTNESS[template.effect]
    ) {
      throw new ConflictError(
        `Existing worker '${profile.roleTitle}' holds grant ${grant.effect} ${grant.actionScope} on ` +
          `${grant.resourceScope}, which its core profile does not issue; retire it so a clean core worker is seeded`,
      );
    }
  }
}

function profileGrants(profile: CoreWorkerProfile, workspaceRoot: string) {
  return profile.capabilities.flatMap((capability) =>
    resourceScopesFor(capability.actionScope, workspaceRoot).map((resourceScope) => ({
      effect: capability.effect,
      actionScope: capability.actionScope,
      resourceScope,
      conditions: {},
    })),
  );
}

/** Serialises ensureCoreWorker per (org, role) so concurrent pipelines cannot seed duplicates. */
const seedLocks = new Map<string, Promise<unknown>>();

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
  const key = `${ctx.orgId}:${slug}`;
  const previous = seedLocks.get(key) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(() => ensureCoreWorkerUnlocked(workers, ctx, slug, accountableHumanId, scopes));
  seedLocks.set(key, run);
  try {
    return await run;
  } finally {
    if (seedLocks.get(key) === run) seedLocks.delete(key);
  }
}

async function ensureCoreWorkerUnlocked(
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
    let detail = await workers.getWorkerDetail(ctx, existing.id);
    // A capability the product removed is revoked, not treated as an over-privileged lookalike.
    const retired = detail.grants.filter((grant) => !grant.revokedAt && RETIRED_ACTION_SCOPES.has(grant.actionScope));
    for (const grant of retired) await workers.revokeCapability(ctx, existing.id, grant.id);
    if (retired.length > 0) detail = await workers.getWorkerDetail(ctx, existing.id);
    assertGrantsWithinProfile(profile, detail.grants, scopes.workspaceRoot);

    const staleWorkspaceGrants = detail.grants.filter((grant) =>
      isStaleWorkspaceGrant(profile, grant, scopes.workspaceRoot),
    );
    for (const stale of staleWorkspaceGrants) {
      await workers.revokeCapability(ctx, existing.id, stale.id);
    }
    const effectiveGrants =
      staleWorkspaceGrants.length > 0
        ? (await workers.getWorkerDetail(ctx, existing.id)).grants
        : detail.grants;

    // A worker seeded before its profile gained a scope (e.g. `monitoring:cluster:anom_*`) or
    // migrated from a different host/container `worktreesRoot` is topped up to the current profile.
    // A grant a human explicitly revoked on the CURRENT resourceScope, or tightened to deny, is never re-issued.
    const missing = profileGrants(profile, scopes.workspaceRoot).filter(
      (grant) =>
        !effectiveGrants.some(
          (held) => held.actionScope === grant.actionScope && held.resourceScope === grant.resourceScope,
        ),
    );
    if (missing.length > 0) await workers.grantCapabilities(ctx, existing.id, { grants: missing });
    record = existing;
  } else {
    const created = await workers.createWorker(ctx, {
      displayName: profile.displayName,
      roleTitle: profile.roleTitle,
      department: profile.department,
      summary: profile.summary,
      accentColor: profile.accentColor,
      accountableHumanId,
      runtimeBindingRef: encodeRuntimeBindingRef({ skillPacks: profile.skillPacks }),
      initialJd: profile.jd,
      initialGrants: profileGrants(profile, scopes.workspaceRoot),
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

/**
 * The fixed response team (spec v6.0 §4.1). Users never create agents; every org gets exactly
 * these roles. `security-gatekeeper` stays because the Luồng B audit DAG still runs it.
 */
export const RESPONSE_TEAM_SLUGS: readonly CoreWorkerSlug[] = CORE_WORKER_PROFILES.map(
  (profile) => profile.slug,
);

export interface ResponseTeamProvisioning {
  team: WorkerRecord[];
  /** Roles that could not be seeded (e.g. suspended, or an over-privileged lookalike worker). */
  failures: { slug: CoreWorkerSlug; error: unknown }[];
}

/**
 * Seeds the whole response team for an org. Idempotent (see ensureCoreWorker). Each role is
 * seeded independently: a ConflictError on one slug (suspended core worker, custom worker with a
 * core title and extra grants) is collected in `failures` and never stops the remaining roles.
 * A suspended core worker stays suspended; it is never reseeded.
 */
export async function provisionResponseTeam(
  workers: WorkerService,
  ctx: RequestContext,
  accountableHumanId: string,
  scopes: CoreWorkerScopes,
): Promise<ResponseTeamProvisioning> {
  const team: WorkerRecord[] = [];
  const failures: ResponseTeamProvisioning['failures'] = [];
  for (const slug of RESPONSE_TEAM_SLUGS) {
    try {
      team.push(await ensureCoreWorker(workers, ctx, slug, accountableHumanId, scopes));
    } catch (error) {
      failures.push({ slug, error });
    }
  }
  return { team, failures };
}

/**
 * Self-healing entry point for orgs that missed the on-create hook (pre-P1.5 databases, transient
 * hook errors). Cheap path: when every core roleTitle already has an active or suspended worker,
 * nothing is touched. Otherwise the missing roles are seeded via provisionResponseTeam.
 */
export async function ensureResponseTeam(
  workers: WorkerService,
  ctx: RequestContext,
  accountableHumanId: string,
  scopes: CoreWorkerScopes,
): Promise<ResponseTeamProvisioning | null> {
  const present = new Set(
    (await workers.listWorkers(ctx))
      .filter((worker) => worker.lifecycleState === 'active' || worker.lifecycleState === 'suspended')
      .map((worker) => worker.roleTitle),
  );
  if (CORE_WORKER_PROFILES.every((profile) => present.has(profile.roleTitle))) return null;
  return provisionResponseTeam(workers, ctx, accountableHumanId, scopes);
}
