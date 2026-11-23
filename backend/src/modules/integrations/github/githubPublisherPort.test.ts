import { expect, it } from 'vitest';
import { createGitHubAppClient } from './githubAppClient';

it('requires at least one approving review and fails closed on 403/404', async () => {
  let status = 200;
  let count = 1;
  const client = createGitHubAppClient({ appId: '', slug: '', privateKeyPem: '', fetchImpl: async () => new Response(JSON.stringify({ required_pull_request_reviews: { required_approving_review_count: count } }), { status }) });
  const input = { token: 'secret-test', owner: 'example', repo: 'target', branch: 'main' };
  expect(await client.getBranchProtection(input)).toEqual({ requiresReview: true });
  count = 0;
  expect(await client.getBranchProtection(input)).toEqual({ requiresReview: false });
  status = 403; expect(await client.getBranchProtection(input)).toBeNull();
  status = 404; expect(await client.getBranchProtection(input)).toBeNull();
});

it('adopts a draft after GitHub returns 422 without exposing credentials in URLs or payloads', async () => {
  const requests: { url: string; method: string; body: string }[] = [];
  let lists = 0;
  const client = createGitHubAppClient({ appId: '', slug: '', privateKeyPem: '', fetchImpl: async (url, init) => {
    requests.push({ url: String(url), method: init?.method ?? 'GET', body: String(init?.body ?? '') });
    if (init?.method === 'POST') return new Response('{}', { status: 422 });
    lists++;
    return new Response(JSON.stringify(lists === 1 ? [] : [{ number: 7, html_url: 'https://github.com/example/target/pull/7', draft: true, head: { ref: 'antflow/fix-v1' }, base: { ref: 'main' } }]));
  } });
  const input = { accessToken: 'secret-test-token', owner: 'example', repo: 'target', title: 'Fix', head: 'antflow/fix-v1', base: 'main', body: 'Fingerprint' };
  expect(await client.createDraftPullRequest(input)).toEqual({ number: 7, htmlUrl: 'https://github.com/example/target/pull/7', draft: true });
  expect(requests.filter(r => r.method === 'POST')).toHaveLength(1);
  expect(requests.find(r => r.method === 'POST')?.body).toContain('"draft":true');
  expect(JSON.stringify(requests)).not.toContain(input.accessToken);
  expect((await client.createDraftPullRequest(input)).number).toBe(7);
  expect(requests.filter(r => r.method === 'POST')).toHaveLength(1);
});

it('never adopts a non-draft pull request', async () => {
  const client = createGitHubAppClient({ appId: '', slug: '', privateKeyPem: '', fetchImpl: async () => new Response(JSON.stringify([{ number: 7, html_url: 'https://github.com/example/target/pull/7', draft: false, head: { ref: 'antflow/fix-v1' }, base: { ref: 'main' } }])) });
  await expect(client.createDraftPullRequest({ accessToken: 'secret', owner: 'example', repo: 'target', title: 'Fix', head: 'antflow/fix-v1', base: 'main', body: 'Fingerprint' })).rejects.toThrow('not a draft');
});
