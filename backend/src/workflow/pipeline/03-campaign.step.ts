import { NotFoundError, ValidationError } from '../../core/errors';
import type { RequestContext } from '../../core/context';
import type { IncidentPipelineStep, StepOutcome } from './incidentPipeline';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../engine/guardrails/dataBoundary';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { removeFindingWorktree } from '../../platform/targets/targetRegistry';
import { ensureCoreWorker } from '../../platform/workers/coreWorkers';
import { recordFrozenOracle } from '../../workforce/roles/arbiter/arbiter';
import { assessImpact, type ImpactAssessment } from '../../workforce/roles/arbiter/impactModel';
import {
  resolveExploitSubject,
  subjectLabel,
  subjectReachablePaths,
  subjectSeverity,
  subjectVulnClass,
  type ExploitSubject,
} from '../../workforce/harness/exploitSubject';
import type { CampaignKind, CampaignStatus, CampaignCellResult, FindingCandidate } from '../../contracts/campaign';
import { vulnClassSchema, type FrozenImpactOracle, type VariantScenario, type VulnClass } from '../../contracts/incident';
import type { IncidentRecord } from '../incident/incidents.repository';
import type { IncidentService } from '../incident/incidents.service';
import {
  loadCampaignDefinitions,
  reconfirmCandidate,
  runTargetCampaign,
  type TargetCampaignDeps,
} from '../campaign/targetCampaign';
import { prepareFindingWorktree } from './findingWorktree';
import { withPatchedSystemScope } from './patchJudgeScope';
import { prepareAuditWorkspace } from '../signals/audit/audits.service';

export type CampaignStepDeps = TargetCampaignDeps;

export function unconfirmedIncidentStatus(status: CampaignStatus, outcomes: CampaignCellResult['outcome'][]) {
  if (status === 'failed' || status === 'cancelled') return status;
  const applicable = outcomes.filter(outcome => outcome !== 'not_applicable');
  if (status === 'closed_clean' && applicable.length > 0 && applicable.every(outcome => outcome === 'probed_negative')) {
    return 'not_exploitable';
  }
  return 'inconclusive';
}

const AUTHZ_CLASS = /bola|idor|authz|authori[sz]ation|access.control|privilege|auth/i;

/** Red names the class in free text; the finding needs the incident model's fixed vuln class. */
export function findingVulnClass(candidateClass: string): VulnClass {
  const exact = vulnClassSchema.safeParse(candidateClass.trim().toLowerCase());
  if (exact.success) return exact.data;
  if (AUTHZ_CLASS.test(candidateClass)) return 'auth_bypass';
  return 'other';
}

function campaignKindFor(source: string | undefined): CampaignKind {
  if (source === 'audit') return 'audit';
  if (source === 'runtime') return 'runtime';
  return 'advisory';
}

/** red-lead's context: what the incident already proved. Advisory text is untrusted OSV data. */
function campaignBrief(incident: IncidentRecord, subject: ExploitSubject): string {
  const paths = subjectReachablePaths(subject).map((p) => ({ entrypoint: p.entrypoint, guards: p.guards, callSite: p.callSite }));
  if (subject.kind === 'advisory') {
    const { digest } = subject;
    return [
      `Incident ${incident.id}: advisory ${digest.advisoryId} in ${digest.package} is installed and its vulnerable code is reachable.`,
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
      encodeUntrustedData('exposure_data', paths),
    ].join('\n');
  }
  const { hypothesis } = subject;
  return [
    `Incident ${incident.id}: ${subjectLabel(subject)} — verify this hypothesis through the app's own routes.`,
    UNTRUSTED_DATA_INSTRUCTION,
    encodeUntrustedData('hypothesis_data', {
      title: hypothesis.title,
      cweId: hypothesis.cweId,
      attackVector: hypothesis.attackVector,
      affectedFiles: hypothesis.affectedFiles,
      reachablePaths: paths,
    }),
  ].join('\n');
}

interface ConfirmedForIncident {
  candidate: FindingCandidate;
  oracle: FrozenImpactOracle;
  exploit: VariantScenario;
  campaignId: string;
  /** The arbiter-judge session that confirmed the candidate. */
  judgeSessionId: string;
}

/**
 * Pipeline step "exploit", Red Team Engine v2, and the pipeline's first step (it takes `received`
 * incidents to `triaging`). Two entries:
 * - an incident a campaign opened for one confirmed candidate (Flow B audit, Flow A advisory
 *   chain): the Arbiter replays that candidate once more on a fresh instance of this incident's
 *   own worktree;
 * - a hypothesis incident (runtime anomaly, threat bulletin): a campaign runs the matching verify
 *   playbook over the hypothesis's entry points.
 * Either way only an arbiter-judge `confirmed` session confirms, and the incident ends in the state
 * contain/engagement/rollout/publish expect.
 */
export function createCampaignStep(deps: CampaignStepDeps): IncidentPipelineStep {
  // Validated at wiring time: an invalid agent or playbook file fails boot, not a live incident.
  loadCampaignDefinitions();

  return {
    name: 'exploit',
    appliesTo: ['received', 'triaging', 'exploiting'],
    async run({ ctx, incident: received, incidents }) {
      let incident = received;
      if (incident.status === 'received') {
        // Design §6: an advisory incident exists only once the advisory chain's campaign confirmed
        // an exploit, so it always carries that candidate. One without it predates the chain.
        if (incident.source === 'cve' && !incident.detail.campaignCandidate) {
          return { kind: 'terminal', status: 'failed', reason: 'Advisory incident was not opened by the advisory chain (no confirmed campaign candidate)' };
        }
        // A hypothesis incident (threat bulletin, runtime anomaly): validate the subject (paths stay
        // inside the target) and record its entry points as the reachable paths.
        const ref = incident.detail.campaignCandidate;
        let label = ref ? `campaign candidate ${ref.candidateId}` : '';
        if (!ref) {
          const subject = resolveExploitSubject(incident);
          label = subjectLabel(subject);
          await incidents.patchDetail(ctx, incident.id, { reachability: subjectReachablePaths(subject) });
        }
        incident = await incidents.transition(ctx, incident.id, 'triaging', {
          reason: `Triaging ${incident.source} ${label}`.slice(0, 1000),
        });
      }
      const target = await deps.targets.getByTargetId(ctx.orgId, incident.targetId);
      if (!target) throw new NotFoundError(`Target '${incident.targetId}' is not registered`);
      const targetRoot = resolveContainedPath(deps.targetsRoot, incident.targetId, { mustExist: true, allowRoot: false });
      const red = await ensureCoreWorker(deps.workers, ctx, 'red-team-verifier', incident.accountableHumanId, {
        workspaceRoot: deps.worktreesRoot,
      });
      const campaignRef = incident.detail.campaignCandidate;
      const candidate = campaignRef ? await loadConfirmedCandidate(deps, ctx.orgId, campaignRef) : null;
      const subject = candidate ? null : resolveExploitSubject(incident);

      const startReason = candidate
        ? `Arbiter re-confirms campaign candidate ${candidate.id} on a fresh instance`
        : `Red-team campaign over ${subjectReachablePaths(subject!).length} reachable path(s)`;
      if (incident.status === 'triaging') {
        await incidents.transition(ctx, incident.id, 'exploiting', {
          reason: startReason,
          evidence: { step: 'exploit', engine: 'red-team-v2', workerId: red.id },
        });
      } else {
        await incidents.emitEvent(ctx, incident.id, 'NODE_STARTED', { step: 'exploit', engine: 'red-team-v2', workerId: red.id });
      }

      const vulnClass = candidate ? findingVulnClass(candidate.vulnClass) : subjectVulnClass(subject!);
      const findingKey = `${vulnClass}-1`;
      const prepared = prepareFindingWorktree(deps, incident.id, findingKey, targetRoot, target.manifest.baseBranch);
      const scope = { target, targetRoot, appRoot: prepared.appRoot, billingIncidentId: incident.id };
      let keepWorktree = false;
      try {
        let confirmed: ConfirmedForIncident | null = null;
        let unconfirmedStatus: 'inconclusive' | 'not_exploitable' | 'failed' | 'cancelled' = 'inconclusive';
        let reason: string;

        if (candidate && campaignRef) {
          // A system campaign's principals were registered on whichever member issues credentials
          // (often not the incident's own service), so the runtime must hold the campaign's whole
          // frozen membership; the incident's member runs from its finding worktree.
          const campaign = await deps.campaigns.get(ctx.orgId, campaignRef.campaignId);
          const verdict =
            campaign.members.length > 1
              ? await withPatchedSystemScope(
                  {
                    ctx,
                    campaign,
                    patched: { targetId: incident.targetId, appRoot: prepared.appRoot },
                    targets: deps.targets,
                    targetsRoot: deps.targetsRoot,
                    worktreesRoot: deps.worktreesRoot,
                    prepare: prepareAuditWorkspace,
                    links: [],
                  },
                  (system) =>
                    reconfirmCandidate(deps, {
                      ctx,
                      target: system.entry.target,
                      targetRoot: system.entry.targetRoot,
                      appRoot: system.entry.appRoot,
                      system: system.system,
                      billingIncidentId: incident.id,
                      findingKey,
                      candidate,
                    }),
                )
              : await reconfirmCandidate(deps, { ctx, ...scope, findingKey, candidate });
          if (verdict.accepted) {
            confirmed = {
              candidate,
              oracle: verdict.oracle,
              exploit: verdict.exploit,
              campaignId: campaignRef.campaignId,
              judgeSessionId: verdict.judgeSessionId,
            };
          }
          reason = verdict.accepted ? '' : `Arbiter could not reproduce campaign candidate ${candidate.id}: ${verdict.reason}`;
        } else {
          const result = await runTargetCampaign(deps, {
            ctx,
            ...scope,
            kind: campaignKindFor(incident.source),
            findingKey,
            accountableHumanId: incident.accountableHumanId,
            sessionId: incident.sessionId,
            brief: campaignBrief(incident, subject!),
            incidentPaths: { kind: subject!.kind, paths: subjectReachablePaths(subject!) },
            onAgentTrace: async ({ agent, workerId, modelId, playbookId, trace }) => {
              await incidents.emitEvent(ctx, incident.id, 'AGENT_ATTEMPT_TRACE', {
                role: agent,
                workerId,
                modelId,
                findingKey,
                ...(playbookId ? { playbookId } : {}),
                ...trace,
              });
            },
          });
          const winner = result.confirmed[0];
          if (winner) confirmed = { ...winner, campaignId: result.campaign.id };
          const { status, playbookRuns } = result.campaign;
          unconfirmedStatus = unconfirmedIncidentStatus(status, playbookRuns.flatMap(run =>
            run.cellResults.map(cell => cell.outcome),
          ));
          reason = `Campaign ${result.campaign.id} (${result.campaign.status}): ${result.summary}`;
        }

        if (!confirmed) {
          return { kind: 'terminal', status: unconfirmedStatus, reason: reason.slice(0, 1000) };
        }
        // §14.8: system, entry member and its exposure (from the judge's measured facts).
        const campaign = await deps.campaigns.get(ctx.orgId, confirmed.campaignId);
        const session = deps.judgeEvidence ? await deps.judgeEvidence.getSession(ctx.orgId, confirmed.judgeSessionId) : null;
        const entryServiceId = confirmed.candidate.entryService ?? incident.targetId;
        const system = {
          systemId: campaign.systemId ?? undefined,
          entryServiceId,
          entryExposure:
            session?.facts?.entryExposure ?? campaign.members.find((m) => m.targetId === entryServiceId)?.exposure ?? undefined,
        };
        // Design §8: severity is computed from the judge's measured facts and the field classes in
        // its recorded responses, never chosen by a model. No facts (judge evidence unavailable)
        // keeps the deterministic fallback chain below.
        const impact: ImpactAssessment | null =
          session?.facts && deps.judgeEvidence
            ? assessImpact({
                facts: session.facts,
                entryExposure: system.entryExposure ?? 'public',
                recordedResponses: (await deps.judgeEvidence.listRequests(ctx.orgId, session.id)).map((r) => JSON.stringify(r.response ?? null)),
              })
            : null;
        if (!campaignRef) {
          // A hypothesis incident now names the candidate that confirmed it, like Flow A/B incidents.
          await incidents.patchDetail(ctx, incident.id, {
            campaignCandidate: { campaignId: confirmed.campaignId, candidateId: confirmed.candidate.id },
          });
        }
        const outcome = await recordConfirmedFinding(incidents, ctx, incident, {
          system,
          confirmed,
          findingKey,
          branchName: prepared.worktree.branchName,
          redWorkerId: red.id,
          impact,
          fallbackSeverity: subject ? subjectSeverity(subject) : confirmed.candidate.severity,
        });
        keepWorktree = true;
        return outcome;
      } finally {
        if (!keepWorktree) removeFindingWorktree(prepared.repoRoot, prepared.worktree);
      }
    },
  };
}

async function loadConfirmedCandidate(
  deps: CampaignStepDeps,
  orgId: string,
  ref: { campaignId: string; candidateId: string },
): Promise<FindingCandidate> {
  const candidates = await deps.blackboard.listCandidates(orgId, ref.campaignId);
  const candidate = candidates.find((c) => c.id === ref.candidateId);
  if (!candidate) throw new NotFoundError(`Campaign candidate ${ref.candidateId} not found in ${ref.campaignId}`);
  if (candidate.status !== 'confirmed') {
    throw new ValidationError(`Campaign candidate ${ref.candidateId} is '${candidate.status}', not confirmed`);
  }
  return candidate;
}

async function recordConfirmedFinding(
  incidents: IncidentService,
  ctx: RequestContext,
  incident: IncidentRecord,
  input: {
    confirmed: ConfirmedForIncident;
    findingKey: string;
    branchName: string;
    redWorkerId: string;
    fallbackSeverity: FindingCandidate['severity'];
    impact: ImpactAssessment | null;
    system: { systemId?: string; entryServiceId: string; entryExposure?: 'public' | 'internal' };
  },
): Promise<StepOutcome> {
  const { candidate, oracle, exploit, campaignId, judgeSessionId } = input.confirmed;
  const finding = await incidents.attachFinding(ctx, incident.id, {
    findingKey: input.findingKey,
    title: `${candidate.title} in ${incident.targetId}`.slice(0, 240),
    vulnClass: findingVulnClass(candidate.vulnClass),
    severity: input.impact?.severity ?? incident.severity ?? candidate.severity ?? input.fallbackSeverity,
    branchName: input.branchName,
    oracle,
    ...(input.system.systemId ? { systemId: input.system.systemId } : {}),
    entryServiceId: input.system.entryServiceId,
    ...(input.system.entryExposure ? { entryExposure: input.system.entryExposure } : {}),
  });
  await recordFrozenOracle(incidents, ctx, incident.id, oracle);
  await incidents.patchDetail(ctx, incident.id, {
    winningExploit: { findingId: input.findingKey, round: 0, exploit },
  });
  await incidents.transition(ctx, incident.id, 'contained_remediating', {
    reason: `Red-team campaign ${campaignId}: the arbiter-judge confirmed ${candidate.title} (session ${judgeSessionId})`,
    containmentMode: 'none',
    containmentNote: 'Exploit confirmed; deriving gateway containment',
    evidence: {
      findingId: finding.id,
      findingKey: input.findingKey,
      campaignId,
      playbookId: candidate.playbookId,
      candidateId: candidate.id,
      judgeSessionId,
      systemId: input.system.systemId ?? null,
      entryServiceId: input.system.entryServiceId,
      entryExposure: input.system.entryExposure ?? null,
      controls: candidate.controls.map((c) => c.id),
      exploitId: exploit.id,
      requestCount: exploit.requests.length,
      impactCheckSha256: oracle.scriptSha256,
      ...(input.impact
        ? { impact: { severity: input.impact.severity, score: input.impact.score, reasons: input.impact.reasons, exposedFieldClasses: input.impact.exposedFieldClasses, successRate: input.impact.successRate } }
        : {}),
      branchName: input.branchName,
      workerId: input.redWorkerId,
    },
  });
  return { kind: 'continue' };
}
