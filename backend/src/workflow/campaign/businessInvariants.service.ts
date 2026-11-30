import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { RequestContext } from '../../core/context';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import type { BusinessInvariant } from '../../contracts/campaign';
import type { ImpactCheckSpec, VariantScenario } from '../../contracts/incident';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import type { Clock } from '../../core/security/ports';
import type { BusinessInvariantsRepository } from './businessInvariants.repository';
import { operationalizeTargetInvariant, type TargetCampaignDeps } from './targetCampaign';

export interface InvariantWorkspace {
  appRoot: string;
  cleanup(): void;
}

export interface BusinessInvariantView extends BusinessInvariant {
  /** §7.2 step 4: what the engineer reviews, in plain language; null until a check is frozen. */
  frozenCheckSummary: string | null;
  operationalizing: boolean;
  /** Why the last operationalization attempt did not freeze a check (in-memory, this process only). */
  lastOperationalizeError: string | null;
}

export interface BusinessInvariantsService {
  list(ctx: RequestContext, targetId: string): Promise<BusinessInvariantView[]>;
  declare(ctx: RequestContext, targetId: string, statement: string): Promise<BusinessInvariantView>;
  /** Starts the invariant-operationalizer in the background; poll `list` for the result. */
  operationalize(ctx: RequestContext, invariantId: string): Promise<BusinessInvariantView>;
  review(ctx: RequestContext, invariantId: string): Promise<BusinessInvariantView>;
  remove(ctx: RequestContext, invariantId: string): Promise<void>;
  /** Reviewed invariants only: what a campaign may use as business-logic oracles. */
  listReviewed(orgId: string, targetId: string): Promise<BusinessInvariant[]>;
  idle(): Promise<void>;
}

export interface BusinessInvariantsServiceDeps {
  repo: BusinessInvariantsRepository;
  targets: SecurityTargetsRepository;
  clock: Clock;
  targetsRoot: string;
  /** Null without a sandbox: operationalize then fails honestly instead of pretending. */
  campaignDeps: TargetCampaignDeps | null;
  prepareWorkspace: (input: { runId: string; targetRoot: string; baseRef: string }) => InvariantWorkspace;
  onError?: (scope: string, summary: string) => void;
}

function describeRequests(scenario: VariantScenario): string {
  return scenario.requests
    .map((request) => {
      const auth = Object.values(request.headers ?? {}).find((value) => value.includes('{{principal:'));
      const as = auth ? ` as ${auth.replace(/.*\{\{principal:([a-z0-9_]+)\}\}.*/, '$1')}` : ' anonymously';
      const copies = (request.concurrency ?? 1) > 1 ? ` ×${request.concurrency} in parallel` : '';
      return `${request.method} ${request.path}${as}${copies}`;
    })
    .join(', then ');
}

function describeSpec(spec: ImpactCheckSpec): string {
  const parts = [
    ...spec.probes.map((probe) => `GET ${probe.path} reads ${probe.jsonPath} ${probe.op} ${JSON.stringify(probe.value)}`),
    ...(spec.responseProbes ?? []).map((probe) => {
      const field = probe.jsonPath ?? (probe.header ? `header ${probe.header}` : 'the response');
      const test = probe.op ? `${field} ${probe.op} ${JSON.stringify(probe.value)}` : `status ${probe.status}`;
      return `response #${probe.requestIndex + 1} has ${test}${probe.minMatches ? ` (in ${probe.minMatches} copies)` : ''}`;
    }),
  ];
  return parts.join(spec.combinator === 'any' ? ' OR ' : ' AND ');
}

export function summarizeFrozenCheck(frozen: NonNullable<BusinessInvariant['frozenCheck']>): string {
  return `Violated when, after ${describeRequests(frozen.scenario)}, ${describeSpec(frozen.spec)}.`;
}

/**
 * Design §7.2: declare (engineer or manifest) → operationalize (agent composes, Arbiter freezes only
 * a discriminating check) → review (engineer approves the plain-language summary). Only reviewed
 * invariants reach a campaign. A re-operationalized check clears the earlier review.
 */
export function createBusinessInvariantsService(deps: BusinessInvariantsServiceDeps): BusinessInvariantsService {
  const inFlight = new Map<string, Promise<void>>();
  const lastError = new Map<string, string>();

  function view(invariant: BusinessInvariant): BusinessInvariantView {
    return {
      ...invariant,
      frozenCheckSummary: invariant.frozenCheck ? summarizeFrozenCheck(invariant.frozenCheck) : null,
      operationalizing: inFlight.has(invariant.id),
      lastOperationalizeError: lastError.get(invariant.id) ?? null,
    };
  }

  async function requireTarget(orgId: string, targetId: string) {
    const target = await deps.targets.getByTargetId(orgId, targetId);
    if (!target) throw new NotFoundError(`Target '${targetId}' not found`);
    return target;
  }

  async function run(ctx: RequestContext, invariant: BusinessInvariant): Promise<void> {
    const campaignDeps = deps.campaignDeps!;
    const target = await requireTarget(ctx.orgId, invariant.targetId);
    const targetRoot = resolveContainedPath(deps.targetsRoot, target.targetId, { mustExist: true, allowRoot: false });
    const workspace = deps.prepareWorkspace({
      runId: `inv-${invariant.id}`,
      targetRoot,
      baseRef: target.manifest.baseBranch,
    });
    try {
      const result = await operationalizeTargetInvariant(campaignDeps, {
        ctx,
        target,
        targetRoot,
        appRoot: workspace.appRoot,
        invariant,
        accountableHumanId: target.ownerPrincipalId,
        sessionId: `inv-${invariant.id}`,
      });
      if (result.accepted) {
        await deps.repo.setFrozenCheck(ctx.orgId, invariant.id, result.frozenCheck, deps.clock.now().toISOString());
        lastError.delete(invariant.id);
      } else {
        lastError.set(invariant.id, `No check frozen after ${result.attempts} attempt(s): ${result.reason}`.slice(0, 500));
      }
    } finally {
      workspace.cleanup();
    }
  }

  return {
    async list(ctx, targetId) {
      const target = await requireTarget(ctx.orgId, targetId);
      const stored = await deps.repo.listByTarget(ctx.orgId, targetId);
      const known = new Set(stored.map((inv) => inv.statement));
      const nowIso = deps.clock.now().toISOString();
      for (const statement of target.manifest.businessInvariants ?? []) {
        if (known.has(statement)) continue;
        stored.push(await deps.repo.create({ orgId: ctx.orgId, targetId, statement, declaredBy: 'manifest', nowIso }));
        known.add(statement);
      }
      return stored.map(view);
    },

    async declare(ctx, targetId, statement) {
      await requireTarget(ctx.orgId, targetId);
      const existing = await deps.repo.listByTarget(ctx.orgId, targetId);
      if (existing.some((inv) => inv.statement === statement)) {
        throw new ConflictError('This invariant is already declared for the target');
      }
      return view(
        await deps.repo.create({ orgId: ctx.orgId, targetId, statement, declaredBy: ctx.actorId, nowIso: deps.clock.now().toISOString() }),
      );
    },

    async operationalize(ctx, invariantId) {
      const invariant = await deps.repo.get(ctx.orgId, invariantId);
      if (!deps.campaignDeps) throw new ValidationError('No sandbox is configured; an invariant check cannot be operationalized');
      if (inFlight.has(invariantId)) throw new ConflictError('This invariant is already being operationalized');
      lastError.delete(invariantId);
      const pending = run(ctx, invariant)
        .catch((error: unknown) => {
          const summary = error instanceof Error ? `${error.name}: ${error.message}` : 'Operationalization failed';
          lastError.set(invariantId, summary.slice(0, 500));
          deps.onError?.('invariant.operationalize', summary.slice(0, 500));
        })
        .finally(() => inFlight.delete(invariantId));
      inFlight.set(invariantId, pending);
      return view(invariant);
    },

    async review(ctx, invariantId) {
      const invariant = await deps.repo.get(ctx.orgId, invariantId);
      if (!invariant.frozenCheck) throw new ValidationError('There is no frozen check to review yet');
      if (inFlight.has(invariantId)) throw new ConflictError('Wait for the running operationalization to finish');
      return view(await deps.repo.markReviewed(ctx.orgId, invariantId, ctx.actorId, deps.clock.now().toISOString()));
    },

    async remove(ctx, invariantId) {
      if (inFlight.has(invariantId)) throw new ConflictError('Wait for the running operationalization to finish');
      const invariant = await deps.repo.get(ctx.orgId, invariantId);
      // `list` would re-seed it on the next call; the manifest is the source of truth for these.
      if (invariant.declaredBy === 'manifest') throw new ValidationError('Remove this invariant from antflow.target.json and resync the target');
      await deps.repo.remove(ctx.orgId, invariantId);
    },

    async listReviewed(orgId, targetId) {
      const all = await deps.repo.listByTarget(orgId, targetId);
      return all.filter((inv) => inv.frozenCheck !== null && inv.reviewedBy !== null);
    },

    async idle() {
      await Promise.all([...inFlight.values()]);
    },
  };
}
