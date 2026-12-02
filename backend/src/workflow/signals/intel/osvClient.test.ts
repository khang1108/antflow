import { describe, expect, it, vi } from 'vitest';
import { assertAllowedUrl, boundedFetch, EgressError } from '../../../core/http/boundedFetch';
import { createOsvClient } from './osvClient';

const policy = (fetchFn: typeof fetch) => ({ allowedHosts: ['api.osv.dev'], timeoutMs: 1000, maxResponseBytes: 64, fetchFn });

describe('I-4 — watchdog egress only to api.osv.dev over HTTPS, bounded', () => {
  it('refuses non-allowlisted hosts, plain HTTP, embedded credentials and odd ports before any I/O', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    for (const url of [
      'https://evil.example/v1/querybatch',
      'https://api.osv.dev.evil.example/v1',
      'http://api.osv.dev/v1/querybatch',
      'https://user:pw@api.osv.dev/v1',
      'https://api.osv.dev:8443/v1',
      'file:///etc/passwd',
      'not a url',
    ]) {
      await expect(boundedFetch(url, { method: 'GET' }, policy(fetchFn))).rejects.toBeInstanceOf(EgressError);
    }
    expect(fetchFn).not.toHaveBeenCalled();
    expect(assertAllowedUrl('https://API.OSV.DEV/v1/vulns/x', ['api.osv.dev']).hostname).toBe('api.osv.dev');
  });

  it("always asks fetch for redirect: 'error' and refuses any 3xx that still arrives", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, { status: 302, headers: { location: 'https://evil.example' } }));
    await expect(boundedFetch('https://api.osv.dev/v1/vulns/x', { method: 'GET' }, policy(fetchFn))).rejects.toThrow(/redirect/);
    expect(fetchFn.mock.calls[0]![1]?.redirect).toBe('error');
    expect(fetchFn.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('rejects an oversize body (declared or streamed) before it is parsed', async () => {
    const declared = vi.fn<typeof fetch>(async () => new Response('{}', { status: 200, headers: { 'content-length': '999999' } }));
    await expect(boundedFetch('https://api.osv.dev/v1/x', { method: 'GET' }, policy(declared))).rejects.toThrow(/larger than/);
    const streamed = vi.fn<typeof fetch>(async () => new Response('x'.repeat(65), { status: 200 }));
    await expect(boundedFetch('https://api.osv.dev/v1/x', { method: 'GET' }, policy(streamed))).rejects.toThrow(/larger than/);
  });

  it('times out instead of hanging', async () => {
    const hanging = vi.fn<typeof fetch>((_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })));
    }));
    await expect(boundedFetch('https://api.osv.dev/v1/x', { method: 'GET' }, { ...policy(hanging), timeoutMs: 20 })).rejects.toThrow(/timed out/);
  });

  it('queryBatch sends exact versions and maps hits back to the queried packages; rejects malformed replies', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ results: [{ vulns: [{ id: 'GHSA-1', modified: '2026-11-01T00:00:00Z' }] }, {}] }), { status: 200 }));
    const client = createOsvClient({ fetchFn });
    const hits = await client.queryBatch([
      { ecosystem: 'npm', name: 'lodash', version: '4.17.11' },
      { ecosystem: 'pypi', name: 'requests', version: '2.31.0' },
    ]);
    expect(hits).toEqual([{ vulnId: 'GHSA-1', modified: '2026-11-01T00:00:00Z', packageIndexes: [0] }]);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('https://api.osv.dev/v1/querybatch');
    expect(JSON.parse(String(init?.body))).toEqual({
      queries: [
        { package: { ecosystem: 'npm', name: 'lodash' }, version: '4.17.11' },
        { package: { ecosystem: 'PyPI', name: 'requests' }, version: '2.31.0' },
      ],
    });

    const wrongCount = createOsvClient({ fetchFn: async () => new Response(JSON.stringify({ results: [] }), { status: 200 }) });
    await expect(wrongCount.queryBatch([{ ecosystem: 'npm', name: 'a', version: '1.0.0' }])).rejects.toBeInstanceOf(EgressError);
    await expect(client.getVuln('../../admin')).rejects.toThrow();
  });
});
