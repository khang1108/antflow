import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../../core/errors';
import { targetManifestSchema } from '../../../contracts/types';
import { describeSkillPacks } from '../../../workforce/harness/definitions/skills';
import { createOsvClient } from '../../../workflow/signals/intel/osvClient';
import {
  manifestToPipelineYaml,
  resolveTargetEcosystems,
} from '../../../platform/targets/pipelineConfig';
import {
  readManagedSource,
  TargetOnboardingService,
} from '../../../platform/targets/targetOnboarding.service';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import {
  ENGINEER_ROLES,
  getSharedWatchdogRuntime,
  responseRedactor,
  targetIdParamsSchema,
  toCtx,
  type SecurityRouteRegistrar,
} from './shared';

const targetIdSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9-]+$/, 'targetId must be lowercase alphanumeric with hyphens');

function serializeTargetRecord(record: SecurityTargetRecord, targetsRoot: string) {
  return {
    ...record,
    language: record.manifest.runtime.language,
    ecosystems: resolveTargetEcosystems(record.manifest),
    defaultSkillPacks: [...record.manifest.defaultSkillPacks],
    source: readManagedSource(targetsRoot, record.targetId),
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
  systemEnvText: z.string().max(65_536).optional(),
});

const updateTargetConfigBodySchema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  baseBranch: z.string().trim().min(1).max(120).optional(),
  githubRepo: targetManifestSchema.shape.githubRepo.nullable().optional(),
  pipelineYaml: z.string().min(1).max(32_768),
  envText: z.string().max(65_536).optional(),
  clearEnv: z.boolean().optional(),
  systemEnvText: z.string().max(65_536).optional(),
  clearSystemEnv: z.boolean().optional(),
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

const lookupAdvisoryBodySchema = z
  .object({
    advisoryId: z.string().trim().min(1).max(120),
    targetIds: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  })
  .strict();

const CVE_ID_RE = /^CVE-\d{4}-\d{4,}$/i;
const GHSA_ID_RE = /^GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/i;
const ECOSYSTEM_ADVISORY_RE = /^(?:PYSEC|RUSTSEC|GO)-\d{4}-\d{1,8}$/i;

function normalizeLookupAdvisoryId(raw: string): string {
  const trimmed = raw.trim();
  if (GHSA_ID_RE.test(trimmed)) {
    return `GHSA-${trimmed.slice(5).toLowerCase()}`;
  }
  if (CVE_ID_RE.test(trimmed) || ECOSYSTEM_ADVISORY_RE.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  throw new ValidationError(
    'Invalid advisoryId: expected CVE-YYYY-NNNN, GHSA-xxxx-xxxx-xxxx, PYSEC-YYYY-NNN, RUSTSEC-YYYY-NNN, or GO-YYYY-NNN',
  );
}

export const registerTargetsIntelRoutes: SecurityRouteRegistrar = (app, options) => {
  const { targetsRepo, orgRepo, intel, clock, targetsRoot } = options;

  function scheduleTargetOsvScan(
    orgId: string,
    targetId: string,
    trigger: 'onboard' | 'resync',
  ): void {
    const runtime = getSharedWatchdogRuntime(targetsRepo);
    const watchdogRepo = options.watchdogRepo ?? runtime?.watchdogRepo;
    const osvWatchdogJob = options.osvWatchdogJob ?? runtime?.osvWatchdogJob;
    if (!watchdogRepo || !osvWatchdogJob) return;
    void (async () => {
      try {
        const cfg = await watchdogRepo.getOrDefaultConfig(orgId, clock.now().toISOString());
        if (!cfg.enabled || cfg.paused || !cfg.osvEnabled) return;
        await osvWatchdogJob.tickForOrg(orgId, { trigger, targetIds: [targetId] });
      } catch {
        // Non-blocking background scan: errors/conflicts must never fail onboard or resync.
      }
    })();
  }

  const onboardingService =
    options.targetOnboardingService ??
    new TargetOnboardingService({
      targetsRepo,
      orgRepo,
      audits: options.audits,
      clock,
      targetsRoot,
      worktreesRoot: options.worktreesRoot,
      vaultCrypto: options.vaultCrypto,
      gateway: options.gateway,
      targetImageBuilder: options.targetImageBuilder,
      fleetGraphService: options.fleetGraphService,
      fleetCoordinationService: options.fleetCoordinationService,
      githubIntegration: options.githubIntegration,
      environmentSetup: options.environmentBuilder,
      ...(options.gitExecImpl ? { gitExecImpl: options.gitExecImpl } : {}),
    });

  // Registered BEFORE /targets/:id so 'onboard' is never matched as :id.
  app.post('/targets/onboard', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const ctx = toCtx(request);
    const body = onboardTargetBodySchema.parse(request.body);
    const result = await onboardingService.onboard(ctx, body);
    scheduleTargetOsvScan(ctx.orgId, result.target.targetId, 'onboard');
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
    return responseRedactor.redactObject(serializeTargetRecord(target, targetsRoot));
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

  app.get('/targets/:id/environment-proposal', async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    if (options.environmentBuilder) {
      const result = await options.environmentBuilder.getProposal(ctx, id);
      return responseRedactor.redactObject(result);
    }
    const target = await targetsRepo.getByTargetId(ctx.orgId, id);
    if (!target) {
      throw new NotFoundError(`Target '${id}' not found`);
    }
    return responseRedactor.redactObject({
      targetId: id,
      proposal: target.environmentProposal,
      savedPipelineYaml: target.pipelineYaml ?? manifestToPipelineYaml(target.manifest),
      savedEnvKeys: [...target.envKeys],
    });
  });

  app.post(
    '/targets/:id/environment-agent',
    { preHandler: options.requireRoles(...ENGINEER_ROLES) },
    async (request, reply) => {
      const ctx = toCtx(request);
      const { id } = targetIdParamsSchema.parse(request.params);
      if (!options.environmentBuilder) {
        throw new ValidationError('Environment builder service is not configured');
      }
      const result = await options.environmentBuilder.triggerManual(ctx, id);
      await options.audits.append(ctx, {
        action: 'security:target:environment_agent_run',
        targetType: 'security_target',
        targetId: id,
        outcome: 'success',
        evidence: {
          queued: result.queued,
          status: result.proposal.status,
        },
      });
      return reply.status(202).send(responseRedactor.redactObject({ targetId: id, ...result }));
    },
  );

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
    scheduleTargetOsvScan(ctx.orgId, id, 'resync');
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

  app.post(
    '/advisories/lookup',
    { preHandler: options.requireRoles('org_admin') },
    async (request) => {
      const ctx = toCtx(request);
      const body = lookupAdvisoryBodySchema.parse(request.body ?? {});
      const normalizedId = normalizeLookupAdvisoryId(body.advisoryId);
      const runtime = getSharedWatchdogRuntime(targetsRepo);
      const osv = options.osvClient ?? runtime?.osvClient ?? createOsvClient();
      const rawAdvisory = await osv.getVuln(normalizedId);
      const result = await intel.importAdvisory(ctx, rawAdvisory, {
        targetIds: body.targetIds,
        allowUnscoredFallback: true,
      });
      return responseRedactor.redactObject(result);
    },
  );
};
