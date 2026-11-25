import { z } from 'zod';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors';
import { targetManifestSchema } from '../../../engine/contracts/types';
import { describeSkillPacks } from '../../../engine/runtime/skills';
import {
  assertRepoRefIsNotInternal,
  loadTargetManifest,
} from '../../../targets/targetRegistry';
import { targetIdParamsSchema, toCtx, type SecurityRouteRegistrar } from './shared';

const registerTargetBodySchema = z.object({
  targetId: z.string().trim().min(1).max(120),
  // Defaults to the registering human (spec §6.3: assigned at registration, never from a file).
  ownerPrincipalId: z.string().trim().min(1).max(120).optional(),
  // Spec §6.3 / plan §6 step 2: the GitHub repo can be set at registration when the on-disk
  // manifest does not declare it. If both are set they must agree.
  githubRepo: targetManifestSchema.shape.githubRepo,
});

const importAdvisoryBodySchema = z.object({
  advisory: z.unknown().refine((value) => value !== undefined, 'advisory is required'),
  targetIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
});

export const registerTargetsIntelRoutes: SecurityRouteRegistrar = (app, options) => {
  const { targetsRepo, orgRepo, intel, clock, fixturesRoot } = options;

  app.get('/targets', async (request) => {
    const targets = await targetsRepo.listByOrg(toCtx(request).orgId);
    return { targets, skillPacks: describeSkillPacks() };
  });

  app.get('/targets/:id', async (request) => {
    const { id } = targetIdParamsSchema.parse(request.params);
    const target = await targetsRepo.getByTargetId(toCtx(request).orgId, id);
    if (!target) throw new NotFoundError(`Target '${id}' not found`);
    return target;
  });

  app.post('/targets', async (request, reply) => {
    const ctx = toCtx(request);
    const body = registerTargetBodySchema.parse(request.body);

    const ownerPrincipalId = body.ownerPrincipalId ?? ctx.actorId;
    const principal = await orgRepo.getPrincipalById(ctx.orgId, ownerPrincipalId);
    if (!principal || principal.isActive === false) {
      throw new ValidationError('ownerPrincipalId must be an active principal of this organization');
    }

    // The manifest (start command, env file, lockfiles) is only ever read from the on-disk
    // target, never from the request: exposure and the sandbox must see the same manifest.
    // ownerPrincipalId is never read from a file.
    const manifest = loadTargetManifest({ fixturesRoot, targetId: body.targetId });
    if (manifest.targetId !== body.targetId) {
      throw new ValidationError('manifest.targetId must equal targetId');
    }
    assertRepoRefIsNotInternal(manifest.repoRef);
    if (body.githubRepo && manifest.githubRepo && body.githubRepo !== manifest.githubRepo) {
      throw new ValidationError('githubRepo conflicts with the githubRepo declared in the target manifest');
    }
    const githubRepo = manifest.githubRepo ?? body.githubRepo;

    if (await targetsRepo.getByTargetId(ctx.orgId, body.targetId)) {
      throw new ConflictError(`Target '${body.targetId}' is already registered`);
    }

    const created = await targetsRepo.create(ctx, {
      manifest: githubRepo ? { ...manifest, githubRepo } : manifest,
      ownerPrincipalId,
      nowIso: clock.now().toISOString(),
    });
    options.fleetGraphService?.invalidate(ctx.orgId);
    // `target` is the frontend contract; `language`/`defaultSkillPacks` are flattened for it.
    return reply.status(201).send({
      target: {
        ...created,
        language: created.manifest.runtime.language,
        defaultSkillPacks: created.manifest.defaultSkillPacks,
      },
    });
  });

  // Re-reads a registered target's manifest from disk (e.g. after declaring githubRepo or changing
  // baseBranch). Same trust rules as registration: the manifest comes only from the file, never the
  // request. ownerPrincipalId is not part of the manifest and is left unchanged.
  app.post('/targets/:id/resync', { preHandler: options.requireRoles('org_admin') }, async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const existing = await targetsRepo.getByTargetId(ctx.orgId, id);
    if (!existing) throw new NotFoundError(`Target '${id}' not found`);

    const manifest = loadTargetManifest({ fixturesRoot, targetId: id });
    if (manifest.targetId !== id) throw new ValidationError('manifest.targetId must equal targetId');
    assertRepoRefIsNotInternal(manifest.repoRef);
    // A githubRepo set at registration (request body) survives a manifest that does not declare one.
    const githubRepo = manifest.githubRepo ?? existing.githubRepo ?? undefined;
    const next = githubRepo ? { ...manifest, githubRepo } : manifest;

    const updated = await targetsRepo.updateManifest(ctx.orgId, id, next, clock.now().toISOString());
    if (!updated) throw new NotFoundError(`Target '${id}' not found`);
    options.fleetGraphService?.invalidate(ctx.orgId);
    await options.audits.append(ctx, {
      action: 'security:target:resync',
      targetType: 'security_target',
      targetId: id,
      outcome: 'success',
      evidence: {
        before: { repoRef: existing.repoRef, githubRepo: existing.githubRepo, baseBranch: existing.baseBranch },
        after: { repoRef: updated.repoRef, githubRepo: updated.githubRepo, baseBranch: updated.baseBranch },
      },
    });
    return {
      target: {
        ...updated,
        language: updated.manifest.runtime.language,
        defaultSkillPacks: updated.manifest.defaultSkillPacks,
      },
    };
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
