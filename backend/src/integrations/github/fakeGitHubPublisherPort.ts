import type { GitHubPublisherPort } from './githubPublisherPort';

export function createFakeGitHubPublisherPort() {
  const pushedBranches: { worktreePath: string; repo: string; branch: string }[] = [];
  const openedPrs: { repo: string; title: string; head: string; base: string; body: string; number: number; htmlUrl: string; draft: true }[] = [];
  const states = new Map<string, 'open' | 'closed' | 'merged'>();
  const port = {
    branchProtection: { requiresReview: true } as { requiresReview: boolean } | null,
    pushedBranches, openedPrs,
    async getBranchProtection(): Promise<{ requiresReview: boolean } | null> { return port.branchProtection; },
    async pushBranch(worktreePath: string, repo: string, branch: string) { pushedBranches.push({ worktreePath, repo, branch }); },
    async createDraftPullRequest(input: Parameters<GitHubPublisherPort['createDraftPullRequest']>[0]) {
      const existing = openedPrs.find(p => p.repo === input.repo && p.head === input.head && p.base === input.base && states.get(`${p.repo}:${p.number}`) === 'open');
      if (existing) return existing;
      const number = openedPrs.length + 1;
      const pr = { ...input, number, htmlUrl: `https://github.com/${input.repo}/pull/${number}`, draft: true as const };
      openedPrs.push(pr); states.set(`${input.repo}:${number}`, 'open'); return pr;
    },
    async getPullRequestState(repo: string, number: number) { return states.get(`${repo}:${number}`) ?? 'closed'; },
    setPrState(repo: string, number: number, state: 'open' | 'closed' | 'merged') { states.set(`${repo}:${number}`, state); },
  } satisfies GitHubPublisherPort & Record<string, unknown>;
  return port;
}
