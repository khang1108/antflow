import { createSign } from 'node:crypto';
import { z } from 'zod';
import { UnauthorizedError, ValidationError } from '../../../core/errors';
import type { Clock } from '../../../core/security';

const GITHUB_API_BASE = 'https://api.github.com';
const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;

const githubInstallationResponseSchema = z.object({
  id: z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]),
  account: z.object({
    login: z.string(),
    type: z.string(),
  }),
  repository_selection: z.string(),
  permissions: z.record(z.string(), z.string()).default({}),
});

const githubTokenResponseSchema = z.object({
  token: z.string().min(1),
  expires_at: z.string().min(1),
});

const githubReposResponseSchema = z.object({
  repositories: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      full_name: z.string(),
      private: z.boolean(),
      default_branch: z.string(),
      html_url: z.string(),
      clone_url: z.string(),
      permissions: z.record(z.string(), z.boolean()).optional(),
    }),
  ),
});

const githubPullResponseSchema = z.object({
  number: z.number().int().positive(),
  html_url: z.string(),
  draft: z.boolean().optional(),
});

export interface GitHubInstallationMetadata {
  installationId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  permissions: Record<string, string>;
}

export interface GitHubRepositorySummary {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  cloneUrl: string;
  permissions?: Record<string, boolean>;
}

export interface GitHubAppClientOptions {
  appId: string;
  slug: string;
  privateKeyPem: string;
  fetchImpl?: typeof fetch;
  clock?: Clock;
}

export interface GitHubAppClient {
  readonly slug: string;
  buildInstallUrl(state: string): string;
  getInstallation(installationId: string): Promise<GitHubInstallationMetadata>;
  mintInstallationToken(
    installationId: string,
    repositories?: string[],
  ): Promise<{ token: string; expiresAt: string }>;
  listInstallationRepositories(installationId: string): Promise<GitHubRepositorySummary[]>;
  getBranchProtection(input: { token: string; owner: string; repo: string; branch: string }): Promise<{ requiresReview: boolean } | null>;
  getPullRequest(input: { token: string; owner: string; repo: string; number: number }): Promise<{ state: 'open' | 'closed'; merged: boolean }>;
  createDraftPullRequest(input: {
    installationId?: string;
    accessToken?: string;
    owner: string;
    repo: string;
    title: string;
    head: string;
    base: string;
    body: string;
  }): Promise<{ number: number; htmlUrl: string; draft: boolean }>;
  clearCache(installationId?: string): void;
}

/** Signs a GitHub App RS256 JWT valid for 9 minutes (clock-skew backdated 60s). */
export function createGitHubAppJwt(
  appId: string,
  privateKeyPem: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): string {
  const trimmedAppId = appId.trim();
  if (!trimmedAppId || !privateKeyPem.trim()) {
    throw new ValidationError('GitHub App id and private key are required to sign an App JWT.');
  }

  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iat: nowSeconds - 60,
      exp: nowSeconds + 540,
      iss: trimmedAppId,
    }),
  ).toString('base64url');

  try {
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    signer.end();
    const signature = signer.sign(privateKeyPem).toString('base64url');
    return `${header}.${payload}.${signature}`;
  } catch (error) {
    throw new ValidationError(
      `Failed to sign GitHub App JWT: ${error instanceof Error ? error.message : 'invalid private key'}`,
    );
  }
}

function assertNumericInstallationId(installationId: string): string {
  const trimmed = installationId.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new ValidationError('GitHub installation_id must contain digits only.');
  }
  return trimmed;
}

function buildGitHubHeaders(bearerToken: string): Record<string, string> {
  return {
    Authorization: `Bearer ${bearerToken}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'AntFlow-Control-Plane',
  };
}

export function createGitHubAppClient(options: GitHubAppClientOptions): GitHubAppClient {
  const fetchFn = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const clock: Clock = options.clock ?? { now: () => new Date() };
  const tokenCache = new Map<string, { token: string; expiresAt: string; expiresAtMs: number }>();

  const signAppJwt = () =>
    createGitHubAppJwt(options.appId, options.privateKeyPem, Math.floor(clock.now().getTime() / 1000));

  return {
    slug: options.slug,

    buildInstallUrl(state) {
      const url = new URL(`https://github.com/apps/${encodeURIComponent(options.slug)}/installations/new`);
      url.searchParams.set('state', state);
      return url.toString();
    },

    async getInstallation(installationId) {
      const id = assertNumericInstallationId(installationId);
      const res = await fetchFn(`${GITHUB_API_BASE}/app/installations/${id}`, {
        method: 'GET',
        headers: buildGitHubHeaders(signAppJwt()),
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new UnauthorizedError(`GitHub App authentication rejected (${res.status}).`);
        }
        throw new ValidationError(`Failed to look up GitHub installation (${res.status}).`);
      }

      const raw = (await res.json()) as unknown;
      const parsed = githubInstallationResponseSchema.parse(raw);
      return {
        installationId: String(parsed.id),
        accountLogin: parsed.account.login,
        accountType: parsed.account.type,
        repositorySelection: parsed.repository_selection,
        permissions: parsed.permissions,
      };
    },

    async mintInstallationToken(installationId, repositories) {
      const id = assertNumericInstallationId(installationId);
      const normalizedRepos =
        repositories && repositories.length > 0 ? [...repositories].sort() : undefined;
      const cacheKey = `${id}:${normalizedRepos ? normalizedRepos.join(',') : '*'}`;
      const nowMs = clock.now().getTime();

      const cached = tokenCache.get(cacheKey);
      if (cached && cached.expiresAtMs - nowMs > TOKEN_REFRESH_BUFFER_MS) {
        return { token: cached.token, expiresAt: cached.expiresAt };
      }

      const res = await fetchFn(`${GITHUB_API_BASE}/app/installations/${id}/access_tokens`, {
        method: 'POST',
        headers: {
          ...buildGitHubHeaders(signAppJwt()),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(normalizedRepos ? { repositories: normalizedRepos } : {}),
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          throw new UnauthorizedError(`GitHub rejected installation token request (${res.status}).`);
        }
        throw new ValidationError(`GitHub installation token mint failed (${res.status}).`);
      }

      const parsed = githubTokenResponseSchema.parse((await res.json()) as unknown);
      const expiresAtMs = Date.parse(parsed.expires_at);
      if (Number.isFinite(expiresAtMs)) {
        tokenCache.set(cacheKey, { token: parsed.token, expiresAt: parsed.expires_at, expiresAtMs });
      }
      return { token: parsed.token, expiresAt: parsed.expires_at };
    },

    async listInstallationRepositories(installationId) {
      const id = assertNumericInstallationId(installationId);
      const { token } = await this.mintInstallationToken(id);
      const res = await fetchFn(`${GITHUB_API_BASE}/installation/repositories?per_page=100`, {
        method: 'GET',
        headers: buildGitHubHeaders(token),
      });
      if (!res.ok) {
        throw new ValidationError(`Failed to list GitHub installation repositories (${res.status}).`);
      }

      const parsed = githubReposResponseSchema.parse((await res.json()) as unknown);
      return parsed.repositories.map((repo) => ({
        id: repo.id,
        name: repo.name,
        fullName: repo.full_name,
        private: repo.private,
        defaultBranch: repo.default_branch,
        htmlUrl: repo.html_url,
        cloneUrl: repo.clone_url,
        permissions: repo.permissions,
      }));
    },

    async getBranchProtection(input) {
      const res = await fetchFn(`${GITHUB_API_BASE}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/branches/${encodeURIComponent(input.branch)}/protection`, { headers: buildGitHubHeaders(input.token), redirect: 'error' });
      if (res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw new ValidationError(`Branch protection lookup failed (${res.status})`);
      const parsed = z.object({ required_pull_request_reviews: z.object({ required_approving_review_count: z.number().int().nonnegative() }).nullable().optional() }).parse(await res.json());
      return { requiresReview: (parsed.required_pull_request_reviews?.required_approving_review_count ?? 0) >= 1 };
    },

    async getPullRequest(input) {
      const res = await fetchFn(`${GITHUB_API_BASE}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls/${input.number}`, { headers: buildGitHubHeaders(input.token), redirect: 'error' });
      if (!res.ok) throw new ValidationError(`Pull request lookup failed (${res.status})`);
      return z.object({ state: z.enum(['open', 'closed']), merged: z.boolean() }).parse(await res.json());
    },

    async createDraftPullRequest(input) {
      const token = input.accessToken ?? (await this.mintInstallationToken(assertNumericInstallationId(input.installationId ?? ''), [input.repo])).token;
      const pullsUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls`;
      const adoptExisting = async () => {
        const query = new URLSearchParams({ head: `${input.owner}:${input.head}`, base: input.base, state: 'open' });
        const response = await fetchFn(`${pullsUrl}?${query}`, { headers: buildGitHubHeaders(token), redirect: 'error' });
        if (!response.ok) throw new ValidationError(`Draft PR reconciliation failed (${response.status})`);
        const rows = z.array(githubPullResponseSchema.extend({ draft: z.boolean(), head: z.object({ ref: z.string() }), base: z.object({ ref: z.string() }) })).parse(await response.json());
        const existing = rows.find(row => row.head.ref === input.head && row.base.ref === input.base);
        if (!existing) return null;
        if (!existing.draft) throw new ValidationError('Existing pull request is not a draft');
        return { number: existing.number, htmlUrl: existing.html_url, draft: true };
      };
      const existing = await adoptExisting();
      if (existing) return existing;
      const res = await fetchFn(
        `${GITHUB_API_BASE}/repos/${encodeURIComponent(input.owner)}/${encodeURIComponent(input.repo)}/pulls`,
        {
          method: 'POST',
          headers: {
            ...buildGitHubHeaders(token),
            'Content-Type': 'application/json',
          },
          redirect: 'error',
          body: JSON.stringify({
            title: input.title,
            head: input.head,
            base: input.base,
            body: input.body,
            draft: true,
          }),
        },
      );
      if (res.status === 422) {
        const adopted = await adoptExisting();
        if (adopted) return adopted;
      }
      if (!res.ok) {
        throw new ValidationError(`GitHub Draft PR creation failed (${res.status}).`);
      }

      const parsed = githubPullResponseSchema.parse((await res.json()) as unknown);
      if (parsed.draft !== true) throw new ValidationError('GitHub did not confirm a draft pull request');
      return {
        number: parsed.number,
        htmlUrl: parsed.html_url,
        draft: true,
      };
    },

    clearCache(installationId) {
      if (!installationId) {
        tokenCache.clear();
        return;
      }
      const prefix = `${installationId}:`;
      for (const key of tokenCache.keys()) {
        if (key.startsWith(prefix)) {
          tokenCache.delete(key);
        }
      }
    },
  };
}
