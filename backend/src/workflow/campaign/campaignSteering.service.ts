import { z } from 'zod';
import { ValidationError } from '../../core/errors';
import type { RequestContext } from '../../core/context';
import type { AuditRepository } from '../../core/auditRepository';
import type { Clock } from '../../core/security';
import type { Campaign } from '../../contracts/campaign';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { CampaignRepository } from '../../workforce/harness/campaign/campaign.repository';
import type { CampaignBlackboardRepository } from '../../workforce/harness/campaign/campaignBlackboard';

/**
 * Design §10 row 4 / §10.1: live steering of a running campaign by an authenticated human.
 * - A hint enters the blackboard as `human_hint`, authored `human:<principalId>`, redacted first.
 *   Agents read it as guidance; nothing in code reads it as permission (hints never relax
 *   guardrails: sandbox only, scope and rules of engagement still enforced).
 * - pause / resume / stop and per-agent stop change only the control state the runner reads
 *   between agent steps.
 * Every change is an AuditEvent.
 */

export const campaignHintBodySchema = z.object({ text: z.string().trim().min(1).max(2000) }).strict();
export const campaignAgentParamsSchema = z.object({
  id: z.string().trim().min(1).max(120),
  agent: z.string().trim().regex(/^[a-z][a-z0-9-]{0,79}$/),
});

export type SteeringAction = 'pause' | 'resume' | 'stop';

export interface CampaignSteeringService {
  hint(ctx: RequestContext, campaignId: string, text: string): Promise<{ entryId: string }>;
  control(ctx: RequestContext, campaignId: string, action: SteeringAction): Promise<Campaign>;
  stopAgent(ctx: RequestContext, campaignId: string, agent: string): Promise<Campaign>;
}

const ACTIVE = new Set(['planning', 'running', 'awaiting_confirmation']);

export function createCampaignSteeringService(deps: {
  campaigns: CampaignRepository;
  blackboard: Pick<CampaignBlackboardRepository, 'appendEntry'>;
  audits: Pick<AuditRepository, 'append'>;
  clock: Clock;
  collectOrgSecrets: (orgId: string) => Promise<string[]>;
}): CampaignSteeringService {
  async function active(ctx: RequestContext, campaignId: string): Promise<Campaign> {
    const campaign = await deps.campaigns.get(ctx.orgId, campaignId);
    if (!ACTIVE.has(campaign.status)) throw new ValidationError(`Campaign ${campaignId} is ${campaign.status}; only a running campaign can be steered`);
    return campaign;
  }
  const audit = (ctx: RequestContext, campaignId: string, action: string, evidence: Record<string, unknown>) =>
    deps.audits.append(ctx, { action, targetType: 'campaign', targetId: campaignId, outcome: 'success', evidence });

  return {
    async hint(ctx, campaignId, rawText) {
      await active(ctx, campaignId);
      const { text } = campaignHintBodySchema.parse({ text: rawText });
      // §10.1: feedback and hint text pass the secret redactor before entering any prompt.
      const redacted = createSecretRedactor(await deps.collectOrgSecrets(ctx.orgId)).redact(text);
      const entry = await deps.blackboard.appendEntry(ctx, {
        campaignId,
        authorAgent: `human:${ctx.actorId}`,
        kind: 'human_hint',
        body: `Guidance from a human security engineer (it never changes scope, rules of engagement or any guardrail): ${redacted}`,
        relatedPlaybookId: null,
      });
      await audit(ctx, campaignId, 'campaign.hint_added', { entryId: entry.id, chars: redacted.length });
      return { entryId: entry.id };
    },

    async control(ctx, campaignId, action) {
      const campaign = await active(ctx, campaignId);
      if (campaign.control === 'stop_requested') throw new ValidationError('The campaign is already stopping');
      const control = action === 'pause' ? 'paused' : action === 'resume' ? 'run' : 'stop_requested';
      const nowIso = deps.clock.now().toISOString();
      const updated = await deps.campaigns.update(ctx.orgId, campaignId, { control }, nowIso);
      await audit(ctx, campaignId, `campaign.${action}`, { from: campaign.control, to: control });
      return updated;
    },

    async stopAgent(ctx, campaignId, agent) {
      const campaign = await active(ctx, campaignId);
      if (campaign.stoppedAgents.includes(agent)) return campaign;
      const nowIso = deps.clock.now().toISOString();
      const updated = await deps.campaigns.update(ctx.orgId, campaignId, { stoppedAgents: [...campaign.stoppedAgents, agent].slice(0, 40) }, nowIso);
      await audit(ctx, campaignId, 'campaign.agent_stopped', { agent });
      return updated;
    },
  };
}
