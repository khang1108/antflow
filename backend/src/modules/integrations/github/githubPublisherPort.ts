import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import { buildSafeChildEnv } from '../../security-engine/guardrails/secretRedactor';
import type { GitHubIntegrationService } from './githubIntegration.service';
import type { GitHubAppClient } from './githubAppClient';

export interface GitHubPublisherPort {
  getBranchProtection(repo: string, branch: string): Promise<{ requiresReview: boolean } | null>;
  pushBranch(worktreePath: string, repo: string, branch: string): Promise<void>;
  createDraftPullRequest(input: { repo: string; title: string; head: string; base: string; body: string }): Promise<{ number: number; htmlUrl: string }>;
  getPullRequestState(repo: string, prNumber: number): Promise<'open' | 'closed' | 'merged'>;
}
export interface WorktreeResolver {
  resolve(input: { orgId: string; targetId: string; incidentId: string; findingId: string; branchName: string }): Promise<{ worktreePath: string; currentDiffSha256: string }>;
}
export const safeGitArgs = ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'submodule.recurse=false'];
const run = promisify(execFile);
export function createGitHubPublisherPort(deps: { orgId: string; integration: GitHubIntegrationService; client: GitHubAppClient }) : GitHubPublisherPort {
  async function access(repo: string) {
    const normalized = z.string().regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/).parse(repo);
    const [owner, name] = normalized.split('/') as [string, string];
    if (owner === '.' || owner === '..' || name === '.' || name === '..') throw new ValidationError('Invalid repository');
    const credentials = await deps.integration.resolveRepoAccessToken(deps.orgId, name);
    if (!credentials) throw new ValidationError('GitHub is not connected');
    return { owner, repo: name, token: credentials.token };
  }
  return {
    async getBranchProtection(repo, branch) { return deps.client.getBranchProtection({ ...await access(repo), branch }); },
    async getPullRequestState(repo, number) {
      const result = await deps.client.getPullRequest({ ...await access(repo), number });
      return result.merged ? 'merged' : result.state;
    },
    async createDraftPullRequest(input) {
      const auth = await access(input.repo);
      return deps.client.createDraftPullRequest({ ...input, owner: auth.owner, repo: auth.repo, accessToken: auth.token });
    },
    async pushBranch(worktreePath, repo, branch) {
      if (!/^antflow\/fix-[A-Za-z0-9/_-]+$/.test(branch)) throw new ValidationError('Invalid publication branch');
      const auth = await access(repo);
      const dir = await mkdtemp(join(tmpdir(), 'antflow-askpass-'));
      try {
        const askpass = join(dir, 'askpass');
        await writeFile(askpass, '#!/bin/sh\ncase "$1" in *Username*) printf "%s\\n" "x-access-token" ;; *) printf "%s\\n" "$ANTFLOW_PUSH_CREDENTIAL" ;; esac\n', { mode: 0o700 });
        const env = { ...buildSafeChildEnv(), GIT_ASKPASS: askpass, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', ANTFLOW_PUSH_CREDENTIAL: auth.token };
        const branchResult = await run('git', [...safeGitArgs, 'branch', '--show-current'], { cwd: worktreePath, env: buildSafeChildEnv(), timeout: 10000 });
        const status = await run('git', [...safeGitArgs, 'status', '--porcelain', '--untracked-files=all'], { cwd: worktreePath, env: buildSafeChildEnv(), timeout: 10000 });
        if (branchResult.stdout.trim() !== branch || status.stdout.trim()) throw new ValidationError('Publication requires the verified branch and a clean committed worktree');
        const commit = await run('git', [...safeGitArgs, 'rev-parse', '--verify', `refs/heads/${branch}^{commit}`], { cwd: worktreePath, env: buildSafeChildEnv(), timeout: 10000 });
        const sha = z.string().regex(/^[a-f0-9]{40,64}$/).parse(commit.stdout.trim());
        await run('git', [...safeGitArgs, '-c', 'credential.helper=', '-c', 'http.followRedirects=false', 'push', '--', `https://github.com/${auth.owner}/${auth.repo}.git`, `${sha}:refs/heads/${branch}`], { cwd: worktreePath, env, timeout: 30000, maxBuffer: 1024 * 1024 });
      } catch {
        // Child errors include argv/env/stderr: never propagate them to logs or audit.
        throw new ValidationError('GitHub branch push failed');
      } finally { await rm(dir, { recursive: true, force: true }); }
    },
  };
}
