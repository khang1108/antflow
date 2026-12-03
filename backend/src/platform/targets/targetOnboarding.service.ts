import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { OrganizationRepository } from '../auth/organization.repository';
import type { AuditRepository } from '../../core/auditRepository';
import type { RequestContext } from '../../core/context';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock, VaultCrypto } from '../../core/security';
import type { FleetGraphService } from '../fleet/fleetGraph.service';
import type { EnvironmentProposalState } from '../../contracts/environmentPlan';
import {
  targetManifestSchema,
  type TargetEcosystem,
  type TargetLanguage,
  type TargetManifest,
} from '../../contracts/types';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { buildSafeChildEnv, createSecretRedactor, type SecretRedactor } from '../../engine/guardrails/secretRedactor';
import {
  defaultArchitectureProfileStore,
  type TargetArchitectureProfileStore,
} from './architectureMemory';
import type { TargetImageBuildResult, TargetSandboxImageBuilder } from '../../engine/sandbox/targetImageBuilder';
import type { FleetCoordinationService } from '../fleet/fleetCoordination.service';
import type { GatewayControl } from '../../shield/gateway/gatewayControl';
import type { GitHubIntegrationService } from '../../integrations/github/githubIntegration.service';
import {
  compilePipelineYamlToManifest,
  detectWorkspaceLockfiles,
  inspectWorkspaceStarterYaml,
  manifestToPipelineYaml,
  resolveTargetEcosystems,
  validateGatewayUpstreamUrl,
} from './pipelineConfig';
import { encryptTargetDotEnv, parseDotEnvText } from './targetEnvVault';
import { assertRepoRefIsNotInternal, GIT_SAFE_ARGS } from './targetRegistry';
import type {
  SecurityTargetRecord,
  SecurityTargetsRepository,
  TargetDeboardBlockers,
} from './targets.repository';

const execFileAsync = promisify(execFile);

const GIT_MANAGED_MARKER_REL = path.join('.git', 'antflow-managed.json');
const LEGACY_MANAGED_MARKER_FILENAME = '.antflow-managed.json';
const GIT_CLONE_TIMEOUT_MS = 30_000;
const SAFE_BRANCH_REGEX = /^[A-Za-z0-9._/-]{1,120}$/;
const GITHUB_OWNER_REPO_REGEX = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const GIT_NETWORK_HARDEN_ARGS = [
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.https.allow=always',
  '-c',
  'http.followRedirects=false',
  '-c',
  'credential.helper=',
] as const;

export type TargetSourceKind = 'fixture' | 'git_clone';

const managedMarkerSchema = z.object({
  source: z.enum(['git_clone', 'custom_manifest']),
  ownerOrgId: z.string().min(1).optional(),
  repoUrl: z.string().optional(),
  baseBranch: z.string().optional(),
  createdAt: z.string().optional(),
});

export interface ManagedTargetMeta {
  source: TargetSourceKind;
  ownerOrgId: string | null;
}

export interface TargetGraphStatsDto {
  files: number;
  symbols: number;
  entrypoints: number;
  sinks: number;
  attackPaths: number;
  crossServiceLinksCount: number;
}

export interface RegisteredTargetDto extends SecurityTargetRecord {
  language: TargetLanguage;
  ecosystems: TargetEcosystem[];
  defaultSkillPacks: string[];
  source: TargetSourceKind;
  gatewayUpstreamUrl: string | null;
  graphStats?: TargetGraphStatsDto;
}

export interface TargetConfigDto {
  targetId: string;
  displayName: string;
  repoRef: string;
  baseBranch: string;
  githubRepo: string | null;
  pipelineYaml: string;
  envKeys: string[];
  hasEnvVars: boolean;
  /** §14.2 D2: keys only; overlay values never leave the vault. */
  systemEnvKeys: string[];
  hasSystemEnvVars: boolean;
  gatewayUpstreamUrl: string | null;
}

export interface TargetOnboardingSummaryDto {
  targetId: string;
  departmentId: string;
  departmentName: string;
  workerCount: number;
  graphStats: {
    files: number;
    symbols: number;
    entrypoints: number;
    sinks: number;
    attackPaths: number;
  };
  crossServiceLinksCount: number;
  connectedServices: string[];
}

export interface TargetDeboardCheckDto {
  targetId: string;
  removable: boolean;
  source: TargetSourceKind;
  blockers: TargetDeboardBlockers;
  impact: {
    activePoliciesToRevoke: number;
    historicalIncidentsPreserved: number;
    willDeleteManagedWorkspace: boolean;
  };
}

export interface TargetDeboardResultDto {
  deletedTargetId: string;
  policiesRevoked: number;
  workspaceRemoved: boolean;
}

export interface OnboardTargetInput {
  repoUrl: string;
  targetId?: string;
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string;
  ownerPrincipalId?: string;
  pipelineYaml?: string;
  envText?: string;
  /** §14.2 D2: env applied on top of `.env` only when the target runs inside a system. */
  systemEnvText?: string;
}

export interface UpdateTargetConfigInput {
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string | null;
  pipelineYaml: string;
  envText?: string;
  clearEnv?: boolean;
  systemEnvText?: string;
  clearSystemEnv?: boolean;
}

export type GitExecFn = (
  args: string[],
  options: { cwd: string; env: Record<string, string>; timeoutMs: number },
) => Promise<string> | string;

export interface TargetEnvironmentSetupScheduler {
  enqueueAuto(ctx: RequestContext, targetId: string): Promise<EnvironmentProposalState | null>;
}

export interface TargetOnboardingServiceDeps {
  targetsRepo: SecurityTargetsRepository;
  orgRepo: OrganizationRepository;
  audits: AuditRepository;
  clock: Clock;
  targetsRoot: string;
  worktreesRoot?: string;
  vaultCrypto?: VaultCrypto;
  gateway?: GatewayControl;
  targetImageBuilder?: TargetSandboxImageBuilder;
  fleetGraphService?: FleetGraphService;
  fleetCoordinationService?: FleetCoordinationService;
  githubIntegration?: Pick<GitHubIntegrationService, 'resolveRepoAccessToken'>;
  architectureMemory?: TargetArchitectureProfileStore;
  environmentSetup?: TargetEnvironmentSetupScheduler;
  gitExecImpl?: GitExecFn;
  redactor?: SecretRedactor;
}

async function defaultGitExec(
  args: string[],
  options: { cwd: string; env: Record<string, string>; timeoutMs: number },
): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd: options.cwd,
    env: options.env,
    timeout: options.timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
    encoding: 'utf8',
  });
  return stdout;
}

function validateGitHttpsUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ValidationError('repoUrl must be a valid HTTPS URL');
  }
  if (url.protocol !== 'https:') {
    throw new ForbiddenError('Only https:// Git repository URLs are permitted');
  }
  if (url.port !== '' && url.port !== '443') {
    throw new ForbiddenError('Only default HTTPS port (443) is permitted');
  }
  if (url.username || url.password) {
    throw new ForbiddenError('Embedded credentials in repoUrl are forbidden');
  }
  assertRepoRefIsNotInternal(rawUrl);
  return url;
}

function validateBranchName(branch: string): string {
  const trimmed = branch.trim();
  if (!SAFE_BRANCH_REGEX.test(trimmed) || trimmed.startsWith('-') || trimmed.includes('..')) {
    throw new ValidationError(`Invalid baseBranch '${branch}'`);
  }
  return trimmed;
}

function deriveSlugFromUrl(url: URL): string {
  const segments = url.pathname.split('/').filter(Boolean);
  const last = (segments[segments.length - 1] ?? '').replace(/\.git$/i, '');
  const slug = last
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
    throw new ValidationError('Could not derive a valid targetId slug from repoUrl; specify targetId explicitly');
  }
  return slug.slice(0, 120);
}

function deriveGitHubRepoFromUrl(url: URL): string | undefined {
  if (url.hostname.toLowerCase() !== 'github.com') return undefined;
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return undefined;
  const owner = segments[0]!;
  const repo = segments[1]!.replace(/\.git$/i, '');
  const candidate = `${owner}/${repo}`;
  return GITHUB_OWNER_REPO_REGEX.test(candidate) ? candidate : undefined;
}

function lstatIfPresent(targetPath: string): ReturnType<typeof lstatSync> | null {
  try {
    return lstatSync(targetPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function readMarkerFileSafe(targetDirReal: string, relativeMarker: string): ManagedTargetMeta | null {
  const prefix = targetDirReal.endsWith(path.sep) ? targetDirReal : `${targetDirReal}${path.sep}`;
  const markerPath = path.join(targetDirReal, relativeMarker);
  const stat = lstatIfPresent(markerPath);
  if (!stat || stat.isSymbolicLink() || !stat.isFile()) return null;
  try {
    const markerReal = realpathSync(markerPath);
    if (!markerReal.startsWith(prefix)) return null;
    const parsed = managedMarkerSchema.safeParse(JSON.parse(readFileSync(markerReal, 'utf-8')));
    if (!parsed.success) return null;
    return {
      source: 'git_clone',
      ownerOrgId: parsed.data.ownerOrgId ?? null,
    };
  } catch {
    return null;
  }
}

export function readManagedTargetMeta(targetsRoot: string, targetId: string): ManagedTargetMeta {
  if (!existsSync(targetsRoot)) return { source: 'fixture', ownerOrgId: null };
  let targetDirReal: string;
  try {
    targetDirReal = resolveContainedPath(targetsRoot, targetId, {
      mustExist: true,
      allowRoot: false,
    });
  } catch {
    return { source: 'fixture', ownerOrgId: null };
  }

  return (
    readMarkerFileSafe(targetDirReal, GIT_MANAGED_MARKER_REL) ??
    readMarkerFileSafe(targetDirReal, LEGACY_MANAGED_MARKER_FILENAME) ?? {
      source: 'fixture',
      ownerOrgId: null,
    }
  );
}

export function readManagedSource(targetsRoot: string, targetId: string): TargetSourceKind {
  return readManagedTargetMeta(targetsRoot, targetId).source;
}

function writeGitManagedMarker(
  targetDirReal: string,
  marker: { ownerOrgId: string; repoUrl: string; baseBranch: string; createdAt: string },
): void {
  const gitDir = path.join(targetDirReal, '.git');
  const gitStat = lstatIfPresent(gitDir);
  if (gitStat && gitStat.isDirectory() && !gitStat.isSymbolicLink()) {
    const markerPath = path.join(gitDir, 'antflow-managed.json');
    writeFileSync(
      markerPath,
      `${JSON.stringify({ source: 'git_clone', ...marker }, null, 2)}\n`,
      'utf-8',
    );
    return;
  }
  const fallbackDir = path.join(targetDirReal, '.git');
  mkdirSync(fallbackDir, { recursive: true });
  writeFileSync(
    path.join(fallbackDir, 'antflow-managed.json'),
    `${JSON.stringify({ source: 'git_clone', ...marker }, null, 2)}\n`,
    'utf-8',
  );
}

export class TargetOnboardingService {
  /** Validates and vaults a dotenv text (same parser, size cap and blocked keys as `.env`). */
  private vaultEnvText(text: string | undefined): { encrypted: string | null; keys: string[] } {
    if (!text || text.trim().length === 0) return { encrypted: null, keys: [] };
    if (this.deps.vaultCrypto) {
      const encrypted = encryptTargetDotEnv(this.deps.vaultCrypto, text);
      return { encrypted: encrypted.encryptedEnvText, keys: encrypted.envKeys };
    }
    return { encrypted: null, keys: parseDotEnvText(text).envKeys };
  }

  private readonly gitExec: GitExecFn;
  private readonly redactor: SecretRedactor;
  private readonly architectureMemory: TargetArchitectureProfileStore;

  constructor(private readonly deps: TargetOnboardingServiceDeps) {
    this.gitExec = deps.gitExecImpl ?? defaultGitExec;
    this.redactor = deps.redactor ?? createSecretRedactor();
    this.architectureMemory = deps.architectureMemory ?? defaultArchitectureProfileStore;
  }

  private async resolveGitHubCloneToken(
    orgId: string,
    repoUrl: string,
  ): Promise<string | undefined> {
    if (!this.deps.githubIntegration) return undefined;
    let parsed: URL;
    try {
      parsed = new URL(repoUrl);
    } catch {
      return undefined;
    }
    const derived = deriveGitHubRepoFromUrl(parsed);
    if (!derived) return undefined;
    const repoName = derived.split('/')[1];
    if (!repoName) return undefined;
    try {
      const creds = await this.deps.githubIntegration.resolveRepoAccessToken(orgId, repoName);
      return creds?.token;
    } catch {
      return undefined;
    }
  }

  private async runHardenedGit(
    subArgs: string[],
    cwd: string,
    opts?: { network?: boolean; authToken?: string },
  ): Promise<string> {
    const extraEnv: Record<string, string> = {
      GIT_TERMINAL_PROMPT: '0',
      GIT_ALLOW_PROTOCOL: 'https',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    };
    const args = [
      ...GIT_SAFE_ARGS,
      ...(opts?.network ? GIT_NETWORK_HARDEN_ARGS : []),
      ...subArgs,
    ];

    let askpassDir: string | null = null;
    try {
      if (opts?.authToken) {
        askpassDir = mkdtempSync(path.join(os.tmpdir(), 'antflow-clone-askpass-'));
        const askpassPath = path.join(askpassDir, 'askpass');
        writeFileSync(
          askpassPath,
          '#!/bin/sh\ncase "$1" in *Username*) printf "%s\\n" "x-access-token" ;; *) printf "%s\\n" "$ANTFLOW_CLONE_CREDENTIAL" ;; esac\n',
          { mode: 0o700 },
        );
        extraEnv.GIT_ASKPASS = askpassPath;
      }

      const env: Record<string, string> = {
        ...buildSafeChildEnv(process.env, extraEnv),
        ...(opts?.authToken ? { ANTFLOW_CLONE_CREDENTIAL: opts.authToken } : {}),
      };
      return await this.gitExec(args, {
        cwd,
        env,
        timeoutMs: GIT_CLONE_TIMEOUT_MS,
      });
    } catch (error) {
      if (error instanceof ForbiddenError || error instanceof ConflictError || error instanceof NotFoundError) {
        throw error;
      }
      const raw = error instanceof Error ? error.message : String(error);
      const tokenScrubbed = opts?.authToken ? raw.split(opts.authToken).join('[REDACTED]') : raw;
      throw new ValidationError(`git ${subArgs[0] ?? 'exec'} failed: ${this.redactor.redact(tokenScrubbed)}`);
    } finally {
      if (askpassDir) {
        rmSync(askpassDir, { recursive: true, force: true });
      }
    }
  }

  private async assertActivePrincipal(orgId: string, principalId: string): Promise<void> {
    const principal = await this.deps.orgRepo.getPrincipalById(orgId, principalId);
    if (!principal || principal.isActive === false) {
      throw new ValidationError('ownerPrincipalId must be an active principal of this organization');
    }
  }

  private syncTargetGatewayRoute(orgId: string, target: SecurityTargetRecord): void {
    const { gateway } = this.deps;
    if (!gateway) return;

    const currentStatus = gateway.status(orgId, target.targetId);
    if (currentStatus?.rolloutId) {
      // Never clobber an active staging canary rollout's upstreams.
      return;
    }

    const upstreamUrl = target.manifest.production?.upstreamUrl;
    if (upstreamUrl) {
      try {
        const validated = validateGatewayUpstreamUrl(upstreamUrl);
        gateway.setUpstreams(orgId, target.targetId, {
          stable: new URL(validated),
          candidate: null,
          businessRoutes: target.manifest.deployment?.businessRoutes,
        });
      } catch {
        // Invalid/internal URL is skipped safely.
      }
      return;
    }

    if (currentStatus) {
      gateway.removeTarget(orgId, target.targetId);
    }
  }

  private toRegisteredDto(
    record: SecurityTargetRecord,
    source: TargetSourceKind,
    graphStats?: TargetGraphStatsDto,
  ): RegisteredTargetDto {
    return {
      ...record,
      language: record.manifest.runtime.language,
      ecosystems: resolveTargetEcosystems(record.manifest),
      defaultSkillPacks: [...record.manifest.defaultSkillPacks],
      source,
      gatewayUpstreamUrl: record.manifest.production?.upstreamUrl ?? null,
      ...(graphStats ? { graphStats } : {}),
    };
  }

  private async rebuildFleetAndSummarize(
    orgId: string,
    target: SecurityTargetRecord,
  ): Promise<TargetOnboardingSummaryDto> {
    const { fleetGraphService, fleetCoordinationService } = this.deps;
    if (!fleetGraphService) {
      return {
        targetId: target.targetId,
        departmentId: `dept:${target.targetId}`,
        departmentName: target.displayName,
        workerCount: 8,
        graphStats: { files: 0, symbols: 0, entrypoints: 0, sinks: 0, attackPaths: 0 },
        crossServiceLinksCount: 0,
        connectedServices: [],
      };
    }

    fleetGraphService.invalidate(orgId);
    const { fleet } = await fleetGraphService.getFleetGraph(orgId, { forceRefresh: true });
    const cachedStats = fleetGraphService.getCachedTargetStats(orgId, target.targetId);

    const departments = fleetCoordinationService
      ? await fleetCoordinationService.listDepartments(orgId)
      : [];
    const dept = departments.find((d) => d.targetId === target.targetId);

    const linksForTarget = fleet.crossServiceLinks.filter(
      (l) => l.producerServiceId === target.targetId || l.consumerServiceId === target.targetId,
    );
    const connectedSet = new Set<string>();
    for (const link of linksForTarget) {
      if (link.producerServiceId !== target.targetId) connectedSet.add(link.producerServiceId);
      if (link.consumerServiceId !== target.targetId) connectedSet.add(link.consumerServiceId);
    }

    return {
      targetId: target.targetId,
      departmentId: `dept:${target.targetId}`,
      departmentName: target.displayName,
      workerCount: dept?.workers.length ?? 8,
      graphStats: cachedStats ?? {
        files: 0,
        symbols: 0,
        entrypoints: 0,
        sinks: 0,
        attackPaths: 0,
      },
      crossServiceLinksCount: linksForTarget.length,
      connectedServices: [...connectedSet].sort(),
    };
  }

  async listRegisteredTargetsWithMeta(orgId: string): Promise<{
    targets: RegisteredTargetDto[];
    fleetCrossServiceLinksCount: number;
  }> {
    const { targetsRepo, targetsRoot, fleetGraphService } = this.deps;
    const records = await targetsRepo.listByOrg(orgId);
    if (records.length === 0) {
      return { targets: [], fleetCrossServiceLinksCount: 0 };
    }

    const fleetResult = fleetGraphService
      ? await fleetGraphService.getFleetGraph(orgId).catch(() => null)
      : null;

    const targets = records.map((record) => {
      const source = readManagedSource(targetsRoot, record.targetId);
      const cachedStats = fleetGraphService?.getCachedTargetStats(orgId, record.targetId) ?? null;
      const crossServiceLinksCount = fleetResult
        ? fleetResult.fleet.crossServiceLinks.filter(
            (l) => l.producerServiceId === record.targetId || l.consumerServiceId === record.targetId,
          ).length
        : 0;

      return this.toRegisteredDto(
        record,
        source,
        cachedStats ? { ...cachedStats, crossServiceLinksCount } : undefined,
      );
    });

    return {
      targets,
      fleetCrossServiceLinksCount: fleetResult?.fleet.crossServiceLinks.length ?? 0,
    };
  }

  async listRegisteredTargets(orgId: string): Promise<RegisteredTargetDto[]> {
    const { targets } = await this.listRegisteredTargetsWithMeta(orgId);
    return targets;
  }

  async getConfig(ctx: RequestContext, targetId: string): Promise<TargetConfigDto> {
    const record = await this.deps.targetsRepo.getByTargetId(ctx.orgId, targetId);
    if (!record) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }
    const pipelineYaml = record.pipelineYaml ?? manifestToPipelineYaml(record.manifest);
    return {
      targetId: record.targetId,
      displayName: record.displayName,
      repoRef: record.repoRef,
      baseBranch: record.baseBranch,
      githubRepo: record.githubRepo,
      pipelineYaml,
      envKeys: [...record.envKeys],
      hasEnvVars: record.hasEnvVars,
      systemEnvKeys: [...record.systemEnvKeys],
      hasSystemEnvVars: record.hasSystemEnvVars,
      gatewayUpstreamUrl: record.manifest.production?.upstreamUrl ?? null,
    };
  }

  async onboard(
    ctx: RequestContext,
    input: OnboardTargetInput,
  ): Promise<{ target: RegisteredTargetDto; onboarding: TargetOnboardingSummaryDto }> {
    const ownerPrincipalId = input.ownerPrincipalId ?? ctx.actorId;
    await this.assertActivePrincipal(ctx.orgId, ownerPrincipalId);

    const parsedUrl = validateGitHttpsUrl(input.repoUrl);
    const targetId = input.targetId
      ? targetManifestSchema.shape.targetId.parse(input.targetId)
      : deriveSlugFromUrl(parsedUrl);
    const requestedBranch = input.baseBranch ? validateBranchName(input.baseBranch) : undefined;
    const derivedGitHubRepo = input.githubRepo ?? deriveGitHubRepoFromUrl(parsedUrl);

    if (await this.deps.targetsRepo.getByTargetId(ctx.orgId, targetId)) {
      throw new ConflictError(`Target '${targetId}' is already registered`);
    }

    // Validate .env syntax & blocked keys up front before incurring network git clone.
    let encryptedEnvText: string | null = null;
    let envKeys: string[] = [];
    if (input.envText && input.envText.trim().length > 0) {
      if (this.deps.vaultCrypto) {
        const encrypted = encryptTargetDotEnv(this.deps.vaultCrypto, input.envText);
        encryptedEnvText = encrypted.encryptedEnvText;
        envKeys = encrypted.envKeys;
      } else {
        const parsedEnv = parseDotEnvText(input.envText);
        envKeys = parsedEnv.envKeys;
      }
    }
    const systemEnv = this.vaultEnvText(input.systemEnvText);

    mkdirSync(this.deps.targetsRoot, { recursive: true });
    const finalTargetDir = resolveContainedPath(this.deps.targetsRoot, targetId, {
      mustExist: false,
      allowRoot: false,
    });
    if (lstatIfPresent(finalTargetDir)) {
      throw new ConflictError(`Target workspace '${targetId}' is unavailable; specify a different targetId`);
    }

    const stagingDir = resolveContainedPath(
      this.deps.targetsRoot,
      `.staging-${randomUUID()}`,
      { mustExist: false, allowRoot: false },
    );

    const nowIso = this.deps.clock.now().toISOString();
    let movedToFinal = false;
    let created: SecurityTargetRecord;

    try {
      const authToken = await this.resolveGitHubCloneToken(ctx.orgId, input.repoUrl);
      const cloneArgs = [
        'clone',
        '--depth',
        '1',
        ...(requestedBranch ? ['--branch', requestedBranch] : []),
        '--',
        input.repoUrl,
        stagingDir,
      ];
      await this.runHardenedGit(cloneArgs, this.deps.targetsRoot, {
        network: true,
        authToken,
      });
      if (!existsSync(stagingDir)) {
        mkdirSync(stagingDir, { recursive: true });
      }

      const stagingReal = realpathSync(stagingDir);
      let baseBranch = requestedBranch;
      if (!baseBranch) {
        try {
          const headBranch = (
            await this.runHardenedGit(['rev-parse', '--abbrev-ref', 'HEAD'], stagingReal)
          ).trim();
          baseBranch =
            headBranch && headBranch !== 'HEAD' && SAFE_BRANCH_REGEX.test(headBranch)
              ? headBranch
              : 'main';
        } catch {
          baseBranch = 'main';
        }
      }

      const fallbackDisplayName =
        input.displayName?.trim() || derivedGitHubRepo?.split('/')[1] || targetId;
      const rawYaml = input.pipelineYaml?.trim()
        ? input.pipelineYaml
        : inspectWorkspaceStarterYaml(stagingReal, fallbackDisplayName);

      const compiled = compilePipelineYamlToManifest({
        targetId,
        repoUrl: input.repoUrl,
        baseBranch,
        githubRepo: derivedGitHubRepo,
        displayNameOverride: input.displayName?.trim() || undefined,
        pipelineYaml: rawYaml,
        workspaceDir: stagingReal,
      });

      writeGitManagedMarker(stagingReal, {
        ownerOrgId: ctx.orgId,
        repoUrl: input.repoUrl,
        baseBranch: compiled.manifest.baseBranch,
        createdAt: nowIso,
      });

      renameSync(stagingReal, finalTargetDir);
      movedToFinal = true;

      created = await this.deps.targetsRepo.create(ctx, {
        manifest: compiled.manifest,
        pipelineYaml: compiled.canonicalYaml,
        encryptedEnvText,
        envKeys,
        encryptedSystemEnvText: systemEnv.encrypted,
        systemEnvKeys: systemEnv.keys,
        ownerPrincipalId,
        nowIso,
      });
    } catch (error) {
      if (movedToFinal && existsSync(finalTargetDir)) {
        rmSync(finalTargetDir, { recursive: true, force: true });
      }
      throw error;
    } finally {
      if (existsSync(stagingDir)) {
        rmSync(stagingDir, { recursive: true, force: true });
      }
    }

    this.syncTargetGatewayRoute(ctx.orgId, created);
    const onboarding = await this.rebuildFleetAndSummarize(ctx.orgId, created);

    await this.deps.audits.append(ctx, {
      action: 'security:target:onboard',
      targetType: 'security_target',
      targetId: created.targetId,
      outcome: 'success',
      evidence: this.redactor.redactObject({
        source: 'git_clone',
        repoRef: created.repoRef,
        githubRepo: created.githubRepo,
        baseBranch: created.baseBranch,
        language: created.manifest.runtime.language,
        envKeysCount: created.envKeys.length,
        gatewayUpstreamUrl: created.manifest.production?.upstreamUrl ?? null,
      }),
    });

    const pendingProposal = await this.deps.environmentSetup?.enqueueAuto(ctx, created.targetId);
    const returnedRecord = pendingProposal
      ? { ...created, environmentProposal: pendingProposal }
      : created;

    return {
      target: this.toRegisteredDto(returnedRecord, 'git_clone', {
        ...onboarding.graphStats,
        crossServiceLinksCount: onboarding.crossServiceLinksCount,
      }),
      onboarding,
    };
  }

  async updateConfig(
    ctx: RequestContext,
    targetId: string,
    input: UpdateTargetConfigInput,
  ): Promise<{ target: RegisteredTargetDto; onboarding: TargetOnboardingSummaryDto }> {
    const existing = await this.deps.targetsRepo.getByTargetId(ctx.orgId, targetId);
    if (!existing) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    const nextBranch = input.baseBranch
      ? validateBranchName(input.baseBranch)
      : existing.baseBranch;
    const nextGitHubRepo =
      input.githubRepo === null
        ? undefined
        : input.githubRepo !== undefined
          ? targetManifestSchema.shape.githubRepo.parse(input.githubRepo)
          : (existing.githubRepo ?? undefined);

    let workspaceDir: string | undefined;
    try {
      workspaceDir = resolveContainedPath(this.deps.targetsRoot, targetId, {
        mustExist: true,
        allowRoot: false,
      });
    } catch {
      workspaceDir = undefined;
    }

    const compiled = compilePipelineYamlToManifest({
      targetId,
      repoUrl: existing.repoRef,
      baseBranch: nextBranch,
      githubRepo: nextGitHubRepo,
      displayNameOverride: input.displayName?.trim() || undefined,
      pipelineYaml: input.pipelineYaml,
      workspaceDir,
      existingManifest: existing.manifest,
    });

    let updateEnv = false;
    let encryptedEnvText: string | null = null;
    let envKeys: string[] = [];

    if (input.clearEnv) {
      updateEnv = true;
      encryptedEnvText = null;
      envKeys = [];
    } else if (input.envText !== undefined && input.envText.trim().length > 0) {
      updateEnv = true;
      if (this.deps.vaultCrypto) {
        const encrypted = encryptTargetDotEnv(this.deps.vaultCrypto, input.envText);
        encryptedEnvText = encrypted.encryptedEnvText;
        envKeys = encrypted.envKeys;
      } else {
        const parsedEnv = parseDotEnvText(input.envText);
        envKeys = parsedEnv.envKeys;
      }
    }

    const updateSystemEnv = Boolean(input.clearSystemEnv) || (input.systemEnvText ?? '').trim().length > 0;
    const systemEnv = input.clearSystemEnv ? { encrypted: null, keys: [] } : this.vaultEnvText(input.systemEnvText);

    const meta = readManagedTargetMeta(this.deps.targetsRoot, targetId);
    const source = meta.source;
    const branchChanged = nextBranch !== existing.baseBranch;
    if (source === 'git_clone' && workspaceDir && branchChanged) {
      if (meta.ownerOrgId !== null && meta.ownerOrgId !== ctx.orgId) {
        throw new ForbiddenError('Target workspace belongs to another organization');
      }
      const safety = await this.deps.targetsRepo.inspectDeboardSafety(ctx.orgId, targetId);
      if (
        safety &&
        (safety.blockers.activeRollouts > 0 ||
          safety.blockers.runningAudits > 0 ||
          safety.blockers.inFlightIncidents > 0)
      ) {
        throw new ConflictError(
          `Target '${targetId}' branch cannot be switched while rollouts, audits, or incidents are active`,
          safety.blockers,
        );
      }
      validateGitHttpsUrl(existing.repoRef);
      const authToken = await this.resolveGitHubCloneToken(ctx.orgId, existing.repoRef);
      await this.runHardenedGit(
        ['fetch', '--depth', '50', '--', existing.repoRef, `+refs/heads/${nextBranch}:refs/heads/${nextBranch}`],
        workspaceDir,
        { network: true, authToken },
      );
      await this.runHardenedGit(['checkout', '-B', nextBranch, `refs/heads/${nextBranch}`], workspaceDir);
    }
    if (branchChanged) {
      this.architectureMemory.deleteForTarget({ orgId: ctx.orgId, targetId });
    }

    const nowIso = this.deps.clock.now().toISOString();
    const updated = await this.deps.targetsRepo.updateConfig(ctx.orgId, targetId, {
      manifest: compiled.manifest,
      pipelineYaml: compiled.canonicalYaml,
      encryptedEnvText,
      envKeys,
      updateEnv,
      encryptedSystemEnvText: systemEnv.encrypted,
      systemEnvKeys: systemEnv.keys,
      updateSystemEnv,
      nowIso,
    });
    if (!updated) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    // Only a save of the proposed pipeline applies the proposal; saving the old one (or just the
    // .env) leaves the proposal open for review.
    const applied =
      existing.environmentProposal?.status === 'ready' &&
      existing.environmentProposal.proposedPipelineYaml?.trim() === input.pipelineYaml.trim()
        ? await this.deps.targetsRepo.updateEnvironmentProposal(
            ctx.orgId,
            targetId,
            { ...existing.environmentProposal, status: 'applied', appliedAt: nowIso },
            nowIso,
          )
        : null;
    const finalRecord = applied ?? updated;

    this.syncTargetGatewayRoute(ctx.orgId, finalRecord);
    const onboarding = await this.rebuildFleetAndSummarize(ctx.orgId, finalRecord);

    await this.deps.audits.append(ctx, {
      action: 'security:target:config_updated',
      targetType: 'security_target',
      targetId,
      outcome: 'success',
      evidence: this.redactor.redactObject({
        baseBranch: finalRecord.baseBranch,
        language: finalRecord.manifest.runtime.language,
        updatedEnv: updateEnv,
        envKeysCount: finalRecord.envKeys.length,
        updatedSystemEnv: updateSystemEnv,
        systemEnvKeysCount: finalRecord.systemEnvKeys.length,
        gatewayUpstreamUrl: finalRecord.manifest.production?.upstreamUrl ?? null,
      }),
    });

    return {
      target: this.toRegisteredDto(finalRecord, source, {
        ...onboarding.graphStats,
        crossServiceLinksCount: onboarding.crossServiceLinksCount,
      }),
      onboarding,
    };
  }

  async resync(
    ctx: RequestContext,
    targetId: string,
    opts: { pullRemote?: boolean } = {},
  ): Promise<{ target: RegisteredTargetDto; onboarding: TargetOnboardingSummaryDto }> {
    const existing = await this.deps.targetsRepo.getByTargetId(ctx.orgId, targetId);
    if (!existing) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    const targetDirReal = resolveContainedPath(this.deps.targetsRoot, targetId, {
      mustExist: true,
      allowRoot: false,
    });
    const meta = readManagedTargetMeta(this.deps.targetsRoot, targetId);
    const source = meta.source;
    const willPullRemote = source === 'git_clone' && opts.pullRemote !== false;

    if (willPullRemote) {
      if (meta.ownerOrgId !== null && meta.ownerOrgId !== ctx.orgId) {
        throw new ForbiddenError('Target workspace belongs to another organization');
      }
      const safety = await this.deps.targetsRepo.inspectDeboardSafety(ctx.orgId, targetId);
      if (
        safety &&
        (safety.blockers.activeRollouts > 0 ||
          safety.blockers.runningAudits > 0 ||
          safety.blockers.inFlightIncidents > 0)
      ) {
        throw new ConflictError(
          `Target '${targetId}' cannot be resynced while rollouts, security audits, or incidents are active`,
          safety.blockers,
        );
      }

      validateGitHttpsUrl(existing.repoRef);
      const branch = validateBranchName(existing.baseBranch);
      const authToken = await this.resolveGitHubCloneToken(ctx.orgId, existing.repoRef);
      await this.runHardenedGit(
        ['fetch', '--depth', '50', '--', existing.repoRef, `+refs/heads/${branch}:refs/heads/${branch}`],
        targetDirReal,
        { network: true, authToken },
      );
      await this.runHardenedGit(['reset', '--hard', `refs/heads/${branch}`], targetDirReal);
      this.architectureMemory.deleteForTarget({ orgId: ctx.orgId, targetId });
    }

    const nextLockfiles = detectWorkspaceLockfiles(targetDirReal);
    const nextManifest: TargetManifest = {
      ...existing.manifest,
      dependencyManifests:
        nextLockfiles.length > 0 ? nextLockfiles : existing.manifest.dependencyManifests,
    };

    const nowIso = this.deps.clock.now().toISOString();
    const updated = await this.deps.targetsRepo.updateManifest(
      ctx.orgId,
      targetId,
      nextManifest,
      nowIso,
    );
    if (!updated) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    this.syncTargetGatewayRoute(ctx.orgId, updated);
    const onboarding = await this.rebuildFleetAndSummarize(ctx.orgId, updated);

    await this.deps.audits.append(ctx, {
      action: 'security:target:resync',
      targetType: 'security_target',
      targetId,
      outcome: 'success',
      evidence: this.redactor.redactObject({
        source,
        pulledRemote: willPullRemote,
        baseBranch: updated.baseBranch,
        lockfiles: updated.manifest.dependencyManifests.map((d) => d.lockfilePath),
      }),
    });

    return {
      target: this.toRegisteredDto(updated, source, {
        ...onboarding.graphStats,
        crossServiceLinksCount: onboarding.crossServiceLinksCount,
      }),
      onboarding,
    };
  }

  async prepareSandboxImage(
    ctx: RequestContext,
    targetId: string,
  ): Promise<{ targetId: string } & TargetImageBuildResult> {
    const existing = await this.deps.targetsRepo.getByTargetId(ctx.orgId, targetId);
    if (!existing) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }
    const targetDirReal = resolveContainedPath(this.deps.targetsRoot, targetId, {
      mustExist: true,
      allowRoot: false,
    });
    if (!this.deps.targetImageBuilder) {
      return {
        targetId,
        imageTag: 'antflow-sandbox:latest',
        cacheHit: false,
        built: false,
        durationMs: 0,
        skippedReason: 'docker_unavailable',
      };
    }

    const result = await this.deps.targetImageBuilder.ensureTargetImage(
      targetDirReal,
      existing.manifest,
    );

    await this.deps.audits.append(ctx, {
      action: 'security:target:prepare_sandbox',
      targetType: 'security_target',
      targetId,
      outcome: 'success',
      evidence: {
        imageTag: result.imageTag,
        cacheHit: result.cacheHit,
        built: result.built,
        durationMs: result.durationMs,
        skippedReason: result.skippedReason ?? null,
      },
    });

    return { targetId, ...result };
  }

  async checkDeboard(ctx: RequestContext, targetId: string): Promise<TargetDeboardCheckDto> {
    const safety = await this.deps.targetsRepo.inspectDeboardSafety(ctx.orgId, targetId);
    if (!safety) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    const meta = readManagedTargetMeta(this.deps.targetsRoot, targetId);
    const allTargets = await this.deps.targetsRepo.listAll();
    const noOtherOrgReferencesTarget = allTargets.every(
      (t) => t.targetId !== targetId || t.orgId === ctx.orgId,
    );
    const ownedByOrgOrLegacy = meta.ownerOrgId === null || meta.ownerOrgId === ctx.orgId;
    const willDeleteManagedWorkspace =
      meta.source !== 'fixture' && ownedByOrgOrLegacy && noOtherOrgReferencesTarget;

    return {
      targetId,
      removable: safety.removable,
      source: meta.source,
      blockers: safety.blockers,
      impact: {
        activePoliciesToRevoke: safety.activePoliciesToRevoke,
        historicalIncidentsPreserved: safety.historicalIncidentsPreserved,
        willDeleteManagedWorkspace,
      },
    };
  }

  private pruneTargetWorktrees(
    targetDirReal: string | null,
    findingBranchNames: readonly string[],
    removeAllRepoWorktrees: boolean,
  ): void {
    const worktreesRoot = this.deps.worktreesRoot;
    if (!worktreesRoot || !existsSync(worktreesRoot)) return;

    const worktreesRootReal = realpathSync(worktreesRoot);
    const worktreesPrefix = worktreesRootReal.endsWith(path.sep)
      ? worktreesRootReal
      : `${worktreesRootReal}${path.sep}`;

    const branchWorktreeDirs = new Set(
      findingBranchNames
        .filter((b) => b.startsWith('antflow/fix-'))
        .map((b) => b.slice('antflow/fix-'.length))
        .filter(Boolean),
    );

    const targetGitDirPrefix = targetDirReal
      ? `${path.join(targetDirReal, '.git')}${path.sep}`
      : null;

    for (const entry of readdirSync(worktreesRootReal, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const entryPath = path.join(worktreesRootReal, entry.name);
      const entryReal = realpathSync(entryPath);
      if (!entryReal.startsWith(worktreesPrefix)) continue;

      let shouldRemove = branchWorktreeDirs.has(entry.name);

      if (!shouldRemove && removeAllRepoWorktrees && targetGitDirPrefix) {
        const dotGitPath = path.join(entryReal, '.git');
        if (existsSync(dotGitPath) && lstatSync(dotGitPath).isFile()) {
          const content = readFileSync(dotGitPath, 'utf-8');
          const match = /^gitdir:\s*(.+)$/m.exec(content);
          if (match?.[1]) {
            const rawGitDir = match[1].trim();
            const resolvedGitDir = path.isAbsolute(rawGitDir)
              ? rawGitDir
              : path.resolve(entryReal, rawGitDir);
            if (resolvedGitDir.startsWith(targetGitDirPrefix)) {
              shouldRemove = true;
            }
          }
        }
      }

      if (shouldRemove) {
        rmSync(entryReal, { recursive: true, force: true });
      }
    }
  }

  async deboard(ctx: RequestContext, targetId: string): Promise<TargetDeboardResultDto> {
    const safety = await this.deps.targetsRepo.inspectDeboardSafety(ctx.orgId, targetId);
    if (!safety) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }
    if (!safety.removable) {
      throw new ConflictError(
        `Target '${targetId}' cannot be removed while rollouts, containments, audits, or incidents are active`,
        safety.blockers,
      );
    }

    const meta = readManagedTargetMeta(this.deps.targetsRoot, targetId);
    const source = meta.source;
    let targetDirReal: string | null = null;
    try {
      targetDirReal = resolveContainedPath(this.deps.targetsRoot, targetId, {
        mustExist: true,
        allowRoot: false,
      });
    } catch {
      targetDirReal = null;
    }

    const nowIso = this.deps.clock.now().toISOString();
    const dbResult = await this.deps.targetsRepo.deboardTarget(ctx, targetId, nowIso);

    const remainingAll = await this.deps.targetsRepo.listAll();
    const noOrgReferencesTarget = remainingAll.every((t) => t.targetId !== targetId);
    const ownedByOrgOrLegacy = meta.ownerOrgId === null || meta.ownerOrgId === ctx.orgId;
    const shouldRemoveWorkspace = source !== 'fixture' && ownedByOrgOrLegacy && noOrgReferencesTarget;

    this.pruneTargetWorktrees(
      targetDirReal,
      dbResult.findingBranchNames,
      shouldRemoveWorkspace,
    );

    let workspaceRemoved = false;
    if (shouldRemoveWorkspace && targetDirReal && existsSync(targetDirReal)) {
      rmSync(targetDirReal, { recursive: true, force: true });
      workspaceRemoved = true;
    } else if (targetDirReal && existsSync(path.join(targetDirReal, '.git'))) {
      await this.runHardenedGit(['worktree', 'prune'], targetDirReal).catch(() => undefined);
    }

    this.deps.gateway?.removeTarget(ctx.orgId, targetId);
    this.deps.fleetGraphService?.invalidate(ctx.orgId);
    this.deps.fleetCoordinationService?.removeDepartmentState(ctx.orgId, targetId);
    this.architectureMemory.deleteForTarget({ orgId: ctx.orgId, targetId });

    await this.deps.audits.append(ctx, {
      action: 'security:target:delete',
      targetType: 'security_target',
      targetId,
      outcome: 'success',
      evidence: this.redactor.redactObject({
        source,
        policiesRevoked: dbResult.policiesRevoked,
        workspaceRemoved,
        historicalIncidentsPreserved: safety.historicalIncidentsPreserved,
      }),
    });

    return {
      deletedTargetId: dbResult.deletedTargetId,
      policiesRevoked: dbResult.policiesRevoked,
      workspaceRemoved,
    };
  }
}
