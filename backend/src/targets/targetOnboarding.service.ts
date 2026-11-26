import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { OrganizationRepository } from '../auth/organization.repository';
import type { AuditRepository } from '../core/audit/auditRepository';
import type { RequestContext } from '../core/context';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors';
import type { Clock } from '../core/security';
import type { FleetGraphService } from '../engine/code-graph/fleetGraph.service';
import { targetManifestSchema, type TargetLanguage, type TargetManifest } from '../engine/contracts/types';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import { buildSafeChildEnv, createSecretRedactor, type SecretRedactor } from '../engine/guardrails/secretRedactor';
import type { FleetCoordinationService } from '../fleet/fleetCoordination.service';
import {
  assertRepoRefIsNotInternal,
  GIT_SAFE_ARGS,
  loadTargetManifest,
} from './targetRegistry';
import type {
  SecurityTargetRecord,
  SecurityTargetsRepository,
  TargetDeboardBlockers,
} from './targets.repository';

const execFileAsync = promisify(execFile);

const MANAGED_MARKER_FILENAME = '.antflow-managed.json';
const MANIFEST_FILENAME = 'antflow.target.json';
const GIT_CLONE_TIMEOUT_MS = 30_000;
const SAFE_BRANCH_REGEX = /^[A-Za-z0-9._/-]{1,120}$/;
const GITHUB_OWNER_REPO_REGEX = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;

export type TargetSourceKind = 'fixture' | 'git_clone' | 'custom_manifest';

const managedMarkerSchema = z.object({
  source: z.enum(['git_clone', 'custom_manifest']),
  repoUrl: z.string().optional(),
  baseBranch: z.string().optional(),
  createdAt: z.string().optional(),
});

export const catalogTargetEntrySchema = z.object({
  targetId: z.string(),
  displayName: z.string(),
  repoRef: z.string(),
  githubRepo: z.string().nullable(),
  baseBranch: z.string(),
  language: z.enum(['node_ts', 'python', 'other']),
  defaultSkillPacks: z.array(z.string()),
  source: z.enum(['fixture', 'git_clone', 'custom_manifest']),
  registered: z.boolean(),
});
export type TargetCatalogEntryDto = z.infer<typeof catalogTargetEntrySchema>;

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
  defaultSkillPacks: string[];
  source: TargetSourceKind;
  graphStats?: TargetGraphStatsDto;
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

export type OnboardTargetInput =
  | {
      mode: 'catalog';
      targetId: string;
      githubRepo?: string;
      ownerPrincipalId?: string;
    }
  | {
      mode: 'git_clone';
      repoUrl: string;
      targetId?: string;
      displayName?: string;
      baseBranch?: string;
      githubRepo?: string;
      ownerPrincipalId?: string;
      runtime?: {
        language?: TargetLanguage;
        startCommand?: string;
        healthUrl?: string;
        testCommand?: string;
        envFile?: string;
      };
      defaultSkillPacks?: string[];
    }
  | {
      mode: 'manifest_init';
      targetId: string;
      displayName: string;
      repoRef: string;
      baseBranch?: string;
      githubRepo?: string;
      ownerPrincipalId?: string;
      runtime: {
        language: TargetLanguage;
        startCommand: string;
        healthUrl?: string;
        testCommand: string;
        envFile?: string;
      };
      defaultSkillPacks?: string[];
    };

export type GitExecFn = (
  args: string[],
  options: { cwd: string; env: Record<string, string>; timeoutMs: number },
) => Promise<string> | string;

export interface TargetOnboardingServiceDeps {
  targetsRepo: SecurityTargetsRepository;
  orgRepo: OrganizationRepository;
  audits: AuditRepository;
  clock: Clock;
  fixturesRoot: string;
  worktreesRoot?: string;
  fleetGraphService?: FleetGraphService;
  fleetCoordinationService?: FleetCoordinationService;
  gitExecImpl?: GitExecFn;
  redactor?: SecretRedactor;
}

const DEFAULT_RUNTIME_BY_LANGUAGE: Record<
  TargetLanguage,
  { startCommand: string; testCommand: string }
> = {
  node_ts: { startCommand: 'npm start', testCommand: 'npm test' },
  python: { startCommand: 'uvicorn app:app --host 0.0.0.0 --port 8000', testCommand: 'pytest' },
  other: { startCommand: 'echo "manual runtime"', testCommand: 'echo "no automated test runner"' },
};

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

function detectLanguageInDir(repoDir: string): TargetLanguage {
  if (
    existsSync(path.join(repoDir, 'package.json')) ||
    existsSync(path.join(repoDir, 'tsconfig.json'))
  ) {
    return 'node_ts';
  }
  if (
    existsSync(path.join(repoDir, 'pyproject.toml')) ||
    existsSync(path.join(repoDir, 'requirements.txt'))
  ) {
    return 'python';
  }
  return 'other';
}

function assertSafeRelativeEnvPath(rootReal: string, envFile: string): string {
  const trimmed = envFile.trim();
  if (!trimmed || path.isAbsolute(trimmed) || trimmed.includes('\\') || trimmed.includes('\0')) {
    throw new ValidationError(`Invalid envFile '${envFile}'`);
  }
  const normalized = path.posix.normalize(trimmed);
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new ForbiddenError(`envFile '${envFile}' escapes target workspace`);
  }
  const candidate = path.resolve(rootReal, normalized);
  const prefix = rootReal.endsWith(path.sep) ? rootReal : `${rootReal}${path.sep}`;
  if (!candidate.startsWith(prefix)) {
    throw new ForbiddenError(`envFile '${envFile}' escapes target workspace`);
  }
  if (existsSync(candidate)) {
    if (lstatSync(candidate).isSymbolicLink()) {
      throw new ForbiddenError(`envFile '${envFile}' must not be a symlink`);
    }
    const resolved = realpathSync(candidate);
    if (!resolved.startsWith(prefix)) {
      throw new ForbiddenError(`envFile '${envFile}' escapes target workspace`);
    }
  }
  return candidate;
}

function ensureSyntheticEnvFile(workspaceDir: string, envFile: string): void {
  const rootReal = realpathSync(workspaceDir);
  const envPath = assertSafeRelativeEnvPath(rootReal, envFile);
  if (!existsSync(envPath)) {
    mkdirSync(path.dirname(envPath), { recursive: true });
    writeFileSync(envPath, '', 'utf-8');
  }
}

function readRawManifestBaseBranchPresent(targetDirReal: string): boolean {
  const manifestPath = path.join(targetDirReal, MANIFEST_FILENAME);
  if (!existsSync(manifestPath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf-8')) as Record<string, unknown>;
    return typeof parsed.baseBranch === 'string' && parsed.baseBranch.trim().length > 0;
  } catch {
    return false;
  }
}

export function readManagedSource(fixturesRoot: string, targetId: string): TargetSourceKind {
  if (!existsSync(fixturesRoot)) return 'fixture';
  let targetDirReal: string;
  try {
    targetDirReal = resolveContainedPath(fixturesRoot, targetId, {
      mustExist: true,
      allowRoot: false,
    });
  } catch {
    return 'fixture';
  }
  const markerPath = path.join(targetDirReal, MANAGED_MARKER_FILENAME);
  if (!existsSync(markerPath)) return 'fixture';
  try {
    if (lstatSync(markerPath).isSymbolicLink()) return 'fixture';
    const markerReal = realpathSync(markerPath);
    const prefix = targetDirReal.endsWith(path.sep) ? targetDirReal : `${targetDirReal}${path.sep}`;
    if (!markerReal.startsWith(prefix)) return 'fixture';
    const parsed = managedMarkerSchema.safeParse(JSON.parse(readFileSync(markerReal, 'utf-8')));
    return parsed.success ? parsed.data.source : 'fixture';
  } catch {
    return 'fixture';
  }
}

function writeManagedMarker(
  targetDirReal: string,
  marker: z.infer<typeof managedMarkerSchema>,
): void {
  writeFileSync(
    path.join(targetDirReal, MANAGED_MARKER_FILENAME),
    `${JSON.stringify(marker, null, 2)}\n`,
    'utf-8',
  );
}

export class TargetOnboardingService {
  private readonly gitExec: GitExecFn;
  private readonly redactor: SecretRedactor;

  constructor(private readonly deps: TargetOnboardingServiceDeps) {
    this.gitExec = deps.gitExecImpl ?? defaultGitExec;
    this.redactor = deps.redactor ?? createSecretRedactor();
  }

  private async runHardenedGit(subArgs: string[], cwd: string): Promise<string> {
    const env = buildSafeChildEnv(process.env, { GIT_TERMINAL_PROMPT: '0' });
    try {
      return await this.gitExec([...GIT_SAFE_ARGS, ...subArgs], {
        cwd,
        env,
        timeoutMs: GIT_CLONE_TIMEOUT_MS,
      });
    } catch (error) {
      if (error instanceof ForbiddenError || error instanceof ConflictError || error instanceof NotFoundError) {
        throw error;
      }
      const raw = error instanceof Error ? error.message : String(error);
      throw new ValidationError(`git ${subArgs[0] ?? 'exec'} failed: ${this.redactor.redact(raw)}`);
    }
  }

  private async assertActivePrincipal(orgId: string, principalId: string): Promise<void> {
    const principal = await this.deps.orgRepo.getPrincipalById(orgId, principalId);
    if (!principal || principal.isActive === false) {
      throw new ValidationError('ownerPrincipalId must be an active principal of this organization');
    }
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

  async listCatalog(orgId: string): Promise<TargetCatalogEntryDto[]> {
    const { fixturesRoot, targetsRepo } = this.deps;
    if (!existsSync(fixturesRoot)) {
      return [];
    }

    const registered = await targetsRepo.listByOrg(orgId);
    const registeredIds = new Set(registered.map((t) => t.targetId));

    const entries = readdirSync(fixturesRoot, { withFileTypes: true });
    const catalog: TargetCatalogEntryDto[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('.staging-') || entry.name.startsWith('.')) continue;

      try {
        const manifest = loadTargetManifest({ fixturesRoot, targetId: entry.name });
        const source = readManagedSource(fixturesRoot, manifest.targetId);
        catalog.push({
          targetId: manifest.targetId,
          displayName: manifest.displayName,
          repoRef: manifest.repoRef,
          githubRepo: manifest.githubRepo ?? null,
          baseBranch: manifest.baseBranch,
          language: manifest.runtime.language,
          defaultSkillPacks: [...manifest.defaultSkillPacks],
          source,
          registered: registeredIds.has(manifest.targetId),
        });
      } catch {
        continue;
      }
    }

    catalog.sort((a, b) => a.targetId.localeCompare(b.targetId));
    return catalog;
  }

  async listRegisteredTargets(orgId: string): Promise<RegisteredTargetDto[]> {
    const { targetsRepo, fixturesRoot, fleetGraphService } = this.deps;
    const records = await targetsRepo.listByOrg(orgId);
    if (records.length === 0) return [];

    const fleetResult = fleetGraphService
      ? await fleetGraphService.getFleetGraph(orgId).catch(() => null)
      : null;

    return records.map((record) => {
      const source = readManagedSource(fixturesRoot, record.targetId);
      const cachedStats = fleetGraphService?.getCachedTargetStats(orgId, record.targetId) ?? null;
      const crossServiceLinksCount = fleetResult
        ? fleetResult.fleet.crossServiceLinks.filter(
            (l) => l.producerServiceId === record.targetId || l.consumerServiceId === record.targetId,
          ).length
        : 0;

      return {
        ...record,
        language: record.manifest.runtime.language,
        defaultSkillPacks: [...record.manifest.defaultSkillPacks],
        source,
        ...(cachedStats
          ? {
              graphStats: {
                ...cachedStats,
                crossServiceLinksCount,
              },
            }
          : {}),
      };
    });
  }

  async onboard(
    ctx: RequestContext,
    input: OnboardTargetInput,
  ): Promise<{ target: RegisteredTargetDto; onboarding: TargetOnboardingSummaryDto }> {
    const ownerPrincipalId = input.ownerPrincipalId ?? ctx.actorId;
    await this.assertActivePrincipal(ctx.orgId, ownerPrincipalId);

    const nowIso = this.deps.clock.now().toISOString();
    let created: SecurityTargetRecord;
    let source: TargetSourceKind;

    if (input.mode === 'catalog') {
      const manifest = loadTargetManifest({
        fixturesRoot: this.deps.fixturesRoot,
        targetId: input.targetId,
      });
      if (manifest.targetId !== input.targetId) {
        throw new ValidationError('manifest.targetId must equal targetId');
      }
      assertRepoRefIsNotInternal(manifest.repoRef);
      if (input.githubRepo && manifest.githubRepo && input.githubRepo !== manifest.githubRepo) {
        throw new ValidationError(
          'githubRepo conflicts with the githubRepo declared in the target manifest',
        );
      }
      if (await this.deps.targetsRepo.getByTargetId(ctx.orgId, input.targetId)) {
        throw new ConflictError(`Target '${input.targetId}' is already registered`);
      }

      const githubRepo = manifest.githubRepo ?? input.githubRepo;
      created = await this.deps.targetsRepo.create(ctx, {
        manifest: githubRepo ? { ...manifest, githubRepo } : manifest,
        ownerPrincipalId,
        nowIso,
      });
      source = readManagedSource(this.deps.fixturesRoot, created.targetId);
    } else if (input.mode === 'git_clone') {
      const parsedUrl = validateGitHttpsUrl(input.repoUrl);
      const targetId = input.targetId
        ? targetManifestSchema.shape.targetId.parse(input.targetId)
        : deriveSlugFromUrl(parsedUrl);
      const requestedBranch = input.baseBranch ? validateBranchName(input.baseBranch) : undefined;
      const derivedGitHubRepo = input.githubRepo ?? deriveGitHubRepoFromUrl(parsedUrl);

      if (await this.deps.targetsRepo.getByTargetId(ctx.orgId, targetId)) {
        throw new ConflictError(`Target '${targetId}' is already registered`);
      }

      mkdirSync(this.deps.fixturesRoot, { recursive: true });
      const finalTargetDir = resolveContainedPath(this.deps.fixturesRoot, targetId, {
        mustExist: false,
        allowRoot: false,
      });
      if (existsSync(finalTargetDir)) {
        throw new ConflictError(`Target workspace '${targetId}' already exists on disk`);
      }

      const stagingDir = resolveContainedPath(
        this.deps.fixturesRoot,
        `.staging-${randomUUID()}`,
        { mustExist: false, allowRoot: false },
      );

      let movedToFinal = false;
      try {
        const cloneArgs = [
          'clone',
          '--depth',
          '1',
          ...(requestedBranch ? ['--branch', requestedBranch] : []),
          '--',
          input.repoUrl,
          stagingDir,
        ];
        await this.runHardenedGit(cloneArgs, this.deps.fixturesRoot);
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

        const existingManifestPath = path.join(stagingReal, MANIFEST_FILENAME);
        let manifest: TargetManifest;

        if (existsSync(existingManifestPath)) {
          if (lstatSync(existingManifestPath).isSymbolicLink()) {
            throw new ForbiddenError('Cloned target manifest must not be a symlink');
          }
          let rawJson: unknown;
          try {
            rawJson = JSON.parse(readFileSync(existingManifestPath, 'utf-8'));
          } catch {
            throw new ValidationError(`Cloned '${MANIFEST_FILENAME}' is not valid JSON`);
          }
          const parsed = targetManifestSchema.safeParse(rawJson);
          if (!parsed.success) {
            throw new ValidationError(
              `Cloned '${MANIFEST_FILENAME}' failed schema validation`,
              parsed.error.issues,
            );
          }
          if (parsed.data.targetId !== targetId) {
            throw new ValidationError(
              `Cloned manifest targetId '${parsed.data.targetId}' does not match '${targetId}'`,
            );
          }
          assertRepoRefIsNotInternal(parsed.data.repoRef);
          if (
            input.githubRepo &&
            parsed.data.githubRepo &&
            input.githubRepo !== parsed.data.githubRepo
          ) {
            throw new ValidationError(
              'githubRepo conflicts with the githubRepo declared in the cloned manifest',
            );
          }
          const hasExplicitBranch = readRawManifestBaseBranchPresent(stagingReal);
          const mergedGitHubRepo = parsed.data.githubRepo ?? derivedGitHubRepo;
          manifest = {
            ...parsed.data,
            ...(mergedGitHubRepo ? { githubRepo: mergedGitHubRepo } : {}),
            ...(requestedBranch && !hasExplicitBranch ? { baseBranch: requestedBranch } : {}),
          };
        } else {
          const detectedLanguage = input.runtime?.language ?? detectLanguageInDir(stagingReal);
          const defaults = DEFAULT_RUNTIME_BY_LANGUAGE[detectedLanguage];
          const displayName =
            input.displayName?.trim() ||
            derivedGitHubRepo?.split('/')[1] ||
            targetId;

          manifest = targetManifestSchema.parse({
            targetId,
            displayName,
            repoRef: input.repoUrl,
            ...(derivedGitHubRepo ? { githubRepo: derivedGitHubRepo } : {}),
            baseBranch,
            runtime: {
              language: detectedLanguage,
              startCommand: input.runtime?.startCommand ?? defaults.startCommand,
              ...(input.runtime?.healthUrl ? { healthUrl: input.runtime.healthUrl } : {}),
              testCommand: input.runtime?.testCommand ?? defaults.testCommand,
              envFile: input.runtime?.envFile ?? '.env.sandbox',
            },
            defaultSkillPacks: input.defaultSkillPacks ?? ['owasp-deep'],
          });

          writeFileSync(
            existingManifestPath,
            `${JSON.stringify(manifest, null, 2)}\n`,
            'utf-8',
          );
        }

        ensureSyntheticEnvFile(stagingReal, manifest.runtime.envFile);
        writeManagedMarker(stagingReal, {
          source: 'git_clone',
          repoUrl: input.repoUrl,
          baseBranch: manifest.baseBranch,
          createdAt: nowIso,
        });

        renameSync(stagingReal, finalTargetDir);
        movedToFinal = true;

        const loaded = loadTargetManifest({ fixturesRoot: this.deps.fixturesRoot, targetId });
        const finalManifest: TargetManifest = {
          ...loaded,
          ...(manifest.githubRepo ? { githubRepo: manifest.githubRepo } : {}),
          baseBranch: manifest.baseBranch,
        };

        created = await this.deps.targetsRepo.create(ctx, {
          manifest: finalManifest,
          ownerPrincipalId,
          nowIso,
        });
        source = 'git_clone';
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
    } else {
      assertRepoRefIsNotInternal(input.repoRef);
      const baseBranch = validateBranchName(input.baseBranch ?? 'main');
      const targetId = targetManifestSchema.shape.targetId.parse(input.targetId);

      if (await this.deps.targetsRepo.getByTargetId(ctx.orgId, targetId)) {
        throw new ConflictError(`Target '${targetId}' is already registered`);
      }

      mkdirSync(this.deps.fixturesRoot, { recursive: true });
      const targetDir = resolveContainedPath(this.deps.fixturesRoot, targetId, {
        mustExist: false,
        allowRoot: false,
      });
      const manifestPath = path.join(targetDir, MANIFEST_FILENAME);
      let createdDirOnDisk = false;
      let manifest: TargetManifest;

      try {
        if (!existsSync(manifestPath)) {
          createdDirOnDisk = !existsSync(targetDir);
          mkdirSync(targetDir, { recursive: true });
          const targetDirReal = realpathSync(targetDir);

          manifest = targetManifestSchema.parse({
            targetId,
            displayName: input.displayName,
            repoRef: input.repoRef,
            ...(input.githubRepo ? { githubRepo: input.githubRepo } : {}),
            baseBranch,
            runtime: {
              language: input.runtime.language,
              startCommand: input.runtime.startCommand,
              ...(input.runtime.healthUrl ? { healthUrl: input.runtime.healthUrl } : {}),
              testCommand: input.runtime.testCommand,
              envFile: input.runtime.envFile ?? '.env.sandbox',
            },
            defaultSkillPacks: input.defaultSkillPacks ?? ['owasp-deep'],
          });

          writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
          ensureSyntheticEnvFile(targetDirReal, manifest.runtime.envFile);
          writeManagedMarker(targetDirReal, {
            source: 'custom_manifest',
            baseBranch: manifest.baseBranch,
            createdAt: nowIso,
          });

          if (!existsSync(path.join(targetDirReal, '.git'))) {
            await this.runHardenedGit(['init', '-b', manifest.baseBranch], targetDirReal);
            await this.runHardenedGit(['add', '.'], targetDirReal);
            await this.runHardenedGit(
              [
                '-c',
                'user.name=AntFlow',
                '-c',
                'user.email=sandbox@antflow.local',
                'commit',
                '-m',
                'chore: initialize antflow target manifest',
              ],
              targetDirReal,
            );
          }
          source = 'custom_manifest';
        } else {
          const onDisk = loadTargetManifest({ fixturesRoot: this.deps.fixturesRoot, targetId });
          if (input.githubRepo && onDisk.githubRepo && input.githubRepo !== onDisk.githubRepo) {
            throw new ValidationError(
              'githubRepo conflicts with the githubRepo declared in the target manifest',
            );
          }
          const githubRepo = onDisk.githubRepo ?? input.githubRepo;
          manifest = githubRepo ? { ...onDisk, githubRepo } : onDisk;
          source = readManagedSource(this.deps.fixturesRoot, targetId);
        }

        created = await this.deps.targetsRepo.create(ctx, {
          manifest,
          ownerPrincipalId,
          nowIso,
        });
      } catch (error) {
        if (createdDirOnDisk && existsSync(targetDir)) {
          rmSync(targetDir, { recursive: true, force: true });
        }
        throw error;
      }
    }

    const onboarding = await this.rebuildFleetAndSummarize(ctx.orgId, created);

    await this.deps.audits.append(ctx, {
      action: 'security:target:onboard',
      targetType: 'security_target',
      targetId: created.targetId,
      outcome: 'success',
      evidence: this.redactor.redactObject({
        mode: input.mode,
        source,
        repoRef: created.repoRef,
        githubRepo: created.githubRepo,
        baseBranch: created.baseBranch,
        language: created.manifest.runtime.language,
      }),
    });

    return {
      target: {
        ...created,
        language: created.manifest.runtime.language,
        defaultSkillPacks: [...created.manifest.defaultSkillPacks],
        source,
      },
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

    const targetDirReal = resolveContainedPath(this.deps.fixturesRoot, targetId, {
      mustExist: true,
      allowRoot: false,
    });
    const source = readManagedSource(this.deps.fixturesRoot, targetId);

    if (source === 'git_clone' && opts.pullRemote !== false) {
      assertRepoRefIsNotInternal(existing.repoRef);
      const branch = validateBranchName(existing.baseBranch);
      await this.runHardenedGit(['fetch', '--depth', '1', 'origin', branch], targetDirReal);
      await this.runHardenedGit(['reset', '--hard', 'FETCH_HEAD'], targetDirReal);
    }

    const manifest = loadTargetManifest({ fixturesRoot: this.deps.fixturesRoot, targetId });
    if (manifest.targetId !== targetId) {
      throw new ValidationError('manifest.targetId must equal targetId');
    }
    assertRepoRefIsNotInternal(manifest.repoRef);

    const githubRepo = manifest.githubRepo ?? existing.githubRepo ?? undefined;
    const hasExplicitBranch = readRawManifestBaseBranchPresent(targetDirReal);
    const baseBranch = hasExplicitBranch ? manifest.baseBranch : existing.baseBranch;
    const next: TargetManifest = {
      ...manifest,
      ...(githubRepo ? { githubRepo } : {}),
      baseBranch,
    };

    const nowIso = this.deps.clock.now().toISOString();
    const updated = await this.deps.targetsRepo.updateManifest(ctx.orgId, targetId, next, nowIso);
    if (!updated) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    const onboarding = await this.rebuildFleetAndSummarize(ctx.orgId, updated);

    await this.deps.audits.append(ctx, {
      action: 'security:target:resync',
      targetType: 'security_target',
      targetId,
      outcome: 'success',
      evidence: this.redactor.redactObject({
        source,
        pulledRemote: source === 'git_clone' && opts.pullRemote !== false,
        before: {
          repoRef: existing.repoRef,
          githubRepo: existing.githubRepo,
          baseBranch: existing.baseBranch,
        },
        after: {
          repoRef: updated.repoRef,
          githubRepo: updated.githubRepo,
          baseBranch: updated.baseBranch,
        },
      }),
    });

    return {
      target: {
        ...updated,
        language: updated.manifest.runtime.language,
        defaultSkillPacks: [...updated.manifest.defaultSkillPacks],
        source,
      },
      onboarding,
    };
  }

  async checkDeboard(ctx: RequestContext, targetId: string): Promise<TargetDeboardCheckDto> {
    const safety = await this.deps.targetsRepo.inspectDeboardSafety(ctx.orgId, targetId);
    if (!safety) {
      throw new NotFoundError(`Target '${targetId}' not found`);
    }

    const source = readManagedSource(this.deps.fixturesRoot, targetId);
    const allTargets = await this.deps.targetsRepo.listAll();
    const sharedByAnotherOrg = allTargets.some(
      (t) => t.targetId === targetId && t.orgId !== ctx.orgId,
    );

    return {
      targetId,
      removable: safety.removable,
      source,
      blockers: safety.blockers,
      impact: {
        activePoliciesToRevoke: safety.activePoliciesToRevoke,
        historicalIncidentsPreserved: safety.historicalIncidentsPreserved,
        willDeleteManagedWorkspace: source !== 'fixture' && !sharedByAnotherOrg,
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

    const source = readManagedSource(this.deps.fixturesRoot, targetId);
    let targetDirReal: string | null = null;
    try {
      targetDirReal = resolveContainedPath(this.deps.fixturesRoot, targetId, {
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
    const shouldRemoveWorkspace = source !== 'fixture' && noOrgReferencesTarget;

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

    this.deps.fleetGraphService?.invalidate(ctx.orgId);
    this.deps.fleetCoordinationService?.removeDepartmentState(ctx.orgId, targetId);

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
