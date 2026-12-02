import { describe, expect, it, vi } from 'vitest';
import { extractFixCommitRefs, fetchFixCommits } from './fixCommit';

describe('design §6 step 3 — upstream fix commit', () => {
  it('takes GitHub commit references only, FIX-typed first, at most two', () => {
    const refs = extractFixCommitRefs({
      references: [
        { type: 'WEB', url: 'https://github.com/acme/lib/commit/aaaaaaa1111111' },
        { type: 'FIX', url: 'https://github.com/acme/lib/commit/bbbbbbb2222222' },
        { type: 'FIX', url: 'https://evil.example/acme/lib/commit/ccccccc3333333' },
        { type: 'FIX', url: 'https://github.com/acme/lib/pull/12/commits/ddddddd4444444' },
      ],
    });
    expect(refs.map((r) => r.sha)).toEqual(['bbbbbbb2222222', 'ddddddd4444444']);
  });

  it('fetches from api.github.com only and records a refusal as evidence instead of failing', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      expect(new URL(url).hostname).toBe('api.github.com');
      return new Response('diff --git a/lib/merge.js b/lib/merge.js\n+if (key === "__proto__") continue;\n', { status: 200 });
    });
    const [ok] = await fetchFixCommits([{ owner: 'acme', repo: 'lib', sha: 'bbbbbbb2222222', url: 'https://github.com/acme/lib/commit/bbbbbbb2222222' }], { fetchFn });
    expect(ok!.evidence.filesChanged).toEqual(['lib/merge.js']);
    expect(ok!.diff).toContain('__proto__');

    const redirecting = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.example' } }));
    const [refused] = await fetchFixCommits([{ owner: 'acme', repo: 'lib', sha: 'bbbbbbb2222222', url: 'https://github.com/acme/lib/commit/bbbbbbb2222222' }], { fetchFn: redirecting });
    expect(refused!.diff).toBe('');
    expect(refused!.error).toMatch(/redirect/);
  });
});
