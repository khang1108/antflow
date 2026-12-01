import { z } from 'zod';
import { recordFindingFeedbackBodySchema } from '../../../workflow/incident/findingFeedback.schemas';
import { skillVersionStatusSchema } from '../../../workforce/skills/skillVersions.repository';
import { reportMissedBugBodySchema } from '../../../workflow/campaign/missedBugs.service';
import { reviewVexBodySchema, vexListQuerySchema } from '../../../workflow/campaign/vex.service';
import { campaignKindSchema, campaignStatusSchema } from '../../../contracts/campaign';
import { agentCatalog, playbookCatalog } from '../../../workflow/campaign/catalog.service';
import { campaignAgentParamsSchema, campaignHintBodySchema } from '../../../workflow/campaign/campaignSteering.service';
import { ENGINEER_ROLES, incidentIdParamsSchema, responseRedactor, targetIdParamsSchema, toCtx, type SecurityRouteRegistrar } from './shared';

const campaignListQuerySchema = z.object({
  targetId: z.string().trim().min(1).max(120).optional(),
  systemId: z.string().trim().min(1).max(120).optional(),
  kind: campaignKindSchema.optional(),
  status: campaignStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const idParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });
const declareInvariantBodySchema = z.object({ statement: z.string().trim().min(1).max(1000) }).strict();

/**
 * Engineer-in-the-loop surface (design §10, Phase 8): finding feedback, business invariants
 * (declare → operationalize → review), and the read-only campaign blackboard.
 */
export const registerCampaignRoutes: SecurityRouteRegistrar = (app, options) => {
  const { findingFeedback, businessInvariants, campaignViews, campaignSteering, skillImprovement, missedBugs, vex } = options;

  // Plan 6.12: what the engine ships. Prompts are not secret; tools are requests, not grants.
  app.get('/agents', async () => ({ agents: agentCatalog() }));
  app.get('/playbooks', async () => ({ playbooks: playbookCatalog() }));

  if (findingFeedback) {
    app.post('/incidents/:id/feedback', async (request, reply) => {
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

    app.post('/targets/:id/invariants', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      const { statement } = declareInvariantBodySchema.parse(request.body);
      return reply.code(201).send(await businessInvariants.declare(toCtx(request), id, statement));
    });

    app.delete('/invariants/:id', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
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

    app.get('/campaigns', async (request) => {
      const query = campaignListQuerySchema.parse(request.query);
      return responseRedactor.redactObject({ campaigns: await campaignViews.list(toCtx(request), query) });
    });

    app.get('/campaigns/:id', async (request) => {
      const { id } = idParamsSchema.parse(request.params);
      return responseRedactor.redactObject(await campaignViews.get(toCtx(request), id));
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

    app.post('/skill-versions/:id/approve', { preHandler: options.requireRoles('org_admin') }, async (request) => {
      const { id } = idParamsSchema.parse(request.params);
      return skillImprovement.approve(toCtx(request), id);
    });

    app.post('/skill-versions/:id/reject', { preHandler: options.requireRoles('org_admin') }, async (request) => {
      const { id } = idParamsSchema.parse(request.params);
      return skillImprovement.reject(toCtx(request), id);
    });

    // Answer-key regression (design §10.2); approve is refused until it has passed.
    app.post('/skill-versions/:id/regression', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
      const { id } = idParamsSchema.parse(request.params);
      return reply.code(202).send(responseRedactor.redactObject(await skillImprovement.startRegression(toCtx(request), id)));
    });
  }

  // Design §10 row 1 / §10.2 trigger 2: bugs the campaigns missed, reported per target.
  if (missedBugs) {
    app.get('/targets/:id/missed-bugs', async (request) => {
      const { id } = targetIdParamsSchema.parse(request.params);
      return { missedBugs: await missedBugs.list(toCtx(request), id) };
    });

    app.post('/targets/:id/missed-bugs', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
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
