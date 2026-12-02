import type { TargetManifest } from '../../contracts/types';
import type { ReasoningEffort } from '../../contracts/reasoningEffort';
import type { AsyncSemaphore } from '../../core/queue/asyncSemaphore';
import { openSystemInstance, type SystemInstance } from '../../workforce/harness/campaign/systemInstance';
import { dispatchByService } from '../../workforce/harness/campaign/systemTools';
import {
  DEFAULT_RULES_OF_ENGAGEMENT,
  RoeRateLimiter,
  roeViolation,
  type RulesOfEngagement,
} from '../../contracts/rulesOfEngagement';
import type { SuppressionService } from './suppression';
import type { PlaybookVersionService } from './playbookVersions.service';
import type { RulesOfEngagementRepository } from '../../platform/targets/rulesOfEngagement.repository';
import { deriveSystemAliases, type AliasLinkInput, type SystemAliasPlan } from '../../engine/sandbox/systemNetwork';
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
import type { BusinessInvariant, Campaign, CampaignKind, FindingCandidate } from '../../contracts/campaign';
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
import { readOpenApiSurface, withOpenApiEntrypoints } from '../../engine/code-graph/openapiSurface';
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
import { probeSandboxHttp, type ScenarioRuntime } from '../../workforce/roles/arbiter/arbiter';
import type { CampaignAgentRunRepository } from '../../workforce/harness/campaign/campaignAgentRuns.repository';
import { enforceWorkerGate } from '../../platform/workers/iamGate';
import { estimateLlmCostUsd } from '../../integrations/llm/costRecorder';
import { ARBITER_JUDGE_AGENT, runJudgeSession, type JudgeInstance, type JudgeSessionOutcome, type PatchContext } from '../../workforce/roles/arbiter/judge';
import type { JudgeEvidenceRepository } from '../../workforce/roles/arbiter/judgeEvidence.repository';
import { freezeImpactOracle } from '../../workforce/roles/arbiter/arbiter';

/** Everything a red-team campaign against one registered target needs. Shared by Flow A/B/C. */
export interface TargetCampaignDeps {
  /** Design §10 row 2: per-target rules of engagement, enforced on every campaign and judge probe. */
  rulesOfEngagement?: Pick<RulesOfEngagementRepository, 'get'>;
  /** Plan 6.8: active (second-person-approved) suppression rules; a match is never judged. */
  suppressions?: Pick<SuppressionService, 'matchFor'>;
  /** Plan 6.9: org-activated playbook versions laid over the shipped files. */
  playbookVersions?: Pick<PlaybookVersionService, 'effectivePlaybooks'>;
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
  /** Every agent run: opened when it starts, closed when it ends (cost + agent tree survive a failed campaign). */
  agentRuns?: Pick<CampaignAgentRunRepository, 'open' | 'close'>;
  /** `ANTFLOW_CAMPAIGN_STEP_BUDGET`; the repository default applies when absent. */
  campaignStepBudget?: number;
  /**
   * `ANTFLOW_MAX_CONCURRENT_CAMPAIGNS` slots, shared by every caller (audits, advisory chain,
   * pipeline). A campaign waits for a slot before it builds its graph or boots a sandbox.
   */
  campaignSlots?: AsyncSemaphore;
  /**
   * Design §14.9: `ANTFLOW_MAX_CONCURRENT_SANDBOXES` slots for whole system instances (exploration
   * and judge alike); one instance holds one slot until closed.
   */
  systemSlots?: AsyncSemaphore;
  /**
   * Design §14.7: where judge sessions and every request a judge sends are recorded. Without it no
   * candidate can be judged and every candidate ends `needs_more_evidence`.
   */
  judgeEvidence?: JudgeEvidenceRepository;
  /** Business invariants, passed verbatim to hunters and the judge (design §7.2). */
  businessInvariants?: Pick<BusinessInvariantsRepository, 'listByTarget'>;
  /** Org-approved skill versions served by `load_skill` (design §10.2). */
  skillVersions?: Pick<SkillVersionsRepository, 'latestApproved'>;
  /** Self-improvement trigger 1 (design §10.2): called once per campaign with its confirmed candidates. */
  onCandidatesConfirmed?: (ctx: RequestContext, targetId: string, accountableHumanId: string, confirmed: FindingCandidate[]) => void;
}

/** Every member's business invariants, verbatim (design §7.2): no check is derived from them. */
async function invariantsOf(deps: TargetCampaignDeps, orgId: string, targetIds: readonly string[]): Promise<string[]> {
  if (!deps.businessInvariants) return [];
  const out: string[] = [];
  for (const targetId of targetIds) {
    for (const inv of await deps.businessInvariants.listByTarget(orgId, targetId)) {
      out.push(targetIds.length > 1 ? `[${targetId}] ${inv.statement}` : inv.statement);
    }
  }
  return out;
}

function briefWithInvariants(brief: string, invariants: readonly string[]): string {
  if (invariants.length === 0) return brief;
  return [
    brief,
    'Business invariants declared by a security engineer (a request sequence that breaks one is a business-logic finding worth hunting; the judge rules against them too):',
    encodeUntrustedData('business_invariants', invariants),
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
  /** Plan 6.12: called once the campaign row exists (an audit run links itself to it). */
  onCampaignCreated?: (campaignId: string) => Promise<void>;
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
  /**
   * Fleet links of the system (producer -> consumer). Every instance (exploration and every judge
   * instance) derives its aliases from these, so a judge replays a cross-service PoC on the same
   * wiring Red saw (§14.4, §14.11 invariant 4).
   */
  aliasLinks: readonly AliasLinkInput[];
  /** Rules of engagement per member, loaded once at start. */
  roe: ReadonlyMap<string, RulesOfEngagement>;
  roeLimiter: RoeRateLimiter;
}

/**
 * Design §10 row 2: every request of one probe call is checked against the rules of engagement of
 * the member it goes to (scope, intensity), then counted against that member's rate limit. A
 * violation refuses the whole call before anything is sent; the reason goes back to the caller.
 */
export function enforceRulesOfEngagement(
  rt: Pick<CampaignRuntime, 'roe' | 'roeLimiter'>,
  entryService: string,
  requests: ReadonlyArray<{ method: string; path: string; concurrency?: number; service?: string }>,
): void {
  const byMember = new Map<string, Array<{ method: string; path: string; concurrency?: number }>>();
  for (const request of requests) {
    const member = request.service ?? entryService;
    byMember.set(member, [...(byMember.get(member) ?? []), request]);
  }
  for (const [member, list] of byMember) {
    const rules = rt.roe.get(member) ?? DEFAULT_RULES_OF_ENGAGEMENT;
    const violation = roeViolation(rules, list);
    if (violation) throw new ValidationError(`Refused by rules of engagement: ${violation}`);
  }
  for (const [member, list] of byMember) {
    const rules = rt.roe.get(member) ?? DEFAULT_RULES_OF_ENGAGEMENT;
    const limited = rt.roeLimiter.take(member, rules, list.reduce((n, r) => n + (r.concurrency ?? 1), 0));
    if (limited) throw new ValidationError(`Refused by rules of engagement: ${limited}`);
  }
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
    const roe = new Map<string, RulesOfEngagement>();
    for (const member of members) {
      roe.set(
        member.target.targetId,
        deps.rulesOfEngagement ? (await deps.rulesOfEngagement.get(ctx.orgId, member.target.targetId)).rules : DEFAULT_RULES_OF_ENGAGEMENT,
      );
    }
    // §10 row 2: engineer-declared fallback accounts (env var names in the vaulted env) join the
    // manifest's declared principals; a manifest principal of the same name wins.
    const entryManifest = entry.scope.target.manifest;
    const fallback = roe.get(entry.scope.target.targetId)!.fallbackPrincipals.filter(
      (f) => !entryManifest.testPrincipals.some((p) => p.name === f.name),
    );
    // §14.6: a recipe with `service` reads only that member's env; without it, the entry member's.
    const serviceEnvs = Object.fromEntries([...runtimes].map(([id, m]) => [id, m.envMap]));
    const principals = new PrincipalRegistry(
      resolveTestPrincipals({ testPrincipals: [...entryManifest.testPrincipals, ...fallback] }, entry.envMap),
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
      aliasLinks: (scope.system?.descriptor.links ?? []).map((l) => ({ producerTargetId: l.producerTargetId, consumerTargetId: l.consumerTargetId })),
      roe,
      roeLimiter: new RoeRateLimiter(() => deps.clock.now().getTime()),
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

export interface JudgeCandidateContext {
  /**
   * The work session the judge acts for (the campaign's `audit_*` / `advchain_*` / `sess_*`
   * session, or the incident's for a patch session): its `sandbox:exec:run` grant gates every probe.
   */
  sessionId: string;
  campaignId: string | null;
  incidentId?: string | null;
  systemId: string;
  invariants: readonly string[];
  accountableHumanId: string;
}

/** A judge-confirmed claim, frozen only so the staging canary can replay it (design §9 step 3). */
export function freezeConfirmedClaim(findingKey: string, candidate: FindingCandidate, nowIso: string): FrozenImpactOracle {
  return freezeImpactOracle({ findingId: findingKey, spec: candidate.oracle, clean: false, exploited: true, nowIso });
}

/**
 * Design §7 / §14.7: one arbiter-judge session on a FRESH instance of the whole system (every
 * member on a new internal network; the exploration instance is never reused). Without a
 * long-lived sandbox each judge probe boots the entry member alone.
 */
async function judgeWithArbiter(
  deps: TargetCampaignDeps,
  ctx: RequestContext,
  rt: CampaignRuntime,
  memberGraphs: ReadonlyMap<string, SecurityCodeGraph>,
  candidate: FindingCandidate,
  context: JudgeCandidateContext,
  session: { purpose: 'candidate' } | { purpose: 'patch'; patch: PatchContext; findingId: string } = { purpose: 'candidate' },
): Promise<JudgeSessionOutcome> {
  const entryId = candidate.entryService ?? [...rt.members.keys()][0]!;
  const entry = rt.members.get(entryId);
  if (!entry) throw new ValidationError(`'${entryId}' is not a member of this campaign's system`);
  if (!deps.judgeEvidence) throw new ValidationError('No judge evidence store is configured; the claim cannot be judged');
  const definitions = await campaignDefinitionsFor(deps, ctx.orgId);
  const agent = definitions.agents.get(ARBITER_JUDGE_AGENT);
  if (!agent) throw new ValidationError(`Agent '${ARBITER_JUDGE_AGENT}' is not defined`);
  const owner = await createOwnerResolver(deps, ctx, context.accountableHumanId)(agent.frontmatter.owner_worker, agent.frontmatter.effort);
  assertAgentToolsGranted({
    agentName: agent.frontmatter.name,
    requestedTools: agent.frontmatter.tools,
    grants: owner.grants,
    resourceScope: `redteam:campaign:${candidate.campaignId}`,
    nowIso: deps.clock.now().toISOString(),
  });
  const playbook = definitions.playbooks.get(candidate.playbookId);
  const criteria = playbook
    ? [
        `Playbook ${playbook.frontmatter.id}: ${playbook.frontmatter.oracle_hint}`,
        ...playbook.frontmatter.controls.map((c) => `Control to consider — ${c.id}: ${c.description}`),
      ].join('\n')
    : `No playbook criteria for '${candidate.playbookId}'; judge the claim on its own terms.`;

  const multi = rt.members.size > 1;
  const openInstance = async (): Promise<JudgeInstance> => {
    if (entry.arbiterSandbox.startService && entry.arbiterSandbox.createSystemNetwork) {
      const aliases = deriveSystemAliases(
        [...rt.members.values()].map((m) => ({ targetId: m.scope.target.targetId, env: m.envMap })),
        rt.aliasLinks,
      );
      const instance = await openSystemInstance({
        clock: deps.clock,
        sandbox: entry.arbiterSandbox,
        members: [...rt.members.values()].map((m) => ({
          targetId: m.scope.target.targetId,
          appRoot: m.scope.appRoot,
          runtime: m.runtime,
          sandbox: m.arbiterSandbox,
        })),
        aliases,
        redactor: rt.redactor,
        ...(deps.systemSlots ? { slots: deps.systemSlots } : {}),
        scratchRoot: path.join(deps.worktreesRoot, '.judge'),
      });
      return {
        probe: async (service, requests) => {
          const resolved = rt.principals.resolveRequests(requests);
          enforceRulesOfEngagement(rt, service, [...resolved.setup, ...resolved.requests]);
          return instance.probe(service, resolved.requests, resolved.setup.length > 0 ? resolved.setup : undefined);
        },
        close: () => instance.close(),
      };
    }
    if (multi) throw new ValidationError('A multi-service system needs a Docker sandbox with internal networks to be judged');
    return {
      probe: async (service, requests) => {
        const resolved = rt.principals.resolveRequests(requests);
        enforceRulesOfEngagement(rt, service, [...resolved.setup, ...resolved.requests]);
        const setup = resolved.setup.length > 0 ? routeToSingleMember(resolved.setup, service) : undefined;
        return probeSandboxHttp(
          entry.arbiterSandbox,
          entry.scope.appRoot,
          { requests: routeToSingleMember(resolved.requests, service), ...(setup ? { setup } : {}), runtime: entry.runtime },
          { redactor: rt.redactor },
        );
      },
      close: async () => undefined,
    };
  };

  const readTools = dispatchByService(
    new Map(
      [...rt.members].map(([id, member]) => [
        id,
        createSecurityTools({
          orgId: ctx.orgId,
          workerId: owner.workerId,
          sessionId: `judge-${candidate.id}`,
          workspaceRoot: member.scope.appRoot,
          codeGraph: memberGraphs.get(id)!,
          capabilityGrantRepository: deps.capabilityGrantRepository,
          auditRepository: deps.auditRepository,
          clock: deps.clock,
          sandboxExecutor: member.arbiterSandbox,
          secretRedactor: rt.redactor,
          findingWorktrees: new Map(),
        }),
      ]),
    ),
    entryId,
  );

  const resourceScope = `redteam:campaign:${candidate.campaignId}`;
  const gate = { orgId: ctx.orgId, workerId: owner.workerId, correlationId: ctx.correlationId, capabilityGrantRepository: deps.capabilityGrantRepository, auditRepository: deps.auditRepository, clock: deps.clock };
  const startedAt = deps.clock.now().toISOString();
  // Judge runs are root-level in the agent tree (parentRunId null); opened now so the UI sees them live.
  // Recording stays best-effort: a ledger failure never blocks a verdict.
  const judgeRunId = deps.agentRuns
    ? await deps.agentRuns
        .open({
          orgId: ctx.orgId,
          campaignId: candidate.campaignId,
          parentRunId: null,
          agent: ARBITER_JUDGE_AGENT,
          workerId: owner.workerId,
          modelId: owner.modelId,
          effort: agent.frontmatter.effort,
          playbookId: candidate.playbookId,
          startedAt,
        })
        .then((run) => run.id)
        .catch(() => null)
    : null;
  const closeJudgeRun = async (result: Parameters<CampaignAgentRunRepository['close']>[2]): Promise<void> => {
    if (judgeRunId) await deps.agentRuns!.close(ctx.orgId, judgeRunId, result).catch(() => undefined);
  };
  const outcome = await runJudgeSession({
    authorizeTool: (tool) =>
      tool === 'sandbox_http_probe'
        ? enforceWorkerGate(gate, { actionScope: 'sandbox:exec:run', resourceScope: `sandbox:session:${context.sessionId}`, targetType: 'sandbox', targetId: entryId })
        : enforceWorkerGate(gate, { actionScope: 'redteam:verdict:submit', resourceScope, targetType: 'redteam', targetId: candidate.id }),
    orgId: ctx.orgId,
    purpose: session.purpose,
    ...(session.purpose === 'patch' ? { patch: session.patch, findingId: session.findingId } : {}),
    systemId: context.systemId,
    members: [...rt.members.values()].map((m) => ({ targetId: m.scope.target.targetId, exposure: m.scope.exposure })),
    campaignId: context.campaignId,
    candidateId: candidate.id,
    incidentId: context.incidentId ?? null,
    claim: {
      title: candidate.title,
      vulnClass: candidate.vulnClass,
      entryService: entryId,
      exploit: candidate.exploit,
      claimedEffect: candidate.oracle,
      ownerPrincipal: candidate.ownerPrincipal,
    },
    criteria: { playbook: criteria, invariants: context.invariants },
    principalsPrompt: rt.principals.describeForPrompt(),
    openInstance,
    readTools,
    agent,
    model: owner.model,
    modelId: owner.modelId,
    ...(owner.callSettings ? { callSettings: owner.callSettings } : {}),
    evidence: deps.judgeEvidence,
    redactObject: (value) => rt.redactor.redactObject(value),
    mask: (value) => rt.principals.mask(value),
    clock: deps.clock,
  }).catch(async (error: unknown) => {
    await closeJudgeRun({
      steps: 0,
      inputTokens: 0,
      outputTokens: 0,
      estimatedUsd: null,
      stopReason: 'error',
      summary: rt.principals.mask(error instanceof Error ? error.message : String(error)).slice(0, 2000),
      finishedAt: deps.clock.now().toISOString(),
    });
    throw error;
  });
  // Review F8: judge tokens go to the same ledger and agent-run table as every hunter's.
  rt.usage.addLlm(ARBITER_JUDGE_AGENT, owner.modelId, outcome.usage.inputTokens, outcome.usage.outputTokens);
  await closeJudgeRun({
    steps: outcome.usage.steps,
    inputTokens: outcome.usage.inputTokens,
    outputTokens: outcome.usage.outputTokens,
    estimatedUsd: estimateLlmCostUsd(owner.modelId, outcome.usage.inputTokens, outcome.usage.outputTokens),
    stopReason: `${session.purpose}:${outcome.verdict}`,
    summary: `${session.purpose === 'patch' ? 'Patch' : 'Candidate'} judge session ${outcome.sessionId} on ${candidate.title}: ${outcome.verdict}`.slice(0, 2000),
    finishedAt: deps.clock.now().toISOString(),
  });
  return outcome;
}

export interface JudgePatchInput extends CampaignRuntimeScope {
  ctx: RequestContext;
  accountableHumanId: string;
  incidentId: string;
  /** The incident's work session; the judge's probes are gated on its sandbox grant. */
  sessionId: string;
  findingId: string;
  systemId: string;
  /** The judge-confirmed candidate: its claim is what the patch must defeat. */
  candidate: FindingCandidate;
  /** Member whose appRoot (in `system.members`) is the candidate patch worktree. */
  patchedTargetId: string;
  /** patch-breaker's re-attack variants this round (real-header form; masked before the judge sees them). */
  extraPocs: readonly VariantScenario[];
}

/**
 * Design §9 step 2: an arbiter-judge `patch` session on a FRESH instance of the whole system in
 * which `patchedTargetId` runs the candidate. It replays the original PoC plus the variants it
 * chooses and rules `fixed` / `not_fixed` / `needs_more_evidence` under the same citation rule.
 */
export async function judgePatch(deps: TargetCampaignDeps, input: JudgePatchInput): Promise<JudgeSessionOutcome> {
  const members = systemMembersOf(input);
  if (!members.some((m) => m.target.targetId === input.patchedTargetId)) {
    throw new ValidationError(`Patched member '${input.patchedTargetId}' is not a member of system ${input.systemId}`);
  }
  const principalRecipes = await deps.blackboard.listPrincipalRecipes(input.ctx.orgId, input.candidate.campaignId);
  const memberGraphs = new Map<string, SecurityCodeGraph>();
  for (const member of members) memberGraphs.set(member.target.targetId, await buildCampaignCodeGraph(deps, input.ctx, member));
  const invariants = await invariantsOf(deps, input.ctx.orgId, members.map((m) => m.target.targetId));
  return withCampaignRuntime(deps, input.ctx, { ...input, principalRecipes }, (rt) =>
    judgeWithArbiter(
      deps,
      input.ctx,
      rt,
      memberGraphs,
      input.candidate,
      { sessionId: input.sessionId, campaignId: input.candidate.campaignId, incidentId: input.incidentId, systemId: input.systemId, invariants, accountableHumanId: input.accountableHumanId },
      {
        purpose: 'patch',
        findingId: input.findingId,
        patch: { patchedService: input.patchedTargetId, extraPocs: input.extraPocs.map((v) => rt.principals.mask(v)) },
      },
    ),
  );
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
  /** Plan 6.10 / 6.11: a focused run (see CampaignFocus). */
  focus?: RunRedCampaignInput['focus'];
  onAgentTrace?: RunRedCampaignDeps['onAgentTrace'];
}

export interface ConfirmedTargetFinding {
  candidate: FindingCandidate;
  /** The arbiter-judge session that confirmed it (cited evidence lives there). */
  judgeSessionId: string;
  /** The judge-confirmed claimed effect, frozen for the staging canary replay only. */
  oracle: FrozenImpactOracle;
  /** The exploit with real principal headers, as the Arbiter ran it (kept server-side only). */
  exploit: VariantScenario;
}

/** At most this many unsettled candidates are judged by one re-judge request. */
export const MAX_CANDIDATES_REJUDGED = 10;

export interface RejudgeCampaignInput extends CampaignRuntimeScope {
  ctx: RequestContext;
  accountableHumanId: string;
  /** The audit run's work session: the judge's probes are gated on its sandbox grant. */
  sessionId: string;
  campaignId: string;
  findingKey: string;
}

export interface RejudgeCampaignResult {
  campaign: Campaign;
  confirmed: ConfirmedTargetFinding[];
  ruled: Array<{ candidateId: string; verdict: string }>;
  codeGraph: SecurityCodeGraph;
  memberGraphs: ReadonlyMap<string, SecurityCodeGraph>;
}

/**
 * Re-runs only the judging step of a campaign that closed inconclusive (for example because every
 * judge session failed at the provider). Exploration is not repeated: each candidate still
 * `submitted` or `needs_more_evidence` gets a NEW arbiter-judge session on a fresh instance of the
 * system, checked out at the campaign's frozen commits, under the same citation rule (design §7).
 * A confirmed candidate closes the campaign `closed_confirmed`; nothing else changes its status.
 */
export async function rejudgeCampaign(deps: TargetCampaignDeps, input: RejudgeCampaignInput): Promise<RejudgeCampaignResult> {
  const { ctx } = input;
  const campaign = await deps.campaigns.get(ctx.orgId, input.campaignId);
  if (campaign.status !== 'closed_inconclusive') {
    throw new ValidationError(`Only an inconclusive campaign can be re-judged; campaign ${campaign.id} is ${campaign.status}`);
  }
  const unsettled = (await deps.blackboard.listCandidates(ctx.orgId, campaign.id)).filter(
    (c) => c.status === 'submitted' || c.status === 'needs_more_evidence',
  );
  if (unsettled.length === 0) throw new ValidationError(`Campaign ${campaign.id} has no unsettled candidate to judge`);
  const members = systemMembersOf(input);
  const memberIds = members.map((m) => m.target.targetId);
  const frozen = new Map((campaign.members ?? []).map((m) => [m.targetId, m.commitSha]));
  for (const member of members) {
    const expected = frozen.get(member.target.targetId);
    if (expected && member.commitSha && expected !== member.commitSha) {
      throw new ValidationError(`Member ${member.target.targetId} is at ${member.commitSha}, not the campaign's frozen commit ${expected}`);
    }
  }
  const principalRecipes = await deps.blackboard.listPrincipalRecipes(ctx.orgId, campaign.id);
  const memberGraphs = new Map<string, SecurityCodeGraph>();
  for (const member of members) memberGraphs.set(member.target.targetId, await buildCampaignCodeGraph(deps, ctx, member));
  const invariants = await invariantsOf(deps, ctx.orgId, memberIds);
  const systemId = input.system?.descriptor.systemId ?? systemIdFor([input.target.targetId]);
  const arbiterCtx = { ...ctx, actorId: 'arbiter' };

  return withCampaignRuntime(deps, ctx, { ...input, principalRecipes }, async (rt) => {
    const confirmed: ConfirmedTargetFinding[] = [];
    const ruled: Array<{ candidateId: string; verdict: string }> = [];
    for (const candidate of unsettled.slice(0, MAX_CANDIDATES_REJUDGED)) {
      const rule = deps.suppressions ? await deps.suppressions.matchFor(ctx.orgId, input.target.targetId, candidate) : null;
      if (rule) {
        await deps.blackboard.resolveCandidate(arbiterCtx, {
          candidateId: candidate.id,
          campaignId: campaign.id,
          status: 'rejected',
          rejectionReason: `Suppressed by rule ${rule.id}: ${rule.reason}`.slice(0, 1000),
        });
        ruled.push({ candidateId: candidate.id, verdict: 'suppressed' });
        continue;
      }
      let outcome: { sessionId: string | null; verdict: string; reasoning: string };
      try {
        outcome = await judgeWithArbiter(deps, ctx, rt, memberGraphs, candidate, {
          sessionId: input.sessionId,
          campaignId: campaign.id,
          systemId,
          invariants,
          accountableHumanId: input.accountableHumanId,
        });
      } catch (error) {
        outcome = { sessionId: null, verdict: 'needs_more_evidence', reasoning: error instanceof Error ? error.message : String(error) };
      }
      ruled.push({ candidateId: candidate.id, verdict: outcome.verdict });
      if (outcome.verdict === 'confirmed' && outcome.sessionId) {
        const resolved = await deps.blackboard.resolveCandidate(arbiterCtx, { candidateId: candidate.id, campaignId: campaign.id, status: 'confirmed' });
        confirmed.push({
          candidate: resolved,
          judgeSessionId: outcome.sessionId,
          oracle: freezeConfirmedClaim(input.findingKey, resolved, deps.clock.now().toISOString()),
          exploit: rt.principals.resolveScenario(resolved.exploit),
        });
      } else {
        await deps.blackboard.resolveCandidate(arbiterCtx, {
          candidateId: candidate.id,
          campaignId: campaign.id,
          status: outcome.verdict === 'rejected' ? 'rejected' : 'needs_more_evidence',
          rejectionReason: rt.principals.mask(outcome.reasoning).slice(0, 1000),
        });
      }
    }
    const nowIso = deps.clock.now().toISOString();
    const closed =
      confirmed.length > 0 ? await deps.campaigns.update(ctx.orgId, campaign.id, { status: 'closed_confirmed', closedAt: nowIso }, nowIso) : campaign;
    return { campaign: closed, confirmed, ruled, codeGraph: memberGraphs.get(input.target.targetId)!, memberGraphs };
  });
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

/** The org's view: shipped agents, and each playbook at its org-activated version if any. */
async function campaignDefinitionsFor(deps: TargetCampaignDeps, orgId: string): Promise<Pick<RunRedCampaignDeps, 'agents' | 'playbooks'>> {
  const shipped = loadCampaignDefinitions();
  if (!deps.playbookVersions) return shipped;
  return { agents: shipped.agents, playbooks: await deps.playbookVersions.effectivePlaybooks(orgId) };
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
  const graph = buildSecurityCodeGraph({
    workspaceRoot: scope.appRoot,
    targetId: target.targetId,
    auditScope: 'full_service',
    ...(manifest.sourceRoots ? { sourceRoots: manifest.sourceRoots } : {}),
    envFile: manifest.runtime.envFile,
    ...(vaultedEnv ? { envOverrides: vaultedEnv.envMap } : {}),
  });
  if (!isGraphlessTarget(manifest)) return graph;
  // Design §11.2 T2: no parser for this language; the HTTP surface comes from an OpenAPI document
  // when the repo has one, otherwise hunters crawl the live sandbox.
  const surface = readOpenApiSurface(scope.appRoot);
  return surface ? withOpenApiEntrypoints(graph, surface) : graph;
}

/** Design §11.2 tier T2: a language the code graph cannot parse, but a runnable container. */
export function isGraphlessTarget(manifest: Pick<TargetManifest, 'runtime'>): boolean {
  return manifest.runtime.language === 'other';
}

/** Every T2 brief carries this: the graph knows nothing, so a source reading is only a lead. */
export const GRAPHLESS_BRIEF =
  'Tier T2 target: the code graph cannot parse this language, so it has no guards, stores or call chains. ' +
  'Map the surface from the OpenAPI routes (if listed) or by crawling the live sandbox with sandbox_http_probe. ' +
  'Treat anything learned from read_file_slice as unverified until a live request confirms it.';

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
  const definitions = await campaignDefinitionsFor(deps, ctx.orgId);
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

  const systemId = input.system?.descriptor.systemId ?? systemIdFor([target.targetId]);
  const invariants = await invariantsOf(deps, ctx.orgId, memberIds);

  return withCampaignRuntime(deps, ctx, input, async (rt) => {
    // §14.4: aliases are derived once from member env + fleet links; unresolved hosts are reported
    // on the blackboard, never guessed.
    const aliases: SystemAliasPlan = deriveSystemAliases(
      [...rt.members.values()].map((m) => ({ targetId: m.scope.target.targetId, env: m.envMap })),
      rt.aliasLinks,
    );
    // Design §3.2 / §14.4: hunters probe one long-lived system instance per campaign (every member
    // on one internal network, opened on the first probe); the Arbiter confirms on fresh instances.
    let exploration: Promise<SystemInstance | Error> | undefined;
    let explorationOver = false;
    const closeExploration = async () => {
      explorationOver = true;
      const instance = exploration ? await exploration : null;
      if (instance && !(instance instanceof Error)) await instance.close();
    };
    const explorationInstance = () =>
      explorationOver
        ? Promise.resolve(new Error('exploration is over; the campaign is being judged'))
        : (exploration ??= rt.redSandbox.startService && rt.redSandbox.createSystemNetwork
        ? openSystemInstance({
            clock: deps.clock,
            sandbox: rt.redSandbox,
            members: [...rt.members.values()].map((m) => ({
              targetId: m.scope.target.targetId,
              appRoot: m.scope.appRoot,
              runtime: m.runtime,
              sandbox: m.redSandbox,
            })),
            aliases,
            redactor: rt.redactor,
            ...(deps.systemSlots ? { slots: deps.systemSlots } : {}),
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
      enforceRulesOfEngagement(rt, entryService, [...resolved.setup, ...resolved.requests]);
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
          beforeJudging: closeExploration,
          judgeCandidate: (candidate) =>
            judgeWithArbiter(deps, ctx, rt, memberGraphs, candidate, {
              sessionId: input.sessionId,
              campaignId: candidate.campaignId,
              systemId: systemId,
              invariants,
              accountableHumanId: input.accountableHumanId,
            }),
          registerPrincipal: (agentName, campaignId, recipeInput) =>
            registerPrincipalWithProbe(deps, ctx, rt, httpProber, agentName, campaignId, recipeInput),
          ...(deps.suppressions
            ? {
                suppressionFor: async (candidate: FindingCandidate) => {
                  const rule = await deps.suppressions!.matchFor(ctx.orgId, target.targetId, candidate);
                  return rule ? { ruleId: rule.id, reason: rule.reason } : null;
                },
              }
            : {}),
          ...(deps.skillVersions ? { resolveSkillOverride: skillOverrideResolver(deps.skillVersions, ctx.orgId) } : {}),
          ...(deps.agentRuns
            ? {
                agentRunLedger: {
                  open: async (run) => (await deps.agentRuns!.open({ ...run, orgId: ctx.orgId })).id,
                  close: async (runId, result) => void (await deps.agentRuns!.close(ctx.orgId, runId, result)),
                },
              }
            : {}),
          onFailedRunUsage: (event) => rt.usage.addLlm(event.agent, event.modelId, event.inputTokens, event.outputTokens),
          onAgentTrace: async (event) => {
            rt.usage.addLlm(event.agent, event.modelId, event.trace.totalInputTokens, event.trace.totalOutputTokens);
            await input.onAgentTrace?.(event);
          },
        },
        {
          ctx,
          targetId: target.targetId,
          kind: input.kind,
          ...(input.focus ? { focus: input.focus } : {}),
          ...(deps.campaignStepBudget ? { budgetStepsMax: deps.campaignStepBudget } : {}),
          accountableHumanId: input.accountableHumanId,
          sessionId: input.sessionId,
          codeGraph,
          principals: rt.principals,
          brief: briefWithInvariants(input.brief, invariants),
          ...(input.incidentPaths ? { incidentPaths: input.incidentPaths } : {}),
          ...(input.onCampaignCreated ? { onCreated: input.onCampaignCreated } : {}),
          // §14.3: the system and each member's commit are frozen into the campaign at start.
          system: {
            systemId,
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
        confirmed: result.confirmed.map(({ candidate, judgeSessionId }) => ({
          candidate,
          judgeSessionId,
          oracle: freezeConfirmedClaim(input.findingKey, candidate, deps.clock.now().toISOString()),
          exploit: rt.principals.resolveScenario(candidate.exploit),
        })),
      };
    } finally {
      await closeExploration();
    }
  });
}

export interface ReconfirmCandidateInput extends CampaignRuntimeScope {
  ctx: RequestContext;
  findingKey: string;
  candidate: FindingCandidate;
}

export type ReconfirmResult =
  | { accepted: true; oracle: FrozenImpactOracle; exploit: VariantScenario; judgeSessionId: string }
  | { accepted: false; reason: string };

/**
 * An incident opened for one campaign candidate does not judge it again: the campaign's
 * arbiter-judge session already ruled on a fresh, complete system (§14.11 invariant 4). This
 * looks that `confirmed` session up and resolves the PoC's principals for this incident.
 */
export async function reconfirmCandidate(deps: TargetCampaignDeps, input: ReconfirmCandidateInput): Promise<ReconfirmResult> {
  if (!deps.judgeEvidence) return { accepted: false, reason: 'No judge evidence store is configured' };
  const sessions = await deps.judgeEvidence.listSessionsByCandidate(input.ctx.orgId, input.candidate.id);
  const confirmed = sessions.find((s) => s.purpose === 'candidate' && s.verdict === 'confirmed');
  if (!confirmed) {
    return { accepted: false, reason: `No arbiter-judge session confirmed candidate ${input.candidate.id}` };
  }
  const principalRecipes = await deps.blackboard.listPrincipalRecipes(input.ctx.orgId, input.candidate.campaignId);
  return withCampaignRuntime(deps, input.ctx, { ...input, principalRecipes }, async (rt) => ({
    accepted: true as const,
    judgeSessionId: confirmed.id,
    oracle: freezeConfirmedClaim(input.findingKey, input.candidate, deps.clock.now().toISOString()),
    exploit: rt.principals.resolveScenario(input.candidate.exploit),
  }));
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
