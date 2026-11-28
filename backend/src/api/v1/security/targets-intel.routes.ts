import { z } from 'zod';
import { NotFoundError } from '../../../core/errors';
import { targetManifestSchema } from '../../../engine/contracts/types';
import { describeSkillPacks } from '../../../engine/runtime/skills';
import { resolveTargetEcosystems } from '../../../targets/pipelineConfig';
import {
  readManagedSource,
  TargetOnboardingService,
} from '../../../targets/targetOnboarding.service';
import type { SecurityTargetRecord } from '../../../targets/targets.repository';
import { responseRedactor, targetIdParamsSchema, toCtx, type SecurityRouteRegistrar } from './shared';

const targetIdSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9-]+$/, 'targetId must be lowercase alphanumeric with hyphens');

function serializeTargetRecord(record: SecurityTargetRecord, fixturesRoot: string) {
  return {
    ...record,
    language: record.manifest.runtime.language,
    ecosystems: resolveTargetEcosystems(record.manifest),
    defaultSkillPacks: [...record.manifest.defaultSkillPacks],
    source: readManagedSource(fixturesRoot, record.targetId),
    gatewayUpstreamUrl: record.manifest.production?.upstreamUrl ?? null,
  };
}

const onboardTargetBodySchema = z.object({
  repoUrl: z.string().trim().min(1).max(500),
  targetId: targetIdSlugSchema.optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  baseBranch: z.string().trim().min(1).max(120).optional(),
  githubRepo: targetManifestSchema.shape.githubRepo,
  ownerPrincipalId: z.string().trim().min(1).max(120).optional(),
  pipelineYaml: z.string().max(32_768).optional(),
  envText: z.string().max(65_536).optional(),
});

const updateTargetConfigBodySchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  baseBranch: z.string().trim().min(1).max(120).optional(),
  githubRepo: targetManifestSchema.shape.githubRepo.nullable().optional(),
  pipelineYaml: z.string().min(1).max(32_768),
  envText: z.string().max(65_536).optional(),
  clearEnv: z.boolean().optional(),
});

const resyncTargetBodySchema = z
  .object({
    pullRemote: z.boolean().optional(),
  })
  .default({});

const importAdvisoryBodySchema = z.object({
  advisory: z.unknown().refine((value) => value !== undefined, 'advisory is required'),
  targetIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});

export const registerTargetsIntelRoutes: SecurityRouteRegistrar = (app, options) => {
  const { targetsRepo, orgRepo, intel, clock, fixturesRoot } = options;

  const onboardingService =
    options.targetOnboardingService ??
    new TargetOnboardingService({
      targetsRepo,
      orgRepo,
      audits: options.audits,
      clock,
      fixturesRoot,
      worktreesRoot: options.worktreesRoot,
      vaultCrypto: options.vaultCrypto,
      gateway: options.gateway,
      targetImageBuilder: options.targetImageBuilder,
      fleetGraphService: options.fleetGraphService,
      fleetCoordinationService: options.fleetCoordinationService,
      githubIntegration: options.githubIntegration,
    });

  // Registered BEFORE /targets/:id so 'onboard' is never matched as :id.
  app.post('/targets/onboard', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const ctx = toCtx(request);
    const body = onboardTargetBodySchema.parse(request.body);
    const result = await onboardingService.onboard(ctx, body);
    return reply.status(201).send(responseRedactor.redactObject(result));
  });

  app.get('/targets', async (request) => {
    const orgId = toCtx(request).orgId;
    const { targets, fleetCrossServiceLinksCount } =
      await onboardingService.listRegisteredTargetsWithMeta(orgId);
    return responseRedactor.redactObject({
      targets,
      fleetCrossServiceLinksCount,
      skillPacks: describeSkillPacks(),
    });
  });

  app.get('/targets/:id', async (request) => {
    const { id } = targetIdParamsSchema.parse(request.params);
    const target = await targetsRepo.getByTargetId(toCtx(request).orgId, id);
    if (!target) throw new NotFoundError(`Target '${id}' not found`);
    return responseRedactor.redactObject(serializeTargetRecord(target, fixturesRoot));
  });

  app.get('/targets/:id/config', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const config = await onboardingService.getConfig(ctx, id);
    return responseRedactor.redactObject(config);
  });

  app.put('/targets/:id/config', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const body = updateTargetConfigBodySchema.parse(request.body);
    const result = await onboardingService.updateConfig(ctx, id, body);
    return responseRedactor.redactObject(result);
  });

  app.post(
    '/targets/:id/prepare-sandbox',
    { preHandler: options.requireRoles('org_admin') },
    async (request) => {
      const ctx = toCtx(request);
      const { id } = targetIdParamsSchema.parse(request.params);
      const result = await onboardingService.prepareSandboxImage(ctx, id);
      return responseRedactor.redactObject(result);
    },
  );

  app.post('/targets/:id/resync', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const body = resyncTargetBodySchema.parse(request.body ?? {});
    const result = await onboardingService.resync(ctx, id, body);
    return responseRedactor.redactObject(result);
  });

  app.get('/targets/:id/deboard-check', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const check = await onboardingService.checkDeboard(ctx, id);
    return responseRedactor.redactObject(check);
  });

  app.delete('/targets/:id', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const result = await onboardingService.deboard(ctx, id);
    return responseRedactor.redactObject(result);
  });

  app.get('/advisories', async (request) => {
    return { advisories: await intel.listAdvisories(toCtx(request)) };
  });

  app.post('/advisories', async (request, reply) => {
    const body = importAdvisoryBodySchema.parse(request.body);
    const result = await intel.importAdvisory(toCtx(request), body.advisory, {
      targetIds: body.targetIds,
    });
    return reply.status(201).send(result);
  });
};
