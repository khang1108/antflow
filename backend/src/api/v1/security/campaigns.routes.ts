import { z } from 'zod';
import { NotFoundError } from '../../../core/errors';
import { activationStatusSchema, activationSubjectKindSchema, decideActivationBodySchema } from '../../../platform/governance/activationRequests';
import { suppressionStatusSchema } from '../../../workflow/campaign/suppression';
import { recordFindingFeedbackBodySchema } from '../../../workflow/incident/findingFeedback.schemas';
import { skillVersionStatusSchema } from '../../../workforce/skills/skillVersions.repository';
import { reportMissedBugBodySchema } from '../../../workflow/campaign/missedBugs.service';
import { reviewVexBodySchema, vexListQuerySchema } from '../../../workflow/campaign/vex.service';
import { campaignKindSchema, campaignStatusSchema } from '../../../contracts/campaign';
import { agentCatalog, playbookCatalog } from '../../../workflow/campaign/catalog.service';
import { effectiveAgentSetting } from '../../../platform/agents/agentSettings.service';
import { campaignAgentParamsSchema, campaignHintBodySchema } from '../../../workflow/campaign/campaignSteering.service';

const campaignRunParamsSchema = z.object({
  id: z.string().trim().min(1).max(120),
  runId: z.string().trim().regex(/^car_[0-9a-f-]{36}$/),
});
import { ENGINEER_ROLES, incidentIdParamsSchema, responseRedactor, targetIdParamsSchema, toCtx, type SecurityRouteRegistrar } from './shared';

const campaignListQuerySchema = z.object({
  targetId: z.string().trim().min(1).max(120).optional(),
  systemId: z.string().trim().min(1).max(120).optional(),
  kind: campaignKindSchema.optional(),
  status: campaignStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const activationListQuerySchema = z.object({
  subjectKind: activationSubjectKindSchema.optional(),
  status: activationStatusSchema.optional(),
});
const idParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });
const declareInvariantBodySchema = z.object({ statement: z.string().trim().min(1).max(1000) }).strict();

/**
 * Engineer-in-the-loop surface (design §10, Phase 8): finding feedback, business invariants
 * (declare → operationalize → review), and the read-only campaign blackboard.
 */
export const registerCampaignRoutes: SecurityRouteRegistrar = (app, options) => {
  const { agentSettings, findingFeedback, businessInvariants, campaignViews, campaignSteering, rulesOfEngagement, skillImprovement, suppressions, playbookVersions, activationRequests, missedBugs, vex } = options;
  const engineerOnly = { preHandler: options.requireRoles(...ENGINEER_ROLES) };

  // Design §10 row 2: rules of engagement per target, enforced on every campaign and judge probe.
  if (rulesOfEngagement) {
    app.get('/targets/:id/rules-of-engagement', async (request) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      return rulesOfEngagement.get(toCtx(request), id);
    });
    app.put('/targets/:id/rules-of-engagement', { preHandler: options.requireRoles(...ENGINEER_ROLES) }, async (request) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      return rulesOfEngagement.put(toCtx(request), id, request.body);
    });
  }

  // Plan 6.12: what the engine ships, with each agent's effective org setting. Prompts are not secret.
  app.get('/agents', async (request) => {
    const settings = agentSettings ? await agentSettings.list(toCtx(request)) : [];
    return {
      agents: agentCatalog().map((agent) => {
        const effective = effectiveAgentSetting(settings, agent);
        return {
          ...agent,
          setting: {
            modelId: effective.model?.modelId ?? null,
            providerConfigId: effective.model?.providerConfigId ?? null,
            effortCeiling: effective.effortCeiling,
            enabled: effective.enabled,
            disabledBy: effective.disabledBy,
          },
        };
      }),
    };
  });
  // Agents-not-workers §3.4: team defaults and per-agent overrides. Writes are org_admin only (service).
  if (agentSettings) {
    app.get('/agent-settings', async (request) => ({ settings: await agentSettings.list(toCtx(request)) }));
    app.put('/agent-settings', async (request) => agentSettings.update(toCtx(request), request.body));
  }
  // Plan 6.9: each playbook with the org's versions; the active one (if any) is what campaigns use.
  app.get('/playbooks', async (request) => {
    const versions = playbookVersions ? await playbookVersions.list(toCtx(request)) : [];
    return {
      playbooks: playbookCatalog().map((entry) => {
        const own = versions.filter((v) => v.playbookId === entry.id);
        return { ...entry, activeVersion: own.find((v) => v.status === 'active')?.version ?? entry.shippedVersion, versions: own };
      }),
    };
  });

  if (playbookVersions && activationRequests) {
    // Propose = a new version + an activation request; a second engineer activates it (§10.1).
    app.post('/playbooks/:id/versions', engineerOnly, async (request, reply) => {
      const { id } = idParamsSchema.parse(request.params);
      const ctx = toCtx(request);
      const version = await playbookVersions.propose(ctx, id, request.body);
      const activation = await activationRequests.propose(ctx, {
        subjectKind: 'playbook_version',
        subjectId: version.id,
        proposedBy: ctx.actorId,
        proposedByKind: 'human',
      });
      return reply.code(201).send({ version, activationRequest: activation });
    });
  }

  if (findingFeedback) {
    // A verdict cancels the incident and (false positive) proposes a suppression rule: engineers only.
    app.post('/incidents/:id/feedback', engineerOnly, async (request, reply) => {
      const { id } = incidentIdParamsSchema.parse(request.params);
      const body = recordFindingFeedbackBodySchema.parse(request.body);
      return reply.code(201).send(await findingFeedback.record(toCtx(request), id, body));
    });

    app.get('/incidents/:id/feedback', async (request) => {
      const { id } = incidentIdParamsSchema.parse(request.params);
      return { feedback: await findingFeedback.list(toCtx(request), id) };
    });
  }

  if (businessInvariants) {
    app.get('/targets/:id/invariants', async (request) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      return { invariants: await businessInvariants.list(toCtx(request), id) };
    });

    app.post('/targets/:id/invariants', { preHandler: options.requireRoles(...ENGINEER_ROLES) }, async (request, reply) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      const { statement } = declareInvariantBodySchema.parse(request.body);
      return reply.code(201).send(await businessInvariants.declare(toCtx(request), id, statement));
    });

    app.delete('/invariants/:id', { preHandler: options.requireRoles(...ENGINEER_ROLES) }, async (request, reply) => {
      const { id } = idParamsSchema.parse(request.params);
      await businessInvariants.remove(toCtx(request), id);
      return reply.code(204).send();
    });
  }

  if (campaignViews) {
    app.get('/targets/:id/campaigns', async (request) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      return responseRedactor.redactObject({ campaigns: await campaignViews.listByTarget(toCtx(request), id) });
    });

    app.get('/agent-costs', async (request) => ({ agentCosts: await campaignViews.agentCosts(toCtx(request)) }));
    app.get('/campaigns', async (request) => {
      const query = campaignListQuerySchema.parse(request.query);
      return responseRedactor.redactObject({ campaigns: await campaignViews.list(toCtx(request), query) });
    });

    app.get('/campaigns/:id', async (request) => {
      const { id } = idParamsSchema.parse(request.params);
      return responseRedactor.redactObject(await campaignViews.get(toCtx(request), id));
    });

    app.get('/campaigns/:id/runs/:runId/tool-calls', async (request) => {
      const { id, runId } = campaignRunParamsSchema.parse(request.params);
      return responseRedactor.redactObject({ toolCalls: await campaignViews.toolCalls(toCtx(request), id, runId) });
    });
  }

  // Design §10 row 4: live steering by an authenticated engineer.
  if (campaignSteering) {
    const engineer = { preHandler: options.requireRoles(...ENGINEER_ROLES) };
    app.post('/campaigns/:id/hints', engineer, async (request, reply) => {
      const { id } = idParamsSchema.parse(request.params);
      const { text } = campaignHintBodySchema.parse(request.body);
      return reply.code(201).send(await campaignSteering.hint(toCtx(request), id, text));
    });
    for (const action of ['pause', 'resume', 'stop'] as const) {
      app.post(`/campaigns/:id/${action}`, engineer, async (request) => {
        const { id } = idParamsSchema.parse(request.params);
        return responseRedactor.redactObject(await campaignSteering.control(toCtx(request), id, action));
      });
    }
    app.post('/campaigns/:id/agents/:agent/stop', engineer, async (request) => {
      const { id, agent } = campaignAgentParamsSchema.parse(request.params);
      return responseRedactor.redactObject(await campaignSteering.stopAgent(toCtx(request), id, agent));
    });
  }

  // Design §10.2: improver proposals. Nothing an improver writes is served until approved here.
  if (skillImprovement) {
    app.get('/skill-versions', async (request) => {
      const { status } = z.object({ status: skillVersionStatusSchema.optional() }).parse(request.query);
      return responseRedactor.redactObject({ skillVersions: await skillImprovement.list(toCtx(request), status) });
    });

    // Approve / reject go through an activation request (four-eyes, §10.1). The proposer is the
    // improver agent, so any engineer may decide; the activator still refuses a skill whose
    // regression has not passed.
    for (const decision of ['approved', 'rejected'] as const) {
      app.post(`/skill-versions/:id/${decision === 'approved' ? 'approve' : 'reject'}`, engineerOnly, async (request) => {
        const { id } = idParamsSchema.parse(request.params);
        const ctx = toCtx(request);
        if (!activationRequests) return decision === 'approved' ? skillImprovement.approve(ctx, id) : skillImprovement.reject(ctx, id);
        const version = (await skillImprovement.list(ctx)).find((v) => v.id === id);
        if (!version) throw new NotFoundError(`Skill version '${id}' not found`);
        const pending = await activationRequests.propose(ctx, {
          subjectKind: 'skill_version',
          subjectId: id,
          proposedBy: version.proposedByAgent,
          proposedByKind: 'agent',
        });
        await activationRequests.decide(ctx, pending.id, { decision });
        return (await skillImprovement.list(ctx)).find((v) => v.id === id) ?? version;
      });
    }

    // Answer-key regression (design §10.2); approve is refused until it has passed.
    app.post('/skill-versions/:id/regression', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
      const { id } = idParamsSchema.parse(request.params);
      return reply.code(202).send(responseRedactor.redactObject(await skillImprovement.startRegression(toCtx(request), id)));
    });
  }

  // Design §10.1: four-eyes activation of learned artifacts (suppression rules, skill and playbook
  // versions). Deciding is engineer-only; a human proposer can never decide their own request.
  if (activationRequests) {
    app.get('/activation-requests', async (request) => {
      const filter = activationListQuerySchema.parse(request.query);
      return { activationRequests: await activationRequests.list(toCtx(request), filter) };
    });
    app.post('/activation-requests/:id/decide', engineerOnly, async (request) => {
      const { id } = idParamsSchema.parse(request.params);
      return activationRequests.decide(toCtx(request), id, decideActivationBodySchema.parse(request.body));
    });
  }

  // Plan 6.8: suppression rules. Proposed by a false-positive verdict, activated via the request above.
  if (suppressions) {
    app.get('/suppression-rules', async (request) => {
      const filter = z.object({ targetId: z.string().trim().min(1).max(120).optional(), status: suppressionStatusSchema.optional() }).parse(request.query);
      return responseRedactor.redactObject({ suppressionRules: await suppressions.list(toCtx(request), filter) });
    });
    app.post('/suppression-rules/:id/revoke', engineerOnly, async (request) => {
      const { id } = idParamsSchema.parse(request.params);
      return suppressions.setStatus(toCtx(request), id, 'revoked');
    });
  }

  // Design §10 row 1 / §10.2 trigger 2: bugs the campaigns missed, reported per target.
  if (missedBugs) {
    app.get('/targets/:id/missed-bugs', async (request) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      return { missedBugs: await missedBugs.list(toCtx(request), id) };
    });

    app.post('/targets/:id/missed-bugs', { preHandler: options.requireRoles(...ENGINEER_ROLES) }, async (request, reply) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      const body = reportMissedBugBodySchema.parse(request.body);
      return reply.code(201).send(await missedBugs.report(toCtx(request), id, body));
    });
  }

  // Design §6: one VEX statement per target and advisory, written by the advisory chain.
  if (vex) {
    app.get('/vex', async (request) => {
      const query = vexListQuerySchema.parse(request.query);
      return { statements: responseRedactor.redactObject(await vex.list(toCtx(request), query)) };
    });

    // Registered before /vex/:id/review so the static path wins.
    app.get('/vex/export', async (request, reply) => {
      const query = vexListQuerySchema.parse(request.query);
      const doc = await vex.exportOpenVex(toCtx(request), query);
      return reply.header('content-type', 'application/json; charset=utf-8').send(responseRedactor.redactObject(doc));
    });

    app.post('/vex/:id/review', { preHandler: options.requireRoles('org_admin') }, async (request) => {
      const { id } = idParamsSchema.parse(request.params);
      const { note } = reviewVexBodySchema.parse(request.body ?? {});
      return vex.review(toCtx(request), id, note);
    });
  }
};
