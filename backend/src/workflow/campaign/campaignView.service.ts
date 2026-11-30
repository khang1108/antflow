import type { RequestContext } from '../../core/context';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { BlackboardEntry, Campaign, FindingCandidate } from '../../contracts/campaign';
import type { CampaignRepository } from '../../workforce/harness/campaign/campaign.repository';
import type { CampaignBlackboardRepository } from '../../workforce/harness/campaign/campaignBlackboard';

export interface CampaignDetailView {
  campaign: Campaign;
  entries: BlackboardEntry[];
  candidates: FindingCandidate[];
}

export interface CampaignViewService {
  listByTarget(ctx: RequestContext, targetId: string): Promise<Campaign[]>;
  get(ctx: RequestContext, campaignId: string): Promise<CampaignDetailView>;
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
  collectOrgSecrets: (orgId: string) => Promise<string[]>;
}): CampaignViewService {
  return {
    async listByTarget(ctx, targetId) {
      return deps.campaigns.listByTarget(ctx.orgId, targetId, 20);
    },
    async get(ctx, campaignId) {
      const campaign = await deps.campaigns.get(ctx.orgId, campaignId);
      const [entries, candidates, secrets] = await Promise.all([
        deps.blackboard.listEntries(ctx.orgId, campaignId),
        deps.blackboard.listCandidates(ctx.orgId, campaignId),
        deps.collectOrgSecrets(ctx.orgId),
      ]);
      const redactor = createSecretRedactor(secrets);
      return redactor.redactObject({ campaign, entries, candidates: candidates.map(scrubCandidate) });
    },
  };
}
