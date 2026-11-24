import { describe, expect, it, vi } from 'vitest';
import { ApiError, createHttpClient } from './httpClient';

describe('createHttpClient', () => {
  it('attaches Authorization Bearer token and x-correlation-id header', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const client = createHttpClient({
      baseUrl: '/api/v1',
      getToken: () => 'tok_secret_123',
      fetchImpl: fetchMock,
    });

    const data = await client.get<{ ok: boolean }>('/auth/me');
    expect(data).toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/auth/me');
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer tok_secret_123');
    expect(headers['x-correlation-id']).toBeTruthy();
  });

  it('skips Authorization header when skipAuth is true', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ hasAccounts: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const client = createHttpClient({
      baseUrl: '/api/v1',
      getToken: () => 'tok_secret_123',
      fetchImpl: fetchMock,
    });

    await client.get('/auth/status', { skipAuth: true });
    const headers = fetchMock.mock.calls[0]![1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('parses backend error envelope into ApiError and invokes onUnauthorized on 401', async () => {
    const onUnauthorized = vi.fn();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Session has expired.',
            correlationId: 'corr_99',
          },
        }),
        {
          status: 401,
          headers: { 'content-type': 'application/json' },
        },
      ),
    );

    const client = createHttpClient({
      baseUrl: '/api/v1',
      getToken: () => 'expired_tok',
      onUnauthorized,
      fetchImpl: fetchMock,
    });

    await expect(client.get('/auth/me')).rejects.toMatchObject({
      name: 'ApiError',
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Session has expired.',
      correlationId: 'corr_99',
    } satisfies Partial<ApiError>);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('returns undefined on 204 No Content', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, { status: 204 }),
    );

    const client = createHttpClient({
      baseUrl: '/api/v1',
      fetchImpl: fetchMock,
    });

    const result = await client.post<void>('/auth/sign-out');
    expect(result).toBeUndefined();
  });

  it('returns plain text body for non-JSON text/markdown and text/plain responses', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('# TT-77 Report\n\nAll clear.', {
        status: 200,
        headers: { 'content-type': 'text/markdown; charset=utf-8' },
      }),
    );

    const client = createHttpClient({
      baseUrl: '/api/v1',
      fetchImpl: fetchMock,
    });

    const markdown = await client.get<string>('/security/sessions/s1/report/tt77?format=markdown');
    expect(markdown).toBe('# TT-77 Report\n\nAll clear.');
  });
});
