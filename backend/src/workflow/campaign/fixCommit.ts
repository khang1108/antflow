import { z } from 'zod';
import { boundedFetch, EgressError, type FetchFn } from '../../core/http/boundedFetch';
import type { FixCommitEvidence } from '../../contracts/vex';

/**
 * Design §6 step 3: the upstream fix commit's diff is the best statement of the trigger condition.
 * Commits are named by the advisory's own OSV references; they are fetched from the GitHub API
 * only (exact host, HTTPS, no redirects, byte cap, timeout — `boundedFetch`). The diff is public
 * upstream code, but it is still untrusted text when it reaches the analyst.
 */

export const GITHUB_API_HOST = 'api.github.com';
const FETCH_TIMEOUT_MS = 10_000;
const MAX_DIFF_BYTES = 1024 * 1024;
const MAX_COMMITS = 2;
/** What the analyst sees of one diff. */
const ANALYST_DIFF_CHARS = 40_000;

const COMMIT_URL = /^https:\/\/github\.com\/([A-Za-z0-9_.-]{1,100})\/([A-Za-z0-9_.-]{1,100})\/(?:pull\/\d+\/)?commits?\/([0-9a-f]{7,40})(?:[/?#].*)?$/;

const osvReferencesSchema = z
  .object({
    references: z
      .array(z.object({ type: z.string().optional(), url: z.string() }).passthrough())
      .optional(),
  })
  .passthrough();

export interface FixCommitRef {
  owner: string;
  repo: string;
  sha: string;
  url: string;
}

/** GitHub commit references of an OSV record, FIX-typed ones first, at most two. */
export function extractFixCommitRefs(rawAdvisory: unknown): FixCommitRef[] {
  const parsed = osvReferencesSchema.safeParse(rawAdvisory);
  if (!parsed.success) return [];
  const refs = [...(parsed.data.references ?? [])].sort((a, b) => Number(b.type === 'FIX') - Number(a.type === 'FIX'));
  const out: FixCommitRef[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const match = COMMIT_URL.exec(ref.url.trim());
    if (!match) continue;
    const [, owner, repo, sha] = match as unknown as [string, string, string, string];
    const key = `${owner}/${repo}@${sha}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ owner, repo, sha: sha.toLowerCase(), url: `https://github.com/${owner}/${repo}/commit/${sha}` });
    if (out.length >= MAX_COMMITS) break;
  }
  return out;
}

export interface FetchedFixCommit {
  evidence: FixCommitEvidence;
  /** Diff text cut to the analyst budget; empty when it could not be fetched. */
  diff: string;
  error?: string;
}

function filesInDiff(diff: string): string[] {
  const files = new Set<string>();
  for (const line of diff.split('\n')) {
    const match = /^diff --git a\/(\S+) b\//.exec(line);
    if (match) files.add(match[1]!);
    if (files.size >= 50) break;
  }
  return [...files];
}

export async function fetchFixCommits(refs: readonly FixCommitRef[], options: { fetchFn?: FetchFn } = {}): Promise<FetchedFixCommit[]> {
  const out: FetchedFixCommit[] = [];
  for (const ref of refs.slice(0, MAX_COMMITS)) {
    const base = { url: ref.url, repo: `${ref.owner}/${ref.repo}`, sha: ref.sha };
    try {
      const response = await boundedFetch(
        `https://${GITHUB_API_HOST}/repos/${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.repo)}/commits/${ref.sha}`,
        { headers: { accept: 'application/vnd.github.diff', 'user-agent': 'antflow-advisory-chain' } },
        { allowedHosts: [GITHUB_API_HOST], timeoutMs: FETCH_TIMEOUT_MS, maxResponseBytes: MAX_DIFF_BYTES, ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}) },
      );
      if (!response.ok) {
        out.push({ evidence: { ...base, filesChanged: [], truncated: false }, diff: '', error: `GitHub answered ${response.status}` });
        continue;
      }
      const truncated = response.text.length > ANALYST_DIFF_CHARS;
      out.push({
        evidence: { ...base, filesChanged: filesInDiff(response.text), truncated },
        diff: truncated ? response.text.slice(0, ANALYST_DIFF_CHARS) : response.text,
      });
    } catch (error) {
      if (!(error instanceof EgressError)) throw error;
      out.push({ evidence: { ...base, filesChanged: [], truncated: false }, diff: '', error: error.message });
    }
  }
  return out;
}
