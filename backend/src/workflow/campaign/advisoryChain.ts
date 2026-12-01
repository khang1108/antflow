import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { tool, type ToolSet } from 'ai';
import type { RequestContext } from '../../core/context';
import { ValidationError } from '../../core/errors';
import type { AdvisoryDigest, ReachablePath } from '../../contracts/incident';
import { exposureReportSchema } from '../../contracts/incident';
import { triggerAssessmentSchema, type FixCommitEvidence, type TriggerAssessment, type VexEvidenceStep, type VexStatus } from '../../contracts/vex';
import type { SecurityCodeGraph } from '../../engine/code-graph';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../engine/guardrails/dataBoundary';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { createSecretRedactor, type SecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../engine/sandbox/dockerSandbox';
import type { SecurityTargetRecord } from '../../platform/targets/targets.repository';
import { ensureCoreWorker } from '../../platform/workers/coreWorkers';
import { assertAgentToolsGranted, runAgent } from '../../workforce/harness/agentRuntime';
import { singlePhaseFsm } from '../../workforce/harness/engagement/engagementAgent';
import type { IncidentService } from '../incident/incidents.service';
import type { IncidentPipeline } from '../pipeline/incidentPipeline';
import type { SecurityAdvisoriesRepository } from '../signals/intel/advisories.repository';
import type { ExposureAssessment } from '../signals/intel/exposure';
import type { OsvAdvisoryCore } from '../signals/intel/osv';
import {
  prepareAuditWorkspace,
  prepareSystemWorkspaces,
  type AuditWorkspace,
  type PrepareAuditWorkspaceInput,
} from '../signals/audit/audits.service';
import type { SystemsService } from '../../platform/systems/systems.service';
import type { SystemDescriptor } from '../../contracts/system';
import { systemIdFor } from '../../platform/systems/systemDerivation';
import { assessAdvisoryReachability, buildAdvisoryDigest, UNGRAPHABLE_ECOSYSTEMS, type BuiltAdvisoryDigest } from './advisoryEvidence';
import { CampaignUsageLedger } from './campaignUsage';
import { extractFixCommitRefs, fetchFixCommits, type FetchedFixCommit, type FixCommitRef } from './fixCommit';
import {
  buildCampaignCodeGraph,
  createOwnerResolver,
  loadCampaignDefinitions,
  runTargetCampaign,
  type RunTargetCampaignInput,
  type TargetCampaignDeps,
  type TargetCampaignResult,
} from './targetCampaign';
import type { VexRepository } from './vex.repository';

/**
 * Design §6, the advisory chain. An OSV advisory is never handed to an agent as "find the bug":
 *   1. installed?    — lockfile match (deterministic)            → no: `not_present`
 *   2. called?       — code-graph reachability (deterministic)    → no: `present_not_reachable`
 *   3. triggerable?  — upstream fix diff + advisory-analyst       → no: `reachable_not_triggerable`
 *   4. exploitable?  — a campaign, confirmed only by the Arbiter  → yes: incident + `exploitable`
 * Every exit writes one VEX statement with the evidence of each step that ran; a negative one
 * needs human review before it is exported as `not_affected`. An incident exists only for step 4.
 */

export const ADVISORY_ANALYST_AGENT = 'advisory-analyst';
const EXCERPT_RADIUS = 8;
const MAX_EXCERPTS = 6;

export interface StartAdvisoryChainInput {
  target: SecurityTargetRecord;
  targetRoot: string;
  core: OsvAdvisoryCore;
  rawAdvisory: unknown;
  exposure: Extract<ExposureAssessment, { affected: true }>;
}

export interface TriggerAssessmentInput {
  ctx: RequestContext;
  target: SecurityTargetRecord;
  digest: AdvisoryDigest;
  reachablePaths: readonly ReachablePath[];
  fixCommits: readonly FetchedFixCommit[];
  excerpts: ReadonlyArray<{ callSite: string; code: string }>;
  usage: CampaignUsageLedger;
  sessionId: string;
}

export interface AdvisoryChainDeps extends Omit<TargetCampaignDeps, 'sandbox'> {
  vex: VexRepository;
  advisories: Pick<SecurityAdvisoriesRepository, 'setDigest' | 'updateStatus'>;
  incidents: IncidentService;
  pipeline: Pick<IncidentPipeline, 'enqueue'>;
  /** Without a sandbox step 4 cannot run; the chain stops at `under_investigation`. */
  sandbox?: SandboxExecutor;
  onError?: (scope: string, summary: string) => void;
  /** Seams for tests; production uses the real implementations. */
  buildDigest?: (input: StartAdvisoryChainInput & { ctx: RequestContext; usage: CampaignUsageLedger }) => Promise<BuiltAdvisoryDigest>;
  buildGraph?: (ctx: RequestContext, input: StartAdvisoryChainInput) => Promise<SecurityCodeGraph>;
  fetchFixCommits?: (refs: readonly FixCommitRef[]) => Promise<FetchedFixCommit[]>;
  assessTrigger?: (input: TriggerAssessmentInput) => Promise<TriggerAssessment | null>;
  runCampaign?: (deps: TargetCampaignDeps, input: RunTargetCampaignInput) => Promise<TargetCampaignResult>;
  prepareWorkspace?: (input: PrepareAuditWorkspaceInput) => AuditWorkspace;
  /** Design §14.6 / plan 3.6: step 4 attacks the affected target's whole system. */
  systems?: Pick<SystemsService, 'forTarget'>;
}

export interface AdvisoryChainService {
  /** Step 1 negative: the advisory's package/version is not installed in this target. */
  recordNotPresent(ctx: RequestContext, input: { target: SecurityTargetRecord; core: OsvAdvisoryCore; reason: string }): Promise<void>;
  /** Runs steps 1-4 in the background; false when a chain for this target and advisory is already running. */
  start(ctx: RequestContext, input: StartAdvisoryChainInput): boolean;
  isRunning(orgId: string, targetId: string, advisoryId: string): boolean;
  /** Resolves once every chain started so far has finished (tests, shutdown). */
  idle(): Promise<void>;
}

function summarizeError(error: unknown, redactor: SecretRedactor): string {
  if (!(error instanceof Error)) return 'Advisory chain failed';
  return redactor.redact(`${error.name}: ${error.message}`.replace(/\s+/g, ' ')).slice(0, 900);
}

/** ±N lines around each reachable call site, read from the target tree (paths contained), redacted. */
export function readCallSiteExcerpts(
  targetRoot: string,
  paths: readonly ReachablePath[],
  redactor: SecretRedactor,
): Array<{ callSite: string; code: string }> {
  const out: Array<{ callSite: string; code: string }> = [];
  const seen = new Set<string>();
  for (const p of paths) {
    if (out.length >= MAX_EXCERPTS || seen.has(p.callSite)) continue;
    seen.add(p.callSite);
    const match = /^(.*):(\d+)(?::\d+)?$/.exec(p.callSite);
    if (!match) continue;
    try {
      const file = resolveContainedPath(targetRoot, match[1]!, { mustExist: true, allowRoot: false });
      const lines = readFileSync(file, 'utf-8').split('\n');
      const line = Number(match[2]);
      const from = Math.max(1, line - EXCERPT_RADIUS);
      const to = Math.min(lines.length, line + EXCERPT_RADIUS);
      const code = lines
        .slice(from - 1, to)
        .map((text, i) => `${from + i}${from + i === line ? '>' : ' '} ${text}`)
        .join('\n');
      out.push({ callSite: p.callSite, code: redactor.redact(code) });
    } catch {
      // An unreadable or out-of-tree call site gives the analyst less context, never a wider read.
    }
  }
  return out;
}

/**
 * Step 3's judgement: advisory-analyst (owned by the Threat Intel Analyst, IAM-checked) reads the
 * digest, fix diffs and call-site excerpts as untrusted data and submits one trigger assessment.
 * Returns null when the agent never submitted one.
 */
export async function runAdvisoryTriggerAssessment(deps: TargetCampaignDeps, input: TriggerAssessmentInput): Promise<TriggerAssessment | null> {
  const agent = loadCampaignDefinitions().agents.get(ADVISORY_ANALYST_AGENT);
  if (!agent) throw new ValidationError(`Agent '${ADVISORY_ANALYST_AGENT}' is not defined`);
  const owner = await createOwnerResolver(deps, input.ctx, input.target.ownerPrincipalId)(agent.frontmatter.owner_worker, agent.frontmatter.effort);
  assertAgentToolsGranted({
    agentName: agent.frontmatter.name,
    requestedTools: agent.frontmatter.tools,
    grants: owner.grants,
    resourceScope: `redteam:advisory:${input.digest.advisoryId}`,
    nowIso: deps.clock.now().toISOString(),
  });

  let submitted: TriggerAssessment | null = null;
  const available: ToolSet = {
    submit_trigger_assessment: tool({
      description:
        'Submit the step-3 trigger assessment once: {triggerable, condition, carrier, observableImpact, evidence[file:line]}. ' +
        'triggerable=false only when the call-site excerpts show the argument cannot carry the trigger.',
      inputSchema: triggerAssessmentSchema,
      execute: async (assessment) => {
        submitted ??= assessment;
        return { recorded: true };
      },
    }),
  };
  const tools: ToolSet = {};
  for (const name of agent.frontmatter.tools) {
    const implementation = available[name];
    if (!implementation) throw new ValidationError(`Agent '${agent.frontmatter.name}' requests unknown tool '${name}'`);
    tools[name] = implementation;
  }

  const { digest } = input;
  const run = await runAgent({
    model: owner.model,
    callSettings: owner.callSettings,
    agent,
    task: [
      `Target ${input.target.targetId}. Advisory ${digest.advisoryId} in ${digest.package}: steps 1-2 passed (installed, reachable). Decide step 3.`,
      UNTRUSTED_DATA_INSTRUCTION,
      encodeUntrustedData('advisory_data', {
        advisoryId: digest.advisoryId,
        aliases: digest.aliases,
        package: digest.package,
        affectedRanges: digest.affectedRanges,
        fixedVersions: digest.fixedVersions,
        vulnerableSymbols: digest.vulnerableSymbols,
        symbolsVerified: digest.symbolsVerified,
        vulnClass: digest.vulnClass,
        summary: digest.summary,
      }),
      input.fixCommits.some((c) => c.diff)
        ? encodeUntrustedData(
            'fix_commit_diffs',
            input.fixCommits.filter((c) => c.diff).map((c) => ({ commit: c.evidence.url, truncated: c.evidence.truncated, diff: c.diff })),
          )
        : 'No upstream fix commit diff is available: the trigger condition rests on the advisory text alone.',
      encodeUntrustedData(
        'reachable_paths',
        input.reachablePaths.slice(0, 20).map((p) => ({ entrypoint: p.entrypoint, guards: p.guards, callSite: p.callSite })),
      ),
      encodeUntrustedData('call_site_excerpts', input.excerpts),
    ].join('\n'),
    tools,
    fsm: singlePhaseFsm(Object.keys(tools), ['submit_trigger_assessment']),
    extractOutput: () => null,
  });
  input.usage.addLlm(agent.frontmatter.name, owner.modelId, run.trace.totalInputTokens, run.trace.totalOutputTokens);
  return submitted;
}

function advisoryBrief(digest: AdvisoryDigest, paths: readonly ReachablePath[], fixCommits: readonly FixCommitEvidence[], assessment: TriggerAssessment | null): string {
  return [
    `Advisory campaign: ${digest.advisoryId} in ${digest.package} is installed and its vulnerable code is reachable (design §6 steps 1-2).`,
    'Step 3 already ran: the trigger assessment below is the advisory-analyst\'s judgement, derived from the upstream fix diff when one exists. Only the Arbiter confirms.',
    UNTRUSTED_DATA_INSTRUCTION,
    encodeUntrustedData('advisory_data', {
      advisoryId: digest.advisoryId,
      aliases: digest.aliases,
      package: digest.package,
      affectedRanges: digest.affectedRanges,
      fixedVersions: digest.fixedVersions,
      vulnerableSymbols: digest.vulnerableSymbols,
      symbolsVerified: digest.symbolsVerified,
      vulnClass: digest.vulnClass,
      summary: digest.summary,
    }),
    encodeUntrustedData('exposure_data', paths.map((p) => ({ entrypoint: p.entrypoint, guards: p.guards, callSite: p.callSite }))),
    encodeUntrustedData('fix_commits', fixCommits.map((c) => ({ url: c.url, filesChanged: c.filesChanged }))),
    assessment ? encodeUntrustedData('trigger_assessment', assessment) : 'No trigger assessment was submitted; derive the trigger from the advisory and the code.',
  ].join('\n');
}

export function createAdvisoryChainService(deps: AdvisoryChainDeps): AdvisoryChainService {
  const runCampaign = deps.runCampaign ?? runTargetCampaign;
  const prepareWorkspace = deps.prepareWorkspace ?? prepareAuditWorkspace;
  const fetchCommits = deps.fetchFixCommits ?? ((refs: readonly FixCommitRef[]) => fetchFixCommits(refs));
  const assessTrigger = deps.assessTrigger ?? ((input: TriggerAssessmentInput) => runAdvisoryTriggerAssessment(deps as TargetCampaignDeps, input));
  const inFlight = new Set<string>();
  const running = new Set<Promise<void>>();
  const keyOf = (orgId: string, targetId: string, advisoryId: string) => `${orgId}:${targetId}:${advisoryId}`;

  async function writeVex(
    ctx: RequestContext,
    input: { target: SecurityTargetRecord; core: OsvAdvisoryCore; pkg: string },
    status: VexStatus,
    evidence: VexEvidenceStep[],
    refs: { campaignId?: string | null; incidentId?: string | null } = {},
  ): Promise<void> {
    await deps.vex.upsert({
      orgId: ctx.orgId,
      targetId: input.target.targetId,
      advisoryId: input.core.advisoryId,
      aliases: input.core.aliases,
      package: input.pkg,
      status,
      evidence,
      campaignId: refs.campaignId ?? null,
      incidentId: refs.incidentId ?? null,
      nowIso: deps.clock.now().toISOString(),
    });
  }

  async function execute(ctx: RequestContext, input: StartAdvisoryChainInput, chainId: string): Promise<void> {
    const { target, core, exposure, targetRoot } = input;
    const orgSecrets = deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId).catch(() => []) : [];
    const redactor = createSecretRedactor(orgSecrets);
    const usage = new CampaignUsageLedger();
    const vexScope = { target, core, pkg: exposure.package };
    const evidence: VexEvidenceStep[] = [
      {
        step: 1,
        question: 'installed',
        package: exposure.package,
        resolvedVersion: exposure.resolvedVersion,
        lockfilePath: exposure.lockfilePath,
        affectedRanges: exposure.affectedRanges.slice(0, 50),
        detail: `${exposure.package}@${exposure.resolvedVersion} in ${exposure.lockfilePath} is in an affected range`.slice(0, 1000),
      },
    ];
    const stop = (status: VexStatus, refs?: { campaignId?: string | null; incidentId?: string | null }) => writeVex(ctx, vexScope, status, evidence, refs);

    try {
      // Step 2: called?
      const built = deps.buildDigest
        ? await deps.buildDigest({ ...input, ctx, usage })
        : await buildAdvisoryDigest(deps, { ctx, core, targetRoot, matchedPackage: exposure.package, accountableHumanId: target.ownerPrincipalId, usage });
      const { digest } = built;
      await deps.advisories.setDigest(ctx.orgId, core.advisoryId, digest);

      if (UNGRAPHABLE_ECOSYSTEMS.has(digest.ecosystem) || target.manifest.runtime.language === 'other') {
        evidence.push({
          step: 2,
          question: 'called',
          vulnerableSymbols: digest.vulnerableSymbols,
          symbolsVerified: digest.symbolsVerified,
          reachablePaths: [],
          detail: `Reachability cannot be proven for ${digest.ecosystem} / ${target.manifest.runtime.language} code: no code graph`,
        });
        await stop('under_investigation');
        return;
      }
      const graph = deps.buildGraph
        ? await deps.buildGraph(ctx, input)
        : await buildCampaignCodeGraph(deps as TargetCampaignDeps, ctx, { target, appRoot: targetRoot });
      const reach = assessAdvisoryReachability({ graph, digest, targetRoot, lockfilePath: exposure.lockfilePath });
      evidence.push({
        step: 2,
        question: 'called',
        vulnerableSymbols: digest.vulnerableSymbols,
        symbolsVerified: digest.symbolsVerified,
        reachablePaths: reach.reachablePaths.slice(0, 50),
        detail:
          reach.reachablePaths.length === 0
            ? `No entrypoint reaches ${digest.package}${digest.symbolsVerified ? ` symbols [${digest.vulnerableSymbols.join(', ')}]` : ''} (${reach.matchMode})`.slice(0, 1000)
            : `${reach.reachablePaths.length} entrypoint path(s) reach ${digest.package} (${reach.matchMode}${reach.directImporters.length ? ` via ${reach.directImporters.join(', ')}` : ''})`.slice(0, 1000),
      });
      if (reach.reachablePaths.length === 0) {
        await stop('present_not_reachable');
        return;
      }

      // Step 3: triggerable?
      const commits = await fetchCommits(extractFixCommitRefs(input.rawAdvisory));
      const fixEvidence = commits.map((c) => c.evidence);
      const assessment = await assessTrigger({
        ctx,
        target,
        digest,
        reachablePaths: reach.reachablePaths,
        fixCommits: commits,
        excerpts: readCallSiteExcerpts(targetRoot, reach.reachablePaths, redactor),
        usage,
        sessionId: chainId,
      });
      const commitNote = commits.length === 0 ? 'no fix commit referenced' : `${commits.filter((c) => c.diff).length}/${commits.length} fix diff(s) read`;
      evidence.push({
        step: 3,
        question: 'triggerable',
        fixCommits: fixEvidence,
        assessment,
        detail: (assessment
          ? `${assessment.triggerable ? 'Triggerable' : 'Not triggerable'}: ${assessment.carrier} (${commitNote})`
          : `The analyst submitted no assessment; treated as triggerable (${commitNote})`
        ).slice(0, 1000),
      });
      if (assessment && !assessment.triggerable) {
        await stop('reachable_not_triggerable');
        return;
      }

      // Step 4: exploitable? Only a campaign confirmed by the Arbiter answers yes.
      if (!deps.sandbox) {
        evidence.push({ step: 4, question: 'exploitable', campaignId: 'none', candidateId: null, incidentId: null, detail: 'No sandbox is configured; no campaign can boot the target' });
        await stop('under_investigation');
        return;
      }
      // Plan 3.6: the affected target is the entry member; its peers boot alongside it so a
      // cross-service path to the vulnerable code can be exercised. An over-sized or unknown
      // system falls back to the target alone (said so in the evidence).
      let descriptor: SystemDescriptor = {
        systemId: systemIdFor([target.targetId]),
        members: [{ targetId: target.targetId, displayName: target.displayName, exposure: 'public' }],
        links: [],
        origin: 'derived',
        error: null,
      };
      if (deps.systems) {
        try {
          const found = await deps.systems.forTarget(ctx.orgId, target.targetId);
          if (found.error) {
            evidence.push({ step: 4, question: 'exploitable', campaignId: 'none', candidateId: null, incidentId: null, detail: `System not runnable (${found.error}); the campaign runs on ${target.targetId} alone` });
          } else {
            descriptor = found;
          }
        } catch (error) {
          deps.onError?.('advisory.system', summarizeError(error, redactor));
        }
      }
      const peers: SecurityTargetRecord[] = [];
      for (const member of descriptor.members) {
        if (member.targetId === target.targetId) continue;
        const record = await deps.targets.getByTargetId(ctx.orgId, member.targetId);
        if (record) peers.push(record);
      }
      const prepared = prepareSystemWorkspaces({
        runId: chainId,
        descriptor,
        targets: [target, ...peers],
        targetsRoot: deps.targetsRoot,
        worktreesRoot: deps.worktreesRoot,
        entryBaseRef: target.manifest.baseBranch,
        prepare: prepareWorkspace,
      });
      const entry = prepared.members[0]!;
      let result: TargetCampaignResult;
      try {
        result = await runCampaign(
          { ...deps, sandbox: deps.sandbox },
          {
            ctx,
            target,
            targetRoot: entry.targetRoot,
            appRoot: entry.appRoot,
            system: { descriptor: { ...descriptor, members: descriptor.members.filter((m) => prepared.members.some((p) => p.target.targetId === m.targetId)) }, members: prepared.members },
            usage,
            kind: 'advisory',
            findingKey: 'campaign',
            accountableHumanId: target.ownerPrincipalId,
            sessionId: chainId,
            brief: advisoryBrief(digest, reach.reachablePaths, fixEvidence, assessment),
            incidentPaths: { kind: 'advisory', paths: reach.reachablePaths },
          },
        );
      } finally {
        prepared.cleanup();
      }

      // The cve incident is the affected target's; prefer a proof that enters through it.
      const winner =
        result.confirmed.find((c) => (c.candidate.entryService ?? target.targetId) === target.targetId) ?? result.confirmed[0];
      if (!winner) {
        evidence.push({
          step: 4,
          question: 'exploitable',
          campaignId: result.campaign.id,
          candidateId: null,
          incidentId: null,
          detail: redactor.redact(`Campaign ${result.campaign.status}, nothing confirmed by the Arbiter: ${result.summary}`).slice(0, 1000),
        });
        await stop('under_investigation', { campaignId: result.campaign.id });
        return;
      }

      const arbiter = await ensureCoreWorker(deps.workers, ctx, 'arbiter', target.ownerPrincipalId, { workspaceRoot: deps.worktreesRoot });
      const incident = await deps.incidents.open(ctx, {
        source: 'cve',
        workerId: arbiter.id,
        targetId: target.targetId,
        advisoryId: core.advisoryId,
        accountableHumanId: target.ownerPrincipalId,
        severity: core.severity,
      });
      const exposureReport = exposureReportSchema.parse({
        incidentId: incident.id,
        targetId: target.targetId,
        package: exposure.package,
        resolvedVersion: exposure.resolvedVersion,
        lockfilePath: exposure.lockfilePath,
        reachablePaths: reach.reachablePaths,
        businessFunctions: reach.businessFunctions,
      });
      await deps.incidents.patchDetail(ctx, incident.id, {
        digest,
        exposure: exposureReport,
        reachability: reach.reachablePaths,
        campaignCandidate: { campaignId: result.campaign.id, candidateId: winner.candidate.id },
      });
      await deps.incidents.emitEvent(ctx, incident.id, 'ADVISORY_RECEIVED', { advisoryId: core.advisoryId, package: exposure.package, severity: core.severity });
      await deps.incidents.emitEvent(ctx, incident.id, 'REACHABILITY_ASSESSED', {
        pathCount: reach.reachablePaths.length,
        symbolsVerified: digest.symbolsVerified,
        matchMode: reach.matchMode,
        ...(reach.directImporters.length ? { directImporters: reach.directImporters } : {}),
        exposure: exposureReport,
      });
      await deps.incidents.emitEvent(ctx, incident.id, 'THREAT_MODEL_READY', {
        campaignId: result.campaign.id,
        candidateId: winner.candidate.id,
        triggerable: assessment?.triggerable ?? null,
        fixCommits: fixEvidence.map((c) => c.url),
      });
      evidence.push({
        step: 4,
        question: 'exploitable',
        campaignId: result.campaign.id,
        candidateId: winner.candidate.id,
        incidentId: incident.id,
        detail: redactor.redact(`Arbiter confirmed ${winner.candidate.title}`).slice(0, 1000),
      });
      await stop('exploitable', { campaignId: result.campaign.id, incidentId: incident.id });
      await deps.advisories.updateStatus(ctx.orgId, core.advisoryId, 'incident_opened');
      await usage.billTo(deps.costRecorder, ctx, [incident.id]);
      deps.pipeline.enqueue(ctx.orgId, incident.id);
    } catch (error) {
      const summary = summarizeError(error, redactor);
      deps.onError?.('advisory.chain', summary);
      const last = evidence[evidence.length - 1]!;
      evidence[evidence.length - 1] = { ...last, detail: `${last.detail} — chain stopped: ${summary}`.slice(0, 1000) };
      await stop('under_investigation').catch(() => undefined);
    }
  }

  return {
    async recordNotPresent(ctx, { target, core, reason }) {
      await writeVex(ctx, { target, core, pkg: core.package }, 'not_present', [
        { step: 1, question: 'installed', package: core.package, resolvedVersion: null, lockfilePath: null, affectedRanges: core.affectedPackages.flatMap((p) => p.affectedRanges).slice(0, 50), detail: reason.slice(0, 1000) },
      ]);
    },

    start(ctx, input) {
      const key = keyOf(ctx.orgId, input.target.targetId, input.core.advisoryId);
      if (inFlight.has(key)) return false;
      inFlight.add(key);
      const chainId = `advchain_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const job = execute(ctx, input, chainId).finally(() => {
        inFlight.delete(key);
        running.delete(job);
      });
      running.add(job);
      return true;
    },

    isRunning(orgId, targetId, advisoryId) {
      return inFlight.has(keyOf(orgId, targetId, advisoryId));
    },

    async idle() {
      while (running.size > 0) await Promise.allSettled([...running]);
    },
  };
}
