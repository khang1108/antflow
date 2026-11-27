import { z } from 'zod';
import { NotFoundError } from '../../../core/errors';
import {
  targetLanguageSchema,
  targetManifestSchema,
  type TargetManifest,
} from '../../../engine/contracts/types';
import { describeSkillPacks } from '../../../engine/runtime/skills';
import { listRegisteredTargets } from '../../../targets/targetRegistry';
import {
  isCatalogEntryVisibleToOrg,
  readManagedTargetMeta,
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

function serializeTargetRecord(record: SecurityTargetRecord) {
  return {
    ...record,
    language: record.manifest.runtime.language,
    defaultSkillPacks: [...record.manifest.defaultSkillPacks],
  };
}

function serializeAvailableManifest(
  manifest: TargetManifest,
  registeredIds: ReadonlySet<string>,
) {
  return {
    targetId: manifest.targetId,
    displayName: manifest.displayName,
    repoRef: manifest.repoRef,
    ...(manifest.githubRepo ? { githubRepo: manifest.githubRepo } : {}),
    baseBranch: manifest.baseBranch,
    language: manifest.runtime.language,
    startCommand: manifest.runtime.startCommand,
    ...(manifest.runtime.healthUrl ? { healthUrl: manifest.runtime.healthUrl } : {}),
    testCommand: manifest.runtime.testCommand,
    envFile: manifest.runtime.envFile,
    defaultSkillPacks: [...manifest.defaultSkillPacks],
    alreadyRegistered: registeredIds.has(manifest.targetId),
  };
}

const registerTargetBodySchema = z.object({
  targetId: z.string().trim().min(1).max(120),
  // Defaults to the registering human (spec §6.3: assigned at registration, never from a file).
  ownerPrincipalId: z.string().trim().min(1).max(120).optional(),
  // Spec §6.3 / plan §6 step 2: the GitHub repo can be set at registration when the on-disk
  // manifest does not declare it. If both are set they must agree.
  githubRepo: targetManifestSchema.shape.githubRepo,
});

const runtimeOverrideSchema = z.object({
  language: targetLanguageSchema.optional(),
  startCommand: z.string().trim().min(1).max(300).optional(),
  healthUrl: z.string().url().optional(),
  testCommand: z.string().trim().min(1).max(300).optional(),
  envFile: z.string().trim().min(1).max(200).optional(),
});

const onboardTargetBodySchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('catalog'),
    targetId: z.string().trim().min(1).max(120),
    githubRepo: targetManifestSchema.shape.githubRepo,
    ownerPrincipalId: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    mode: z.literal('git_clone'),
    repoUrl: z.string().trim().min(1).max(500),
    targetId: targetIdSlugSchema.optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
    baseBranch: z.string().trim().min(1).max(120).optional(),
    githubRepo: targetManifestSchema.shape.githubRepo,
    ownerPrincipalId: z.string().trim().min(1).max(120).optional(),
    runtime: runtimeOverrideSchema.optional(),
    defaultSkillPacks: z.array(z.string().trim().min(1).max(80)).optional(),
  }),
  z.object({
    mode: z.literal('manifest_init'),
    targetId: targetIdSlugSchema,
    displayName: z.string().trim().min(1).max(120),
    repoRef: z.string().trim().min(1).max(500),
    baseBranch: z.string().trim().min(1).max(120).optional(),
    githubRepo: targetManifestSchema.shape.githubRepo,
    ownerPrincipalId: z.string().trim().min(1).max(120).optional(),
    runtime: z.object({
      language: targetLanguageSchema,
      startCommand: z.string().trim().min(1).max(300),
      healthUrl: z.string().url().optional(),
      testCommand: z.string().trim().min(1).max(300),
      envFile: z.string().trim().min(1).max(200).optional(),
    }),
    defaultSkillPacks: z.array(z.string().trim().min(1).max(80)).optional(),
  }),
]);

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
      fleetGraphService: options.fleetGraphService,
      fleetCoordinationService: options.fleetCoordinationService,
      githubIntegration: options.githubIntegration,
    });

  // Registered BEFORE /targets/:id so 'catalog' and 'onboard' are never matched as :id.
  app.get('/targets/catalog', async (request) => {
    const catalog = await onboardingService.listCatalog(toCtx(request).orgId);
    return responseRedactor.redactObject({ catalog });
  });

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
    const registeredIds = new Set(targets.map((record) => record.targetId));
    const availableManifests = listRegisteredTargets(fixturesRoot)
      .filter((manifest) =>
        isCatalogEntryVisibleToOrg(readManagedTargetMeta(fixturesRoot, manifest.targetId), orgId),
      )
      .sort((a, b) => a.targetId.localeCompare(b.targetId))
      .map((manifest) => serializeAvailableManifest(manifest, registeredIds));
    return responseRedactor.redactObject({
      targets,
      availableManifests,
      fleetCrossServiceLinksCount,
      skillPacks: describeSkillPacks(),
    });
  });

  app.get('/targets/:id', async (request) => {
    const { id } = targetIdParamsSchema.parse(request.params);
    const target = await targetsRepo.getByTargetId(toCtx(request).orgId, id);
    if (!target) throw new NotFoundError(`Target '${id}' not found`);
    return responseRedactor.redactObject(serializeTargetRecord(target));
  });

  app.post('/targets', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const ctx = toCtx(request);
    const body = registerTargetBodySchema.parse(request.body);
    const result = await onboardingService.onboard(ctx, {
      mode: 'catalog',
      targetId: body.targetId,
      ownerPrincipalId: body.ownerPrincipalId,
      githubRepo: body.githubRepo,
    });
    const payload = options.fleetGraphService
      ? result
      : { target: result.target };
    return reply.status(201).send(responseRedactor.redactObject(payload));
  });

  // Re-reads a registered target's manifest from disk (and optionally pulls remote for git_clone).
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
