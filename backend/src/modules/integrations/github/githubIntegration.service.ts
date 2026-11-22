import type { SecurityEngineConfig } from '../../../core/config/env';
import { UnauthorizedError, ValidationError } from '../../../core/errors';
import type { Clock, TokenGenerator } from '../../../core/security';
import type { AuditRepository } from '../../../repositories/auditRepository';
import type { RequestContext } from '../../../repositories/types';
import {
  createGitHubAppClient,
  type GitHubAppClient,
  type GitHubRepositorySummary,
} from './githubAppClient';
import type { GitHubIntegrationRepository } from './githubIntegration.repository';

const INSTALL_STATE_TTL_MS = 15 * 60 * 1000;

export interface PublicGitHubInstallationSummary {
  installationId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  permissions: Record<string, string>;
  connectedAt: string;
}

export interface GitHubIntegrationStatus {
  configured: boolean;
  mode: 'github_app' | 'pat_fallback' | 'not_connected';
  appSlug?: string;
  fallbackRepo?: string;
  installation?: PublicGitHubInstallationSummary;
}

export type ResolvedRepoAccessToken =
  | { mode: 'github_app'; token: string; expiresAt: string; installationId: string }
  | { mode: 'pat_fallback'; token: string };

export interface GitHubIntegrationServiceDeps {
  repo: GitHubIntegrationRepository;
  auditRepo: AuditRepository;
  tokenGenerator: TokenGenerator;
  clock: Clock;
  githubConfig?: SecurityEngineConfig['github'];
  webAppUrl?: string;
  fetchImpl?: typeof fetch;
}

export interface GitHubIntegrationService {
  getStatus(ctx: RequestContext): Promise<GitHubIntegrationStatus>;
  startInstall(ctx: RequestContext): Promise<{ installUrl: string }>;
  completeInstallCallback(input: {
    installationId: string;
    state: string;
    setupAction?: string;
    correlationId: string;
  }): Promise<{ redirectUrl?: string; installation: PublicGitHubInstallationSummary }>;
  listRepositories(ctx: RequestContext): Promise<{ repositories: GitHubRepositorySummary[] }>;
  disconnect(ctx: RequestContext): Promise<void>;
  /** Internal backend-only credential resolver; never exposed over HTTP. */
  resolveRepoAccessToken(orgId: string, repoName?: string): Promise<ResolvedRepoAccessToken | null>;
}

function toPublicSummary(row: {
  installationId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  permissions: Record<string, string>;
  updatedAt: string;
}): PublicGitHubInstallationSummary {
  return {
    installationId: row.installationId,
    accountLogin: row.accountLogin,
    accountType: row.accountType,
    repositorySelection: row.repositorySelection,
    permissions: row.permissions,
    connectedAt: row.updatedAt,
  };
}

export function createGitHubIntegrationService(
  deps: GitHubIntegrationServiceDeps,
): GitHubIntegrationService {
  const appConfig = deps.githubConfig?.app;
  const appClient: GitHubAppClient | null = appConfig
    ? createGitHubAppClient({
        appId: appConfig.appId,
        slug: appConfig.slug,
        privateKeyPem: appConfig.privateKey,
        fetchImpl: deps.fetchImpl,
        clock: deps.clock,
      })
    : null;

  return {
    async getStatus(ctx) {
      const stored = await deps.repo.findByOrg(ctx.orgId);
      if (stored && appClient) {
        return {
          configured: true,
          mode: 'github_app',
          appSlug: appClient.slug,
          fallbackRepo: deps.githubConfig?.repo,
          installation: toPublicSummary(stored),
        };
      }
      if (deps.githubConfig?.token) {
        return {
          configured: Boolean(appClient),
          mode: 'pat_fallback',
          appSlug: appClient?.slug,
          fallbackRepo: deps.githubConfig.repo,
        };
      }
      return {
        configured: Boolean(appClient),
        mode: 'not_connected',
        appSlug: appClient?.slug,
        fallbackRepo: deps.githubConfig?.repo,
      };
    },

    async startInstall(ctx) {
      if (!appClient) {
        throw new ValidationError(
          'GitHub App authorization is not configured on the backend (set ANTFLOW_GITHUB_APP_ID, ANTFLOW_GITHUB_APP_SLUG, and private key).',
        );
      }
      const now = deps.clock.now();
      const rawState = deps.tokenGenerator.generateToken();
      await deps.repo.createInstallState({
        state: deps.tokenGenerator.hashToken(rawState),
        orgId: ctx.orgId,
        principalId: ctx.actorId,
        expiresAt: new Date(now.getTime() + INSTALL_STATE_TTL_MS).toISOString(),
        createdAt: now.toISOString(),
      });
      return { installUrl: appClient.buildInstallUrl(rawState) };
    },

    async completeInstallCallback(input) {
      if (!appClient) {
        throw new ValidationError('GitHub App authorization is not configured on the backend.');
      }

      const nowIso = deps.clock.now().toISOString();
      const stateHash = deps.tokenGenerator.hashToken(input.state);
      const consumed = await deps.repo.consumeInstallState(stateHash, nowIso);
      if (!consumed) {
        throw new UnauthorizedError('Invalid, expired, or already-used GitHub installation state.');
      }

      const metadata = await appClient.getInstallation(input.installationId);
      const saved = await deps.repo.upsertInstallation({
        id: deps.tokenGenerator.generateId('ghinst'),
        orgId: consumed.orgId,
        installationId: metadata.installationId,
        accountLogin: metadata.accountLogin,
        accountType: metadata.accountType,
        repositorySelection: metadata.repositorySelection,
        permissions: metadata.permissions,
        connectedByPrincipalId: consumed.principalId,
        nowIso,
      });

      await deps.auditRepo.append(
        {
          orgId: consumed.orgId,
          actorId: consumed.principalId,
          correlationId: input.correlationId,
        },
        {
          action: 'integration:github:connect',
          targetType: 'github_installation',
          targetId: saved.installationId,
          outcome: 'success',
          evidence: {
            accountLogin: saved.accountLogin,
            accountType: saved.accountType,
            repositorySelection: saved.repositorySelection,
            setupAction: input.setupAction ?? 'install',
          },
        },
      );

      const cleanWebUrl = deps.webAppUrl?.replace(/\/+$/, '');
      const redirectUrl = cleanWebUrl ? `${cleanWebUrl}/?github_connected=1` : undefined;
      return {
        redirectUrl,
        installation: toPublicSummary(saved),
      };
    },

    async listRepositories(ctx) {
      if (!appClient) {
        throw new ValidationError('GitHub App authorization is not configured on the backend.');
      }
      const stored = await deps.repo.findByOrg(ctx.orgId);
      if (!stored) {
        throw new ValidationError('No GitHub App installation is connected for this organization.');
      }
      const repositories = await appClient.listInstallationRepositories(stored.installationId);
      return { repositories };
    },

    async disconnect(ctx) {
      const deletedInstallationId = await deps.repo.deleteByOrg(ctx.orgId);
      if (!deletedInstallationId) {
        return;
      }
      appClient?.clearCache(deletedInstallationId);
      await deps.auditRepo.append(ctx, {
        action: 'integration:github:disconnect',
        targetType: 'github_installation',
        targetId: deletedInstallationId,
        outcome: 'success',
      });
    },

    async resolveRepoAccessToken(orgId, repoName) {
      const stored = await deps.repo.findByOrg(orgId);
      if (stored && appClient) {
        const minted = await appClient.mintInstallationToken(
          stored.installationId,
          repoName ? [repoName] : undefined,
        );
        return {
          mode: 'github_app',
          token: minted.token,
          expiresAt: minted.expiresAt,
          installationId: stored.installationId,
        };
      }
      if (deps.githubConfig?.token) {
        return {
          mode: 'pat_fallback',
          token: deps.githubConfig.token,
        };
      }
      return null;
    },
  };
}
