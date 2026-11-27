import { ValidationError } from '../errors';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface BoundedFetchPolicy {
  /** Exact hostnames the request may reach. Anything else is refused before any I/O. */
  allowedHosts: readonly string[];
  timeoutMs: number;
  maxResponseBytes: number;
  fetchFn?: FetchFn;
}

export interface BoundedResponse {
  status: number;
  ok: boolean;
  text: string;
}

/** Thrown for every egress refusal. Messages never include the URL (it can carry a secret). */
export class EgressError extends ValidationError {}

/** HTTPS-only, allowlisted host, no credentials in the URL. Returns the parsed URL. */
export function assertAllowedUrl(rawUrl: string, allowedHosts: readonly string[]): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new EgressError('Egress refused: malformed URL');
  }
  if (url.protocol !== 'https:') throw new EgressError('Egress refused: HTTPS only');
  if (url.username || url.password) throw new EgressError('Egress refused: credentials in URL');
  if (url.port && url.port !== '443') throw new EgressError('Egress refused: non-default port');
  if (!allowedHosts.includes(url.hostname.toLowerCase())) {
    throw new EgressError(`Egress refused: host '${url.hostname}' is not allowlisted`);
  }
  return url;
}

async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new EgressError(`Egress refused: response larger than ${maxBytes} bytes`);
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new EgressError(`Egress refused: response larger than ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf-8');
}

/**
 * The one way background jobs talk to the internet: allowlist + HTTPS checked before the request,
 * `redirect: 'error'` (and any 3xx that still arrives is refused), a hard timeout, and a byte cap
 * enforced while streaming so an oversize body is never buffered or parsed.
 */
export async function boundedFetch(
  rawUrl: string,
  init: Omit<RequestInit, 'redirect' | 'signal'>,
  policy: BoundedFetchPolicy,
): Promise<BoundedResponse> {
  const url = assertAllowedUrl(rawUrl, policy.allowedHosts);
  const fetchFn = policy.fetchFn ?? fetch;
  const signal = AbortSignal.timeout(policy.timeoutMs);
  let response: Response;
  try {
    response = await fetchFn(url.toString(), { ...init, redirect: 'error', signal });
  } catch (error) {
    const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'request failed';
    throw new EgressError(`Egress to ${url.hostname} ${reason}`);
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined);
    throw new EgressError(`Egress refused: redirect from ${url.hostname}`);
  }
  const text = await readCapped(response, policy.maxResponseBytes);
  return { status: response.status, ok: response.ok, text };
}
