import type { ReasoningEffort } from '../../contracts/reasoningEffort';
import type { AsyncSemaphore } from '../../core/queue/asyncSemaphore';
import { openSystemInstance, type SystemInstance } from '../../workforce/harness/campaign/systemInstance';
import { dispatchByService } from '../../workforce/harness/campaign/systemTools';
import { deriveSystemAliases, type SystemAliasPlan } from '../../engine/sandbox/systemNetwork';
import type { EntryExposure, SystemDescriptor } from '../../contracts/system';
import { systemPathsFrom, routeToSingleMember } from './systemScope';
import { systemIdFor } from '../../platform/systems/systemDerivation';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ValidationError } from '../../core/errors';
import type { RequestContext } from '../../core/context';
import type { Clock } from '../../core/security/ports';
import type { VaultCrypto } from '../../core/security';
import type { AuditRepository } from '../../core/auditRepository';
import type { AuditHypothesis, FrozenImpactOracle, VariantScenario } from '../../contracts/incident';
import type { BusinessInvariant, CampaignKind, FindingCandidate } from '../../contracts/campaign';
import { variantScenarioSchema } from '../../contracts/incident';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { buildSecurityCodeGraph, type FleetKnowledgeGraph, type SecurityCodeGraph } from '../../engine/code-graph';
import type { SecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../engine/sandbox/dockerSandbox';
import { bindSandboxToTargetBuilder, type TargetSandboxImageBuilder } from '../../engine/sandbox/targetImageBuilder';
import type { CostTelemetry } from '../../integrations/llm/costRecorder';
import { CampaignUsageLedger } from './campaignUsage';
import type { WorkerModelResolver } from '../../integrations/llm/modelRegistry';
import type { FleetGraphService } from '../../platform/fleet/fleetGraph.service';
import {
  decryptTargetDotEnv,
  parseDotEnvText,
  withMaterializedSystemEnvFiles,
  withMaterializedTargetEnvFile,
} from '../../platform/targets/targetEnvVault';
import type { SecurityTargetRecord, SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import type { CapabilityGrantRepository } from '../../platform/workers/capabilityGrant.repository';
import { ensureCoreWorker } from '../../platform/workers/coreWorkers';
import type { WorkerService } from '../../platform/workers/workers.service';
import { CORE_WORKER_PROFILES } from '../../workforce/registry';
import { createSecurityTools, type SandboxHttpProber } from '../../workforce/harness/tools';
import type { CampaignBlackboardRepository } from '../../workforce/harness/campaign/campaignBlackboard';
import { loadAllAgentDefinitions } from '../../workforce/harness/definitions/agents';
import { loadAllPlaybookDefinitions } from '../../workforce/harness/definitions/playbooks';
import type { CampaignRepository } from '../../workforce/harness/campaign/campaign.repository';
import type { BusinessInvariantsRepository } from './businessInvariants.repository';
import { skillOverrideResolver, type SkillVersionsRepository } from '../../workforce/skills/skillVersions.repository';
import {
  runRedCampaign,
  type CampaignAgentOwner,
  type RedCampaignResult,
  type RunRedCampaignDeps,
  type RunRedCampaignInput,
} from '../../workforce/harness/campaign/campaignRunner';
import {
  createPrincipalAwareRedactor,
  ownerPlaceholderHeaders,
  PrincipalRegistry,
  resolveTestPrincipals,
} from '../../workforce/harness/principals';
import type { PrincipalRecipe } from '../../contracts/principalRecipe';
import type { RegisterPrincipalRecipeInput, RegisterPrincipalReport } from '../../workforce/harness/campaign/campaignTools';
import { assertAgentToolsGranted, runAgent } from '../../workforce/harness/agentRuntime';
import { singlePhaseFsm } from '../../workforce/harness/engagement/engagementAgent';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../engine/guardrails/dataBoundary';
import { operationalizeInvariant } from '../../workforce/roles/arbiter/invariants';
import { probeSandboxHttp, type ScenarioRuntime } from '../../workforce/roles/arbiter/arbiter';
import type { CampaignAgentRunRepository, NewCampaignAgentRun } from '../../workforce/harness/campaign/campaignAgentRuns.repository';
import { runDifferentialOracle, type DifferentialOracleResult } from '../../workforce/roles/arbiter/differentialOracle';

/** Everything a red-team campaign against one registered target needs. Shared by Flow A/B/C. */
export interface TargetCampaignDeps {
  workers: WorkerService;
  targets: SecurityTargetsRepository;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  resolveWorkerModel: WorkerModelResolver;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  sandbox: SandboxExecutor;
  targetImageBuilder?: TargetSandboxImageBuilder;
  vaultCrypto?: VaultCrypto;
  targetsRoot: string;
  /** Root of per-finding worktrees; core workers' workspace grants are limited to it. */
  worktreesRoot: string;
  costRecorder?: CostTelemetry;
  fleetGraphService?: Pick<FleetGraphService, 'getFleetGraph'>;
  fleetGraphProvider?: (orgId: string) => Promise<FleetKnowledgeGraph> | FleetKnowledgeGraph;
  campaigns: CampaignRepository;
  blackboard: CampaignBlackboardRepository;
  /** Every agent run, persisted when it ends (cost + agent tree survive a failed campaign). */
  agentRuns?: Pick<CampaignAgentRunRepository, 'record'>;
  /** `ANTFLOW_CAMPAIGN_STEP_BUDGET`; the repository default applies when absent. */
  campaignStepBudget?: number;
  /**
   * `ANTFLOW_MAX_CONCURRENT_CAMPAIGNS` slots, shared by every caller (audits, advisory chain,
   * pipeline). A campaign waits for a slot before it builds its graph or boots a sandbox.
   */
  campaignSlots?: AsyncSemaphore;
  /** Engineer-reviewed invariants are appended to the campaign brief (design §7.2). */
  businessInvariants?: Pick<BusinessInvariantsRepository, 'listByTarget'>;
  /** Org-approved skill versions served by `load_skill` (design §10.2). */
  skillVersions?: Pick<SkillVersionsRepository, 'latestApproved'>;
  /** Self-improvement trigger 1 (design §10.2): called once per campaign with its confirmed candidates. */
  onCandidatesConfirmed?: (ctx: RequestContext, targetId: string, accountableHumanId: string, confirmed: FindingCandidate[]) => void;
}

async function briefWithReviewedInvariants(deps: TargetCampaignDeps, orgId: string, targetId: string, brief: string): Promise<string> {
  if (!deps.businessInvariants) return brief;
  const reviewed = (await deps.businessInvariants.listByTarget(orgId, targetId)).filter(
    (inv) => inv.frozenCheck !== null && inv.reviewedBy !== null,
  );
  if (reviewed.length === 0) return brief;
  return [
    brief,
    'Engineer-reviewed business invariants for this target (each already has a frozen, Arbiter-verified check; a request sequence that breaks one is a business-logic finding worth hunting):',
    encodeUntrustedData(
      'business_invariants',
      reviewed.map((inv) => ({ id: inv.id, statement: inv.statement })),
    ),
  ].join('\n');
}

export interface CampaignRuntimeScope {
  target: SecurityTargetRecord;
  targetRoot: string;
  /** The target inside the campaign's worktree: what agents read and the sandbox boots. */
  appRoot: string;
  /** LLM tokens and sandbox time are billed to this incident when one exists (Flow A/C). */
  billingIncidentId?: string;
  /**
   * Caller-owned ledger (audits: no incident exists yet). When given, the caller bills it; otherwise
   * the campaign's own ledger is billed to `billingIncidentId` once the run ends, even on failure.
   */
  usage?: CampaignUsageLedger;
  /** Principal recipes registered by the campaign that found the candidate being re-confirmed. */
  principalRecipes?: readonly PrincipalRecipe[];
  /**
   * Design §14.6: the system under test. Absent = a system of one (`target`). The first member is
   * the entry member and must be `target`.
   */
  system?: CampaignSystemScope;
}

/** One member of the system, checked out at the campaign's frozen commit. */
export interface SystemMemberScope {
  target: SecurityTargetRecord;
  targetRoot: string;
  appRoot: string;
  commitSha: string | null;
  exposure: EntryExposure;
}

export interface CampaignSystemScope {
  descriptor: SystemDescriptor;
  members: SystemMemberScope[];
}

interface MemberRuntime {
  scope: SystemMemberScope;
  runtime: ScenarioRuntime;
  /** The member's own env only (§14.11 invariant 3); never logged, never sent to an agent. */
  envMap: Readonly<Record<string, string>>;
  redSandbox: SandboxExecutor;
  arbiterSandbox: SandboxExecutor;
}

interface CampaignRuntime {
  principals: PrincipalRegistry;
  redactor: SecretRedactor;
  /** Entry member's runtime, sandboxes and env. */
  runtime: ScenarioRuntime;
  redSandbox: SandboxExecutor;
  arbiterSandbox: SandboxExecutor;
  envMap: Readonly<Record<string, string>>;
  usage: CampaignUsageLedger;
  /** Every member by targetId, entry first. */
  members: ReadonlyMap<string, MemberRuntime>;
}

function systemMembersOf(scope: CampaignRuntimeScope): SystemMemberScope[] {
  const members = scope.system?.members ?? [
    { target: scope.target, targetRoot: scope.targetRoot, appRoot: scope.appRoot, commitSha: null, exposure: 'public' as const },
  ];
  if (members.length === 0 || members[0]!.target.targetId !== scope.target.targetId) {
    throw new ValidationError('The entry member of a system campaign must be its target');
  }
  return members;
}

/**
 * Materializes the target's env (vaulted or on disk), resolves the declared test principals from
 * it and builds the redactor that keeps their credentials out of every prompt, tool result and
 * stored event. The callback never outlives the materialized env file.
 */
async function withCampaignRuntime<T>(
  deps: TargetCampaignDeps,
  ctx: RequestContext,
  scope: CampaignRuntimeScope,
  run: (runtime: CampaignRuntime) => Promise<T>,
): Promise<T> {
  const members = systemMembersOf(scope);
  const usage = scope.usage ?? new CampaignUsageLedger();

  const build = async (envs: ReadonlyMap<string, { envFilePath: string | undefined; env: Readonly<Record<string, string>> }>) => {
    const runtimes = new Map<string, MemberRuntime>();
    for (const member of members) {
      const { manifest } = member.target;
      const env = envs.get(member.target.targetId) ?? { envFilePath: undefined, env: {} };
      const sandbox = bindSandboxToTargetBuilder(deps.sandbox, deps.targetImageBuilder, manifest, member.targetRoot);
      runtimes.set(member.target.targetId, {
        scope: member,
        runtime: { startCommand: manifest.runtime.startCommand, healthUrl: manifest.runtime.healthUrl, envFilePath: env.envFilePath },
        envMap: env.env,
        redSandbox: usage.wrapSandbox(sandbox, 'red-team-verifier'),
        arbiterSandbox: usage.wrapSandbox(sandbox, 'arbiter'),
      });
    }
    const entry = runtimes.get(members[0]!.target.targetId)!;
    // §14.6: a recipe with `service` reads only that member's env; without it, the entry member's.
    const serviceEnvs = Object.fromEntries([...runtimes].map(([id, m]) => [id, m.envMap]));
    const principals = new PrincipalRegistry(
      resolveTestPrincipals(entry.scope.target.manifest, entry.envMap),
      entry.envMap,
      () => deps.clock.now(),
      serviceEnvs,
    );
    // Recipes registered by an earlier campaign (an incident re-confirming its candidate).
    for (const recipe of scope.principalRecipes ?? []) principals.register(recipe);
    // §14.11 invariant 3: org secrets already cover every member's `.env` and system overlay.
    const orgSecrets = deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : [];
    return run({
      principals,
      redactor: createPrincipalAwareRedactor(orgSecrets, principals),
      runtime: entry.runtime,
      redSandbox: entry.redSandbox,
      arbiterSandbox: entry.arbiterSandbox,
      envMap: entry.envMap,
      usage,
      members: runtimes,
    });
  };

  try {
    if (members.length === 1) {
      const { target } = scope;
      return await withMaterializedTargetEnvFile(
        {
          orgId: ctx.orgId,
          targetId: target.targetId,
          targetRoot: scope.targetRoot,
          fallbackEnvFile: target.manifest.runtime.envFile,
          worktreesRoot: deps.worktreesRoot,
          targetsRepo: deps.targets,
          vaultCrypto: deps.vaultCrypto,
        },
        async (envFilePath) => {
          const env = envFilePath ? parseDotEnvText(readFileSync(envFilePath, 'utf-8')).envMap : {};
          return build(new Map([[target.targetId, { envFilePath, env }]]));
        },
      );
    }
    // §14.2 D2: inside a system each member runs with its own `.env` + system overlay.
    return await withMaterializedSystemEnvFiles(
      {
        orgId: ctx.orgId,
        targetIds: members.map((m) => m.target.targetId),
        worktreesRoot: deps.worktreesRoot,
        targetsRepo: deps.targets,
        vaultCrypto: deps.vaultCrypto,
        fallbacks: Object.fromEntries(
          members.map((m) => [m.target.targetId, { targetRoot: m.targetRoot, envFile: m.target.manifest.runtime.envFile }]),
        ),
      },
      build,
    );
  } finally {
    if (!scope.usage && scope.billingIncidentId) await usage.billTo(deps.costRecorder, ctx, [scope.billingIncidentId]);
  }
}

async function confirmWithArbiter(
  deps: TargetCampaignDeps,
  rt: CampaignRuntime,
  findingKey: string,
  candidate: FindingCandidate,
): Promise<DifferentialOracleResult> {
  // Until the LLM judge (§14.7) boots whole systems, the Arbiter confirms on the candidate's entry
  // member alone; a scenario that needs another member is refused with that reason, not guessed.
  const entryId = [...rt.members.keys()][0]!;
  const member = rt.members.get(candidate.entryService ?? entryId);
  if (!member) {
    return { accepted: false, reason: `'${candidate.entryService}' is not a member of this campaign's system`, controlResults: [] };
  }
  const memberId = member.scope.target.targetId;
  const resolveForMember = (scenario: VariantScenario): VariantScenario => {
    const resolved = rt.principals.resolveScenario(scenario);
    return {
      ...resolved,
      requests: routeToSingleMember(resolved.requests, memberId),
      ...(resolved.setup ? { setup: routeToSingleMember(resolved.setup, memberId) } : {}),
    };
  };
  // Controls are derived on the placeholder form; every run then acquires its own credentials.
  return runDifferentialOracle({
    findingId: findingKey,
    spec: candidate.oracle,
    exploit: candidate.exploit,
    controls: candidate.controls,
    runtime: member.runtime,
    sandbox: member.arbiterSandbox,
    worktreePath: member.scope.appRoot,
    controlContext: candidate.ownerPrincipal ? { ownerAuthHeaders: ownerPlaceholderHeaders(candidate.exploit, candidate.ownerPrincipal) } : {},
    resolveScenario: resolveForMember,
    redactor: rt.redactor,
    nowIso: deps.clock.now().toISOString(),
  });
}

const VERIFY_BODY_PREVIEW = 300;

/**
 * register_principal_recipe: the harness itself proves a recipe works before any agent may use
 * it — the verify request must get a 2xx with the credential and must not without it.
 */
async function registerPrincipalWithProbe(
  deps: TargetCampaignDeps,
  ctx: RequestContext,
  rt: CampaignRuntime,
  prober: SandboxHttpProber,
  agentName: string,
  campaignId: string,
  input: RegisterPrincipalRecipeInput,
): Promise<RegisterPrincipalReport> {
  const { recipe, verify } = input;
  const placeholder = `{{principal:${recipe.name}}}`;
  const previous = rt.principals.get(recipe.name);
  rt.principals.register(recipe);
  try {
    const carrier = Object.keys(recipe.headers)[0]!;
    // The verify request goes to the member the identity belongs to (§14.6).
    const result = await prober({
      service: recipe.service ?? [...rt.members.keys()][0]!,
      requests: [
        { ...verify, headers: { [carrier]: placeholder } },
        { ...verify },
      ],
    });
    const statusOf = (index: number) => result.responses.find((r) => r.index === index)?.status ?? null;
    const authenticatedStatus = statusOf(0);
    const anonymousStatus = statusOf(1);
    const is2xx = (status: number | null) => status !== null && status >= 200 && status < 300;
    const report = {
      placeholder,
      setup: result.setup ?? [],
      verify: {
        authenticatedStatus,
        anonymousStatus,
        authenticatedBodyPreview: rt.principals.mask(result.responses.find((r) => r.index === 0)?.bodyPreview ?? '').slice(0, VERIFY_BODY_PREVIEW),
      },
    };
    let reason: string | undefined;
    if (!is2xx(authenticatedStatus)) {
      reason = `verify got ${String(authenticatedStatus)} with the credential; check each setup step's status and extracted variables`;
    } else if (is2xx(anonymousStatus)) {
      reason = 'verify also succeeds without the credential, so it proves nothing; pick a request that requires authentication';
    }
    if (reason) {
      rt.principals.restore(recipe.name, previous);
      return { registered: false, reason, ...report };
    }
    await deps.blackboard.registerPrincipalRecipe(ctx, { campaignId, authorAgent: agentName, recipe });
    return { registered: true, ...report };
  } catch (error) {
    rt.principals.restore(recipe.name, previous);
    throw error;
  }
}

export interface RunTargetCampaignInput extends CampaignRuntimeScope {
  ctx: RequestContext;
  kind: CampaignKind;
  findingKey: string;
  accountableHumanId: string;
  sessionId: string;
  brief: string;
  incidentPaths?: RunRedCampaignInput['incidentPaths'];
  onAgentTrace?: RunRedCampaignDeps['onAgentTrace'];
}

export interface ConfirmedTargetFinding {
  candidate: FindingCandidate;
  oracle: FrozenImpactOracle;
  /** The exploit with real principal headers, as the Arbiter ran it (kept server-side only). */
  exploit: VariantScenario;
}

export interface TargetCampaignResult extends Omit<RedCampaignResult, 'confirmed'> {
  confirmed: ConfirmedTargetFinding[];
  /** The entry member's graph. */
  codeGraph: SecurityCodeGraph;
  /** Every member's graph by targetId (a candidate is grounded in its entry member's). */
  memberGraphs: ReadonlyMap<string, SecurityCodeGraph>;
}

let cachedDefinitions: Pick<RunRedCampaignDeps, 'agents' | 'playbooks'> | null = null;

/** Agent and playbook files are validated once; an invalid file fails at wiring time, not mid-incident. */
export function loadCampaignDefinitions(): Pick<RunRedCampaignDeps, 'agents' | 'playbooks'> {
  cachedDefinitions ??= {
    agents: loadAllAgentDefinitions(),
    playbooks: loadAllPlaybookDefinitions(),
  };
  return cachedDefinitions;
}

/**
 * One red-team campaign against one target worktree: red-lead and playbook agents on a shared
 * blackboard, every candidate judged by the Arbiter's differential oracle on fresh instances.
 */
export async function buildCampaignCodeGraph(
  deps: TargetCampaignDeps,
  ctx: RequestContext,
  scope: Pick<CampaignRuntimeScope, 'target' | 'appRoot'>,
): Promise<SecurityCodeGraph> {
  const { target } = scope;
  const { manifest } = target;
  const encryptedEnv = deps.vaultCrypto ? await deps.targets.getEncryptedEnv(ctx.orgId, target.targetId) : null;
  const vaultedEnv = deps.vaultCrypto ? decryptTargetDotEnv(deps.vaultCrypto, encryptedEnv) : null;
  return buildSecurityCodeGraph({
    workspaceRoot: scope.appRoot,
    targetId: target.targetId,
    auditScope: 'full_service',
    ...(manifest.sourceRoots ? { sourceRoots: manifest.sourceRoots } : {}),
    envFile: manifest.runtime.envFile,
    ...(vaultedEnv ? { envOverrides: vaultedEnv.envMap } : {}),
  });
}

/** Core worker behind an agent's `owner_worker`, with its effective grants and its model at the agent's `effort`; cached per role and effort. */
export function createOwnerResolver(
  deps: TargetCampaignDeps,
  ctx: RequestContext,
  accountableHumanId: string,
): (ownerWorker: string, effort: ReasoningEffort) => Promise<CampaignAgentOwner> {
  const owners = new Map<string, Promise<CampaignAgentOwner>>();
  return (ownerWorker, effort) => {
    const key = `${ownerWorker}:${effort}`;
    const cached = owners.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const profile = CORE_WORKER_PROFILES.find((p) => p.roleTitle === ownerWorker);
      if (!profile) throw new ValidationError(`Agent owner '${ownerWorker}' is not a core worker role`);
      const worker = await ensureCoreWorker(deps.workers, ctx, profile.slug, accountableHumanId, {
        workspaceRoot: deps.worktreesRoot,
      });
      const grants = await deps.capabilityGrantRepository.listEffectiveByWorker(ctx.orgId, worker.id, deps.clock.now().toISOString());
      const resolved = await deps.resolveWorkerModel(ctx.orgId, worker.runtimeBindingRef, effort);
      return {
        workerId: worker.id,
        grants,
        model: resolved.model,
        modelId: resolved.modelId,
        callSettings: resolved.callSettings,
      };
    })();
    owners.set(key, pending);
    return pending;
  };
}

export async function runTargetCampaign(deps: TargetCampaignDeps, input: RunTargetCampaignInput): Promise<TargetCampaignResult> {
  if (!deps.campaignSlots) return runTargetCampaignInSlot(deps, input);
  const release = await deps.campaignSlots.acquire();
  try {
    return await runTargetCampaignInSlot(deps, input);
  } finally {
    release();
  }
}

async function runTargetCampaignInSlot(deps: TargetCampaignDeps, input: RunTargetCampaignInput): Promise<TargetCampaignResult> {
  const { ctx, target } = input;
  const definitions = loadCampaignDefinitions();
  const members = systemMembersOf(input);
  const multi = members.length > 1;
  const memberGraphs = new Map<string, SecurityCodeGraph>();
  for (const member of members) memberGraphs.set(member.target.targetId, await buildCampaignCodeGraph(deps, ctx, member));
  const codeGraph = memberGraphs.get(target.targetId)!;
  const fleetGraphProvider = deps.fleetGraphProvider
    ? () => deps.fleetGraphProvider!(ctx.orgId)
    : deps.fleetGraphService
      ? async () => (await deps.fleetGraphService!.getFleetGraph(ctx.orgId)).fleet
      : undefined;
  const memberIds = members.map((m) => m.target.targetId);
  const systemPaths = multi && fleetGraphProvider ? systemPathsFrom(await fleetGraphProvider(), memberIds) : [];

  return withCampaignRuntime(deps, ctx, input, async (rt) => {
    // §14.4: aliases are derived once from member env + fleet links; unresolved hosts are reported
    // on the blackboard, never guessed.
    const aliases: SystemAliasPlan = deriveSystemAliases(
      [...rt.members.values()].map((m) => ({ targetId: m.scope.target.targetId, env: m.envMap })),
      (input.system?.descriptor.links ?? []).map((l) => ({ producerTargetId: l.producerTargetId, consumerTargetId: l.consumerTargetId })),
    );
    // Design §3.2 / §14.4: hunters probe one long-lived system instance per campaign (every member
    // on one internal network, opened on the first probe); the Arbiter confirms on fresh instances.
    let exploration: Promise<SystemInstance | Error> | undefined;
    const explorationInstance = () =>
      (exploration ??= rt.redSandbox.startService && rt.redSandbox.createSystemNetwork
        ? openSystemInstance({
            sandbox: rt.redSandbox,
            members: [...rt.members.values()].map((m) => ({
              targetId: m.scope.target.targetId,
              appRoot: m.scope.appRoot,
              runtime: m.runtime,
              sandbox: m.redSandbox,
            })),
            aliases,
            redactor: rt.redactor,
            scratchRoot: path.join(deps.worktreesRoot, '.exploration'),
          }).catch((error: unknown) => {
            const reason = rt.redactor.redact(error instanceof Error ? error.message : String(error));
            process.emitWarning(`System instance unavailable: ${reason}`, { type: 'AntflowCampaign' });
            return new Error(reason);
          })
        : Promise.resolve(new Error('this sandbox cannot run a long-lived system instance')));
    const httpProber: SandboxHttpProber = async ({ requests, service }) => {
      if (service !== undefined && !rt.members.has(service)) {
        throw new ValidationError(`'${service}' is not a member of this system (members: ${memberIds.join(', ')})`);
      }
      if (service === undefined && multi) {
        throw new ValidationError(`This system has several services; pass \`service\` (one of: ${memberIds.join(', ')})`);
      }
      const entryService = service ?? target.targetId;
      // Recipe credentials are re-acquired before every probe; on the exploration instance the
      // account may already exist, which recipes are written to tolerate.
      const resolved = rt.principals.resolveRequests(requests);
      for (const request of [...resolved.setup, ...resolved.requests]) {
        if (request.service !== undefined && !rt.members.has(request.service)) {
          throw new ValidationError(`'${request.service}' is not a member of this system (members: ${memberIds.join(', ')})`);
        }
      }
      const instance = await explorationInstance();
      const setup = resolved.setup.length > 0 ? resolved.setup : undefined;
      let result;
      if (!(instance instanceof Error)) {
        result = await instance.probe(entryService, resolved.requests, setup);
      } else if (!multi) {
        // Single target without a long-lived instance: one fresh boot per probe, as before.
        const only = routeToSingleMember(resolved.requests, target.targetId);
        const onlySetup = setup ? routeToSingleMember(setup, target.targetId) : undefined;
        result = await probeSandboxHttp(
          rt.redSandbox,
          input.appRoot,
          { requests: only, ...(onlySetup ? { setup: onlySetup } : {}), runtime: rt.runtime },
          { redactor: rt.redactor },
        );
      } else {
        throw new ValidationError(`The system instance is unavailable: ${instance.message}`);
      }
      return rt.principals.mask(rt.redactor.redactObject(result));
    };
    try {
      const resolveOwner = createOwnerResolver(deps, ctx, input.accountableHumanId);
      const toolsFor = (workerId: string, member: MemberRuntime) =>
        createSecurityTools({
          orgId: ctx.orgId,
          workerId,
          sessionId: input.sessionId,
          workspaceRoot: member.scope.appRoot,
          codeGraph: memberGraphs.get(member.scope.target.targetId)!,
          capabilityGrantRepository: deps.capabilityGrantRepository,
          auditRepository: deps.auditRepository,
          clock: deps.clock,
          sandboxExecutor: member.redSandbox,
          secretRedactor: rt.redactor,
          sandboxEnvFilePath: member.runtime.envFilePath,
          findingWorktrees: new Map([[input.findingKey, member.scope.appRoot]]),
          httpProber,
          ...(fleetGraphProvider ? { fleetGraphProvider } : {}),
          ...(deps.skillVersions ? { resolveSkillOverride: skillOverrideResolver(deps.skillVersions, ctx.orgId) } : {}),
        });

      const result = await runRedCampaign(
        {
          campaigns: deps.campaigns,
          blackboard: deps.blackboard,
          ...definitions,
          clock: deps.clock,
          resolveOwner,
          securityToolsFor: (workerId) =>
            dispatchByService(
              new Map([...rt.members].map(([id, member]) => [id, toolsFor(workerId, member)])),
              target.targetId,
            ),
          confirmCandidate: (candidate) => confirmWithArbiter(deps, rt, input.findingKey, candidate),
          registerPrincipal: (agentName, campaignId, recipeInput) =>
            registerPrincipalWithProbe(deps, ctx, rt, httpProber, agentName, campaignId, recipeInput),
          ...(deps.skillVersions ? { resolveSkillOverride: skillOverrideResolver(deps.skillVersions, ctx.orgId) } : {}),
          ...(deps.agentRuns
            ? { recordAgentRun: async (run: Omit<NewCampaignAgentRun, 'orgId'>) => void (await deps.agentRuns!.record({ ...run, orgId: ctx.orgId })) }
            : {}),
          onAgentTrace: async (event) => {
            rt.usage.addLlm(event.agent, event.modelId, event.trace.totalInputTokens, event.trace.totalOutputTokens);
            await input.onAgentTrace?.(event);
          },
        },
        {
          ctx,
          targetId: target.targetId,
          kind: input.kind,
          ...(deps.campaignStepBudget ? { budgetStepsMax: deps.campaignStepBudget } : {}),
          accountableHumanId: input.accountableHumanId,
          sessionId: input.sessionId,
          codeGraph,
          principals: rt.principals,
          brief: await briefWithReviewedInvariants(deps, ctx.orgId, target.targetId, input.brief),
          ...(input.incidentPaths ? { incidentPaths: input.incidentPaths } : {}),
          // §14.3: the system and each member's commit are frozen into the campaign at start.
          system: {
            systemId: input.system?.descriptor.systemId ?? systemIdFor([target.targetId]),
            members: members.map((m) => ({
              targetId: m.target.targetId,
              displayName: m.target.displayName.slice(0, 200),
              exposure: m.exposure,
              commitSha: m.commitSha,
              codeGraph: memberGraphs.get(m.target.targetId)!,
            })),
            paths: systemPaths,
            unresolvedHosts: aliases.unresolved,
          },
        },
      );

      // Candidates keep `{{principal:x}}` placeholders; only `exploit` below carries real values.
      if (result.confirmed.length > 0) {
        deps.onCandidatesConfirmed?.(
          ctx,
          target.targetId,
          input.accountableHumanId,
          result.confirmed.map(({ candidate }) => candidate),
        );
      }
      return {
        ...result,
        codeGraph,
        memberGraphs,
        confirmed: result.confirmed.map(({ candidate, oracle }) => ({
          candidate,
          oracle,
          exploit: rt.principals.resolveScenario(candidate.exploit),
        })),
      };
    } finally {
      const instance = exploration ? await exploration : null;
      if (instance && !(instance instanceof Error)) await instance.close();
    }
  });
}

export interface ReconfirmCandidateInput extends CampaignRuntimeScope {
  ctx: RequestContext;
  findingKey: string;
  candidate: FindingCandidate;
}

export type ReconfirmResult =
  { accepted: true; oracle: FrozenImpactOracle; exploit: VariantScenario } | { accepted: false; reason: string };

/**
 * An incident opened for one campaign candidate does not re-run the campaign: the Arbiter replays
 * that candidate's exploit and controls once more on a fresh instance of this incident's worktree.
 */
export async function reconfirmCandidate(deps: TargetCampaignDeps, input: ReconfirmCandidateInput): Promise<ReconfirmResult> {
  const principalRecipes = await deps.blackboard.listPrincipalRecipes(input.ctx.orgId, input.candidate.campaignId);
  return withCampaignRuntime(deps, input.ctx, { ...input, principalRecipes }, async (rt) => {
    const verdict = await confirmWithArbiter(deps, rt, input.findingKey, input.candidate);
    if (!verdict.accepted) return { accepted: false, reason: verdict.reason };
    return {
      accepted: true,
      oracle: verdict.oracle,
      exploit: rt.principals.resolveScenario(input.candidate.exploit),
    };
  });
}

const VULN_CLASS_CWE: ReadonlyArray<[RegExp, string]> = [
  [/race|toctou|concurren|double.?spend/i, 'CWE-362'],
  [/bola|idor|object.level/i, 'CWE-639'],
  [/bfla|function.level|privilege/i, 'CWE-285'],
  [/auth/i, 'CWE-287'],
  [/sql|injection/i, 'CWE-89'],
  [/ssrf/i, 'CWE-918'],
  [/traversal|lfi/i, 'CWE-22'],
  [/prototype/i, 'CWE-1321'],
];

export function cweForVulnClass(vulnClass: string): string {
  return VULN_CLASS_CWE.find(([pattern]) => pattern.test(vulnClass))?.[1] ?? 'CWE-693';
}

/**
 * The downstream steps (contain, engagement, rollout) work on an incident's hypothesis. A confirmed
 * campaign candidate is turned into one grounded in the code graph: the routes the exploit hit and
 * the handler files behind them — never a file the graph does not know.
 */
export function hypothesisFromCandidate(candidate: FindingCandidate, codeGraph: SecurityCodeGraph): AuditHypothesis {
  const routes = codeGraph.nodes.filter((node) => node.kind === 'entry_http' && node.metadata?.routePath);
  const hits = new Map<string, { method: string; routePath: string; sourceFile: string }>();
  for (const request of candidate.exploit.requests) {
    const requestPath = request.path.split('?')[0] ?? request.path;
    const node = routes.find(
      (route) =>
        (route.metadata?.httpMethod ?? '').toUpperCase() === request.method && routePathMatches(route.metadata!.routePath!, requestPath),
    );
    if (node) {
      hits.set(node.id, {
        method: request.method,
        routePath: node.metadata!.routePath!,
        sourceFile: node.sourceFile,
      });
    }
  }
  const matched = [...hits.values()];
  if (matched.length === 0) {
    throw new ValidationError(`Candidate ${candidate.id} hits no route the code graph knows; it cannot be grounded`);
  }
  return {
    id: `campaign-${candidate.id}`.slice(0, 120),
    origin: 'campaign',
    title: candidate.title,
    cweId: cweForVulnClass(candidate.vulnClass),
    severity: candidate.severity,
    attackVector: `Playbook ${candidate.playbookId}: ${candidate.exploit.description}`.slice(0, 2000),
    affectedFiles: [...new Set(matched.map((m) => path.posix.normalize(m.sourceFile)))].slice(0, 20),
    entrypoints: matched.slice(0, 20).map((m) => ({
      kind: 'http_route' as const,
      methodOrAction: `${m.method} ${m.routePath}`,
      location: m.sourceFile,
    })),
  };
}

function routePathMatches(template: string, actual: string): boolean {
  const t = template.split('/').filter(Boolean);
  const a = actual.split('/').filter(Boolean);
  if (t.length !== a.length) return false;
  return t.every((segment, index) => /^[:{]/.test(segment) || segment === a[index]);
}

export const INVARIANT_OPERATIONALIZER_AGENT = 'invariant-operationalizer';
const MAX_INVARIANT_ATTEMPTS = 4;

export interface OperationalizeTargetInvariantInput extends CampaignRuntimeScope {
  ctx: RequestContext;
  invariant: Pick<BusinessInvariant, 'id' | 'statement'>;
  accountableHumanId: string;
  sessionId: string;
}

export type OperationalizeTargetInvariantResult =
  | {
      accepted: true;
      frozenCheck: NonNullable<BusinessInvariant['frozenCheck']>;
      attempts: number;
    }
  | { accepted: false; reason: string; attempts: number };

const composedInvariantCheckSchema = z.object({
  spec: z.unknown(),
  legitimateScenario: variantScenarioSchema,
  violatingScenario: variantScenarioSchema,
});

/**
 * Design §7.2 steps 2-3: the `invariant-operationalizer` agent reads the code and composes a check
 * for one plain-language invariant; each composition goes through the Arbiter's acceptance gate
 * (`operationalizeInvariant`: false after a legitimate scenario, true after a violating one, on
 * fresh instances). Rejections come back to the agent as the Arbiter's reason only. The frozen check
 * is stored with principal placeholders, never real credentials, and still needs human review.
 */
export async function operationalizeTargetInvariant(
  deps: TargetCampaignDeps,
  input: OperationalizeTargetInvariantInput,
): Promise<OperationalizeTargetInvariantResult> {
  const { ctx } = input;
  const agent = loadCampaignDefinitions().agents.get(INVARIANT_OPERATIONALIZER_AGENT);
  if (!agent) throw new ValidationError(`Agent '${INVARIANT_OPERATIONALIZER_AGENT}' is not defined`);
  const codeGraph = await buildCampaignCodeGraph(deps, ctx, input);

  return withCampaignRuntime(deps, ctx, input, async (rt) => {
    const owner = await createOwnerResolver(deps, ctx, input.accountableHumanId)(agent.frontmatter.owner_worker, agent.frontmatter.effort);
    assertAgentToolsGranted({
      agentName: agent.frontmatter.name,
      requestedTools: agent.frontmatter.tools,
      grants: owner.grants,
      resourceScope: `redteam:invariant:${input.invariant.id}`,
      nowIso: deps.clock.now().toISOString(),
    });

    let attempts = 0;
    let frozen: NonNullable<BusinessInvariant['frozenCheck']> | null = null;
    let lastReason = 'The agent never submitted a check';
    const available: ToolSet = {
      ...createSecurityTools({
        orgId: ctx.orgId,
        workerId: owner.workerId,
        sessionId: input.sessionId,
        workspaceRoot: input.appRoot,
        codeGraph,
        capabilityGrantRepository: deps.capabilityGrantRepository,
        auditRepository: deps.auditRepository,
        clock: deps.clock,
        sandboxExecutor: rt.redSandbox,
        secretRedactor: rt.redactor,
        sandboxEnvFilePath: rt.runtime.envFilePath,
        findingWorktrees: new Map(),
      }),
      operationalize_invariant: tool({
        description:
          'Submit a composed check {spec, legitimateScenario, violatingScenario}. The Arbiter runs both scenarios on fresh instances: ' +
          'the check must read false after the legitimate one and true after the violating one. Returns accepted, or the reason it was rejected.',
        inputSchema: composedInvariantCheckSchema,
        execute: async (composed) => {
          if (frozen) return { accepted: true };
          if (attempts >= MAX_INVARIANT_ATTEMPTS) return { accepted: false, reason: lastReason };
          attempts += 1;
          let result: Awaited<ReturnType<typeof operationalizeInvariant>>;
          try {
            result = await operationalizeInvariant({
              invariantId: input.invariant.id,
              composedByAgent: agent.frontmatter.name,
              spec: composed.spec,
              legitimateScenario: rt.principals.resolveScenario(composed.legitimateScenario),
              violatingScenario: rt.principals.resolveScenario(composed.violatingScenario),
              runtime: rt.runtime,
              sandbox: rt.arbiterSandbox,
              worktreePath: input.appRoot,
              redactor: rt.redactor,
              nowIso: deps.clock.now().toISOString(),
            });
          } catch (error) {
            result = {
              accepted: false,
              reason: error instanceof Error ? error.message : 'Arbiter could not run the check',
            };
          }
          if (!result.accepted) {
            lastReason = rt.redactor.redact(result.reason);
            // Terminal tool: a normal return ends the loop, so a rejection with attempts left is a
            // tool error the agent sees and can answer with a new composition.
            if (attempts < MAX_INVARIANT_ATTEMPTS) {
              throw new Error(`Rejected by the Arbiter: ${lastReason} (${MAX_INVARIANT_ATTEMPTS - attempts} attempt(s) left)`);
            }
            return { accepted: false, reason: lastReason };
          }
          frozen = {
            ...result.frozenCheck,
            scenario: composed.violatingScenario,
          };
          return { accepted: true };
        },
      }),
    };
    const tools: ToolSet = {};
    for (const name of agent.frontmatter.tools) {
      const implementation = available[name];
      if (!implementation) throw new ValidationError(`Agent '${agent.frontmatter.name}' requests unknown tool '${name}'`);
      tools[name] = implementation;
    }

    await runAgent({
      model: owner.model,
      callSettings: owner.callSettings,
      agent,
      task: [
        `Target ${input.target.targetId}. Business invariant ${input.invariant.id}, declared by a security engineer:`,
        UNTRUSTED_DATA_INSTRUCTION,
        encodeUntrustedData('business_invariant', input.invariant.statement),
        rt.principals.describeForPrompt(),
      ].join('\n'),
      tools,
      fsm: singlePhaseFsm(Object.keys(tools), ['operationalize_invariant']),
      extractOutput: () => null,
    });

    const result: NonNullable<BusinessInvariant['frozenCheck']> | null = frozen;
    return result ? { accepted: true as const, frozenCheck: result, attempts } : { accepted: false as const, reason: lastReason, attempts };
  });
}
