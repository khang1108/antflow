import type { RequestContext } from '../../core/context';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { BlackboardEntry, Campaign, FindingCandidate } from '../../contracts/campaign';
import type { JudgeRequestRecord, JudgeSessionRecord } from '../../contracts/judge';
import type { CampaignListFilter, CampaignRepository } from '../../workforce/harness/campaign/campaign.repository';
import type { AgentCostSummary, CampaignAgentRun, CampaignAgentRunRepository } from '../../workforce/harness/campaign/campaignAgentRuns.repository';
import type { CampaignBlackboardRepository } from '../../workforce/harness/campaign/campaignBlackboard';
import type { CampaignToolCall, CampaignToolCallRepository } from '../../workforce/harness/campaign/campaignToolCalls.repository';
import type { JudgeEvidenceRepository } from '../../workforce/roles/arbiter/judgeEvidence.repository';

/** A principal the campaign acquired: name, owner member and owned objects; never a credential. */
export interface CampaignPrincipalView {
  name: string;
  description: string;
  service: string | null;
  ownedObjects: string[];
}

/** Every judge session on a candidate, with the recorded requests it cited (redacted, placeholders). */
export interface CandidateJudgeView {
  session: JudgeSessionRecord;
  citedRequests: JudgeRequestRecord[];
}

export interface CampaignDetailView {
  campaign: Campaign;
  entries: BlackboardEntry[];
  candidates: FindingCandidate[];
  /** Plan 6.12: structured views next to the raw blackboard. */
  agentRuns: CampaignAgentRun[];
  principals: CampaignPrincipalView[];
  hypotheses: Array<Record<string, string>>;
  judgeSessions: Record<string, CandidateJudgeView[]>;
}

export interface CampaignViewService {
  listByTarget(ctx: RequestContext, targetId: string): Promise<Campaign[]>;
  /** Org-wide list (plan 6.12), filterable by target, system, kind and status. */
  list(ctx: RequestContext, filter: CampaignListFilter): Promise<Campaign[]>;
  get(ctx: RequestContext, campaignId: string): Promise<CampaignDetailView>;
  /** Plan 7.7: per-agent cost under each owner worker, across the org's campaigns. */
  agentCosts(ctx: RequestContext): Promise<AgentCostSummary[]>;
  /** Every tool call one agent run of the campaign made, in step order (stored redacted and masked). */
  toolCalls(ctx: RequestContext, campaignId: string, runId: string): Promise<CampaignToolCall[]>;
}

const PLACEHOLDER = /^\s*(Bearer\s+)?\{\{principal:[a-z0-9_]+\}\}\s*$/i;

/** Stored exploits carry real principal credentials; the browser only ever sees placeholders. */
function scrubCandidate(candidate: FindingCandidate): FindingCandidate {
  return {
    ...candidate,
    exploit: {
      ...candidate.exploit,
      requests: candidate.exploit.requests.map((request) => ({
        ...request,
        ...(request.headers
          ? {
              headers: Object.fromEntries(
                Object.entries(request.headers).map(([name, value]) => [name, PLACEHOLDER.test(value) ? value : '[redacted]']),
              ),
            }
          : {}),
      })),
    },
  };
}

/** Read-only campaign blackboard for the engineer (design §10): campaign, entries, candidates. */
export function createCampaignViewService(deps: {
  campaigns: CampaignRepository;
  blackboard: CampaignBlackboardRepository;
  agentRuns?: Pick<CampaignAgentRunRepository, 'listByCampaign' | 'costsByAgent'>;
  judgeEvidence?: Pick<JudgeEvidenceRepository, 'listSessionsByCandidate' | 'listRequests'>;
  toolCalls?: Pick<CampaignToolCallRepository, 'listByRun'>;
  collectOrgSecrets: (orgId: string) => Promise<string[]>;
}): CampaignViewService {
  async function judgeViews(orgId: string, candidates: readonly FindingCandidate[]): Promise<Record<string, CandidateJudgeView[]>> {
    const out: Record<string, CandidateJudgeView[]> = {};
    if (!deps.judgeEvidence) return out;
    for (const candidate of candidates) {
      const sessions = await deps.judgeEvidence.listSessionsByCandidate(orgId, candidate.id);
      out[candidate.id] = await Promise.all(
        sessions.map(async (session) => {
          const requests = await deps.judgeEvidence!.listRequests(orgId, session.id);
          return { session, citedRequests: requests.filter((r) => session.citedRequestIds.includes(r.id)) };
        }),
      );
    }
    return out;
  }

  return {
    async agentCosts(ctx) {
      return deps.agentRuns ? deps.agentRuns.costsByAgent(ctx.orgId) : [];
    },
    async listByTarget(ctx, targetId) {
      return deps.campaigns.listByTarget(ctx.orgId, targetId, 20);
    },
    list(ctx, filter) {
      return deps.campaigns.list(ctx.orgId, filter);
    },
    async toolCalls(ctx, campaignId, runId) {
      // Resolves the campaign inside the org first: an unknown or foreign campaign is a 404, never an empty list.
      await deps.campaigns.get(ctx.orgId, campaignId);
      if (!deps.toolCalls) return [];
      const [calls, secrets] = await Promise.all([deps.toolCalls.listByRun(ctx.orgId, campaignId, runId), deps.collectOrgSecrets(ctx.orgId)]);
      // Stored redacted already; redact again with today's secrets (a key added after the run).
      return createSecretRedactor(secrets).redactObject(calls);
    },
    async get(ctx, campaignId) {
      const campaign = await deps.campaigns.get(ctx.orgId, campaignId);
      const [entries, candidates, recipes, agentRuns, secrets] = await Promise.all([
        deps.blackboard.listEntries(ctx.orgId, campaignId),
        deps.blackboard.listCandidates(ctx.orgId, campaignId),
        deps.blackboard.listPrincipalRecipes(ctx.orgId, campaignId),
        deps.agentRuns ? deps.agentRuns.listByCampaign(ctx.orgId, campaignId) : Promise.resolve([]),
        deps.collectOrgSecrets(ctx.orgId),
      ]);
      const redactor = createSecretRedactor(secrets);
      return redactor.redactObject({
        campaign,
        entries,
        candidates: candidates.map(scrubCandidate),
        agentRuns,
        // Names and owned objects only: recipe steps and header templates stay server-side.
        principals: recipes.map((r) => ({ name: r.name, description: r.description, service: r.service ?? null, ownedObjects: r.ownedObjects })),
        hypotheses: campaign.playbookRuns.flatMap((run) => run.dynamicCells),
        judgeSessions: await judgeViews(ctx.orgId, candidates),
      });
    },
  };
}
