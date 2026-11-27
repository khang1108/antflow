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
import type { AuditRepository } from '../core/audit/auditRepository';
import type { RequestContext } from '../core/context';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors';
import type { Clock } from '../core/security';
import type { FleetGraphService } from '../engine/code-graph/fleetGraph.service';
import { targetManifestSchema, type TargetLanguage, type TargetManifest } from '../engine/contracts/types';
import { resolveContainedPath } from '../engine/guardrails/pathContainment';
import { buildSafeChildEnv, createSecretRedactor, type SecretRedactor } from '../engine/guardrails/secretRedactor';
import type { FleetCoordinationService } from '../fleet/fleetCoordination.service';
import type { GitHubIntegrationService } from '../integrations/github/githubIntegration.service';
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

export type TargetSourceKind = 'fixture' | 'git_clone' | 'custom_manifest';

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
  githubIntegration?: Pick<GitHubIntegrationService, 'resolveRepoAccessToken'>;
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

/**
 * Validates that a relative path stays inside `rootReal` and that NO existing
 * path segment (including intermediate directories and dangling symlinks) is a symlink.
 */
function assertSafeRelativeWorkspacePath(
  rootReal: string,
  relativePath: string,
  label: string,
): string {
  const trimmed = relativePath.trim();
  if (!trimmed || path.isAbsolute(trimmed) || trimmed.includes('\\') || trimmed.includes('\0')) {
    throw new ValidationError(`Invalid ${label} '${relativePath}'`);
  }
  const normalized = path.posix.normalize(trimmed);
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    throw new ForbiddenError(`${label} '${relativePath}' escapes target workspace`);
  }
  const candidate = path.resolve(rootReal, normalized);
  const prefix = rootReal.endsWith(path.sep) ? rootReal : `${rootReal}${path.sep}`;
  if (!candidate.startsWith(prefix)) {
    throw new ForbiddenError(`${label} '${relativePath}' escapes target workspace`);
  }

  // Walk every path segment with lstatSync so both symlinked parent dirs and
  // dangling symlinks (for which existsSync returns false) are rejected.
  const segments = normalized.split('/').filter(Boolean);
  let cursor = rootReal;
  for (const segment of segments) {
    cursor = path.join(cursor, segment);
    const stat = lstatIfPresent(cursor);
    if (!stat) break;
    if (stat.isSymbolicLink()) {
      throw new ForbiddenError(`${label} '${relativePath}' must not traverse or target a symlink`);
    }
    const resolved = realpathSync(cursor);
    if (resolved !== rootReal && !resolved.startsWith(prefix)) {
      throw new ForbiddenError(`${label} '${relativePath}' escapes target workspace`);
    }
  }

  return candidate;
}

function ensureSyntheticEnvFile(workspaceDir: string, envFile: string): void {
  const rootReal = realpathSync(workspaceDir);
  const envPath = assertSafeRelativeWorkspacePath(rootReal, envFile, 'envFile');
  const existing = lstatIfPresent(envPath);
  if (existing) {
    if (existing.isSymbolicLink()) {
      throw new ForbiddenError(`envFile '${envFile}' must not be a symlink`);
    }
    if (existing.isDirectory()) {
      throw new ValidationError(`envFile '${envFile}' must be a file, not a directory`);
    }
    return;
  }
  mkdirSync(path.dirname(envPath), { recursive: true });
  writeFileSync(envPath, '', 'utf-8');
}

function readRawManifestBaseBranchPresent(targetDirReal: string): boolean {
  const manifestPath = path.join(targetDirReal, MANIFEST_FILENAME);
  const stat = lstatIfPresent(manifestPath);
  if (!stat || stat.isSymbolicLink() || !stat.isFile()) return false;
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, 'utf-8')) as Record<string, unknown>;
    return typeof parsed.baseBranch === 'string' && parsed.baseBranch.trim().length > 0;
  } catch {
    return false;
  }
}

export function readManagedTargetMeta(fixturesRoot: string, targetId: string): ManagedTargetMeta {
  if (!existsSync(fixturesRoot)) return { source: 'fixture', ownerOrgId: null };
  let targetDirReal: string;
  try {
    targetDirReal = resolveContainedPath(fixturesRoot, targetId, {
      mustExist: true,
      allowRoot: false,
    });
  } catch {
    return { source: 'fixture', ownerOrgId: null };
  }
  const markerPath = path.join(targetDirReal, MANAGED_MARKER_FILENAME);
  const stat = lstatIfPresent(markerPath);
  if (!stat) return { source: 'fixture', ownerOrgId: null };
  try {
    if (stat.isSymbolicLink()) return { source: 'fixture', ownerOrgId: null };
    const markerReal = realpathSync(markerPath);
    const prefix = targetDirReal.endsWith(path.sep) ? targetDirReal : `${targetDirReal}${path.sep}`;
    if (!markerReal.startsWith(prefix)) return { source: 'fixture', ownerOrgId: null };
    const parsed = managedMarkerSchema.safeParse(JSON.parse(readFileSync(markerReal, 'utf-8')));
    if (!parsed.success) return { source: 'fixture', ownerOrgId: null };
    return {
      source: parsed.data.source,
      ownerOrgId: parsed.data.ownerOrgId ?? null,
    };
  } catch {
    return { source: 'fixture', ownerOrgId: null };
  }
}

export function readManagedSource(fixturesRoot: string, targetId: string): TargetSourceKind {
  return readManagedTargetMeta(fixturesRoot, targetId).source;
}

/**
 * Built-in fixtures are shared catalog templates visible to every organization.
 * Org-managed workspaces (`git_clone`, `custom_manifest`) are strictly isolated
 * to their creating `ownerOrgId`.
 */
export function isCatalogEntryVisibleToOrg(meta: ManagedTargetMeta, orgId: string): boolean {
  if (meta.source === 'fixture') return true;
  return meta.ownerOrgId === orgId;
}

function writeManagedMarker(
  targetDirReal: string,
  marker: z.infer<typeof managedMarkerSchema>,
): void {
  const markerPath = assertSafeRelativeWorkspacePath(
    targetDirReal,
    MANAGED_MARKER_FILENAME,
    MANAGED_MARKER_FILENAME,
  );
  writeFileSync(markerPath, `${JSON.stringify(marker, null, 2)}\n`, 'utf-8');
}

export class TargetOnboardingService {
  private readonly gitExec: GitExecFn;
  private readonly redactor: SecretRedactor;

  constructor(private readonly deps: TargetOnboardingServiceDeps) {
    this.gitExec = deps.gitExecImpl ?? defaultGitExec;
    this.redactor = deps.redactor ?? createSecretRedactor();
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
        const meta = readManagedTargetMeta(fixturesRoot, entry.name);
        if (!isCatalogEntryVisibleToOrg(meta, orgId)) continue;
        const manifest = loadTargetManifest({ fixturesRoot, targetId: entry.name });
        catalog.push({
          targetId: manifest.targetId,
          displayName: manifest.displayName,
          repoRef: manifest.repoRef,
          githubRepo: manifest.githubRepo ?? null,
          baseBranch: manifest.baseBranch,
          language: manifest.runtime.language,
          defaultSkillPacks: [...manifest.defaultSkillPacks],
          source: meta.source,
          registered: registeredIds.has(manifest.targetId),
        });
      } catch {
        continue;
      }
    }

    catalog.sort((a, b) => a.targetId.localeCompare(b.targetId));
    return catalog;
  }

  async listRegisteredTargetsWithMeta(orgId: string): Promise<{
    targets: RegisteredTargetDto[];
    fleetCrossServiceLinksCount: number;
  }> {
    const { targetsRepo, fixturesRoot, fleetGraphService } = this.deps;
    const records = await targetsRepo.listByOrg(orgId);
    if (records.length === 0) {
      return { targets: [], fleetCrossServiceLinksCount: 0 };
    }

    const fleetResult = fleetGraphService
      ? await fleetGraphService.getFleetGraph(orgId).catch(() => null)
      : null;

    const targets = records.map((record) => {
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

    return {
      targets,
      fleetCrossServiceLinksCount: fleetResult?.fleet.crossServiceLinks.length ?? 0,
    };
  }

  async listRegisteredTargets(orgId: string): Promise<RegisteredTargetDto[]> {
    const { targets } = await this.listRegisteredTargetsWithMeta(orgId);
    return targets;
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
      const meta = readManagedTargetMeta(this.deps.fixturesRoot, input.targetId);
      if (!isCatalogEntryVisibleToOrg(meta, ctx.orgId)) {
        throw new NotFoundError(`Target '${input.targetId}' not found`);
      }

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
      source = meta.source;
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
      if (lstatIfPresent(finalTargetDir)) {
        throw new ConflictError(`Target workspace '${targetId}' is unavailable; specify a different targetId`);
      }

      const stagingDir = resolveContainedPath(
        this.deps.fixturesRoot,
        `.staging-${randomUUID()}`,
        { mustExist: false, allowRoot: false },
      );

      let movedToFinal = false;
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
        await this.runHardenedGit(cloneArgs, this.deps.fixturesRoot, {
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

        const existingManifestPath = assertSafeRelativeWorkspacePath(
          stagingReal,
          MANIFEST_FILENAME,
          MANIFEST_FILENAME,
        );
        const manifestStat = lstatIfPresent(existingManifestPath);
        let manifest: TargetManifest;

        if (manifestStat) {
          if (manifestStat.isSymbolicLink()) {
            throw new ForbiddenError('Cloned target manifest must not be a symlink');
          }
          if (!manifestStat.isFile()) {
            throw new ValidationError(`Cloned '${MANIFEST_FILENAME}' must be a regular file`);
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
          ownerOrgId: ctx.orgId,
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
      if (lstatIfPresent(manifestPath)) {
        throw new ConflictError(
          `Target manifest for '${targetId}' already exists on disk; use catalog mode or choose another targetId`,
        );
      }

      let createdDirOnDisk = false;
      let manifest: TargetManifest;

      try {
        createdDirOnDisk = !existsSync(targetDir);
        mkdirSync(targetDir, { recursive: true });
        const targetDirReal = realpathSync(targetDir);
        const safeManifestPath = assertSafeRelativeWorkspacePath(
          targetDirReal,
          MANIFEST_FILENAME,
          MANIFEST_FILENAME,
        );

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

        writeFileSync(safeManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
        ensureSyntheticEnvFile(targetDirReal, manifest.runtime.envFile);
        writeManagedMarker(targetDirReal, {
          source: 'custom_manifest',
          ownerOrgId: ctx.orgId,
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
    const meta = readManagedTargetMeta(this.deps.fixturesRoot, targetId);
    const source = meta.source;
    const willPullRemote = source === 'git_clone' && opts.pullRemote !== false;

    let prevHead: string | null = null;
    if (willPullRemote) {
      const safety = await this.deps.targetsRepo.inspectDeboardSafety(ctx.orgId, targetId);
      if (safety && (safety.blockers.activeRollouts > 0 || safety.blockers.runningAudits > 0)) {
        throw new ConflictError(
          `Target '${targetId}' cannot be resynced while rollouts or security audits are running`,
          safety.blockers,
        );
      }

      validateGitHttpsUrl(existing.repoRef);
      const branch = validateBranchName(existing.baseBranch);
      try {
        const rev = (await this.runHardenedGit(['rev-parse', 'HEAD'], targetDirReal)).trim();
        if (/^[a-f0-9]{40,64}$/i.test(rev)) {
          prevHead = rev;
        }
      } catch {
        prevHead = null;
      }

      const authToken = await this.resolveGitHubCloneToken(ctx.orgId, existing.repoRef);
      await this.runHardenedGit(
        ['fetch', '--depth', '1', '--', existing.repoRef, branch],
        targetDirReal,
        { network: true, authToken },
      );
      await this.runHardenedGit(['reset', '--hard', 'FETCH_HEAD'], targetDirReal);
    }

    let manifest: TargetManifest;
    try {
      const manifestPath = assertSafeRelativeWorkspacePath(
        targetDirReal,
        MANIFEST_FILENAME,
        MANIFEST_FILENAME,
      );
      const manifestStat = lstatIfPresent(manifestPath);
      if (manifestStat?.isSymbolicLink()) {
        throw new ForbiddenError('Target manifest must not be a symlink');
      }
      manifest = loadTargetManifest({ fixturesRoot: this.deps.fixturesRoot, targetId });
      if (manifest.targetId !== targetId) {
        throw new ValidationError('manifest.targetId must equal targetId');
      }
      assertRepoRefIsNotInternal(manifest.repoRef);
      assertSafeRelativeWorkspacePath(targetDirReal, manifest.runtime.envFile, 'envFile');
    } catch (error) {
      if (willPullRemote && prevHead) {
        await this.runHardenedGit(['reset', '--hard', prevHead], targetDirReal).catch(() => undefined);
      }
      throw error;
    }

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
        pulledRemote: willPullRemote,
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

    const meta = readManagedTargetMeta(this.deps.fixturesRoot, targetId);

    return {
      targetId,
      removable: safety.removable,
      source: meta.source,
      blockers: safety.blockers,
      impact: {
        activePoliciesToRevoke: safety.activePoliciesToRevoke,
        historicalIncidentsPreserved: safety.historicalIncidentsPreserved,
        willDeleteManagedWorkspace: meta.source !== 'fixture' && meta.ownerOrgId === ctx.orgId,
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

    const meta = readManagedTargetMeta(this.deps.fixturesRoot, targetId);
    const source = meta.source;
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
