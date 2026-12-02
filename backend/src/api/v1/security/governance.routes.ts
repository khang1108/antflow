import { z } from 'zod';
import {
  approvalDecisionSchema,
  approvalSchema,
  createRemediationPolicySchema,
  listPoliciesQuerySchema,
  revokeRemediationPolicySchema,
} from '../../../platform/policies/policies.schemas';
import { notificationSchema, remediationPolicySchema } from '../../../contracts/incident';
import { incidentIdParamsSchema, toCtx, type SecurityRouteRegistrar } from './shared';

export const registerGovernanceRoutes: SecurityRouteRegistrar = (app, options) => {
  // P3: the Autonomy Policy extends the remediation policy; /policies/remediation stays as an alias.
  for (const base of ['/policies/autonomy', '/policies/remediation']) {
    app.get(base, async (request) => {
      const filters = listPoliciesQuerySchema.parse(request.query);
      return z.object({ policies: z.array(remediationPolicySchema) }).parse({
        policies: await options.policies.listPolicies(toCtx(request), filters),
      });
    });
    app.post(base, { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
      const policy = await options.policies.signPolicy(
        toCtx(request),
        createRemediationPolicySchema.parse(request.body),
      );
      return reply.status(201).send(z.object({ policy: remediationPolicySchema }).parse({ policy }));
    });
    app.post(`${base}/:id/revoke`, { preHandler: options.requireRoles('org_admin') }, async (request) => {
      const { id } = incidentIdParamsSchema.parse(request.params);
      const body = revokeRemediationPolicySchema.parse(request.body ?? {});
      return z.object({ policy: remediationPolicySchema }).parse({
        policy: await options.policies.revokePolicy(toCtx(request), id, body.reason),
      });
    });
  }

  app.get('/approvals', async (request) => {
    z.object({}).strict().parse(request.query);
    return z.object({ approvals: z.array(approvalSchema) }).parse({
      approvals: await options.githubPublisher.listApprovals(toCtx(request)),
    });
  });

  app.post('/approvals/:id/decision', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const body = approvalDecisionSchema.parse(request.body);
    return z.object({ approval: approvalSchema }).parse({
      approval: await options.githubPublisher.decideApproval(toCtx(request), id, body.decision, body.note),
    });
  });

  app.get('/notifications', async (request) => {
    const query = z
      .object({
        unreadOnly: z
          .enum(['true', 'false'])
          .transform((v) => v === 'true')
          .optional(),
        limit: z.coerce.number().int().min(1).max(100).optional(),
      })
      .parse(request.query);
    const notifications = await options.notifications.listInAppNotifications(toCtx(request).orgId, query);
    return z.object({ notifications: z.array(notificationSchema) }).parse({ notifications });
  });

  app.post('/notifications/:id/read', async (request) => {
    const { id } = incidentIdParamsSchema.parse(request.params);
    const notification = await options.notifications.markNotificationRead(
      toCtx(request).orgId,
      id,
      options.clock.now().toISOString(),
    );
    return z.object({ notification: notificationSchema }).parse({ notification });
  });
};
