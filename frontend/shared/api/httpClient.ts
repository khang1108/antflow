import { apiConfig } from '@/shared/config/apiConfig';

export interface BackendErrorPayload {
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
    correlationId?: string;
  };
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;
  readonly correlationId?: string;

  constructor(options: {
    message: string;
    statusCode: number;
    code: string;
    details?: unknown;
    correlationId?: string;
  }) {
    super(options.message);
    this.name = 'ApiError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
    this.correlationId = options.correlationId;
  }
}

export interface HttpClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  getToken?: () => string | null;
  onUnauthorized?: () => void;
  fetchImpl?: typeof fetch;
}

export interface RequestOptions {
  headers?: Record<string, string>;
  signal?: AbortSignal;
  skipAuth?: boolean;
}

export interface HttpClient {
  get<T>(path: string, options?: RequestOptions): Promise<T>;
  post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T>;
  delete<T>(path: string, options?: RequestOptions): Promise<T>;
}

function joinUrl(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function createHttpClient(config: HttpClientOptions = {}): HttpClient {
  const baseUrl = config.baseUrl ?? apiConfig.baseUrl;
  const timeoutMs = config.timeoutMs ?? apiConfig.timeoutMs;
  const fetchFn = config.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  async function request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    options: RequestOptions = {},
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    if (options.signal) {
      if (options.signal.aborted) {
        controller.abort();
      } else {
        options.signal.addEventListener('abort', () => controller.abort(), {
          once: true,
        });
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'x-correlation-id': crypto.randomUUID(),
      ...options.headers,
    };

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    if (!options.skipAuth && config.getToken) {
      const token = config.getToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    let response: Response;
    try {
      response = await fetchFn(joinUrl(baseUrl, path), {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ApiError({
          message: 'Request timed out while contacting AntFlow API.',
          statusCode: 408,
          code: 'REQUEST_TIMEOUT',
        });
      }
      throw new ApiError({
        message: 'Unable to reach AntFlow backend API. Ensure the backend server is running.',
        statusCode: 0,
        code: 'NETWORK_ERROR',
      });
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const payload = isJson
      ? ((await response.json()) as unknown)
      : response.ok
        ? await response.text()
        : undefined;

    if (!response.ok) {
      if (response.status === 401 && config.onUnauthorized) {
        config.onUnauthorized();
      }

      const errPayload = (
        isJson && payload && typeof payload === 'object' ? payload : {}
      ) as BackendErrorPayload;
      throw new ApiError({
        message:
          errPayload.error?.message ??
          `API request failed with status ${response.status}.`,
        statusCode: response.status,
        code: errPayload.error?.code ?? 'API_ERROR',
        details: errPayload.error?.details,
        correlationId:
          errPayload.error?.correlationId ??
          response.headers.get('x-correlation-id') ??
          undefined,
      });
    }

    return payload as T;
  }

  return {
    get: (path, options) => request('GET', path, undefined, options),
    post: (path, body, options) => request('POST', path, body, options),
    put: (path, body, options) => request('PUT', path, body, options),
    patch: (path, body, options) => request('PATCH', path, body, options),
    delete: (path, options) => request('DELETE', path, undefined, options),
  };
}
