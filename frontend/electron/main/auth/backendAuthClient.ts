import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { app, safeStorage, shell } from 'electron';
import {
  authProvidersResponseSchema,
  authSessionSchema,
  oauthProviderIdSchema,
  signInInputSchema,
  signUpInputSchema,
  type AuthProvidersResponse,
  type AuthSession,
  type AuthStateResponse,
  type OAuthProviderId,
  type SignInInput,
  type SignUpInput,
} from '@contracts/index';

interface StoredTokenPayload {
  token: string;
}

function getTokenFilePath(): string {
  return join(app.getPath('userData'), 'antflow-session.bin');
}

function readStoredToken(): string | null {
  const filePath = getTokenFilePath();
  if (!existsSync(filePath)) {
    return null;
  }
  try {
    const raw = readFileSync(filePath);
    const jsonText = safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(raw)
      : raw.toString('utf8');
    const parsed = JSON.parse(jsonText) as Partial<StoredTokenPayload>;
    return typeof parsed.token === 'string' && parsed.token.length > 0
      ? parsed.token
      : null;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string): void {
  const filePath = getTokenFilePath();
  mkdirSync(dirname(filePath), { recursive: true });
  const jsonText = JSON.stringify({ token } satisfies StoredTokenPayload);
  const payload = safeStorage.isEncryptionAvailable()
    ? safeStorage.encryptString(jsonText)
    : Buffer.from(jsonText, 'utf8');
  writeFileSync(filePath, payload);
}

function clearStoredToken(): void {
  const filePath = getTokenFilePath();
  if (existsSync(filePath)) {
    rmSync(filePath, { force: true });
  }
}

let envLoaded = false;

function getApiBaseUrl(): string {
  if (!envLoaded) {
    envLoaded = true;
    const envPath = join(app.getAppPath(), '.env');
    if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
      process.loadEnvFile(envPath);
    }
  }

  const origin = process.env['VITE_BACKEND_ORIGIN']?.trim();
  const basePath = process.env['VITE_API_BASE_URL']?.trim();
  if (!origin || !basePath) {
    throw new Error(
      'Missing VITE_BACKEND_ORIGIN or VITE_API_BASE_URL in environment.',
    );
  }
  const normalizedOrigin = origin.replace(/\/+$/, '');
  const normalizedBase = basePath.startsWith('/') ? basePath : `/${basePath}`;
  return `${normalizedOrigin}${normalizedBase.replace(/\/+$/, '')}`;
}

interface BackendErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
  };
}

class BackendHttpError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

async function requestBackend<T>(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; token?: string | null } = {},
): Promise<T> {
  const url = `${getApiBaseUrl()}${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error(
      'Unable to reach AntFlow backend API. Ensure the backend server is running.',
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') ?? '';
  const payload = contentType.includes('application/json')
    ? ((await response.json()) as unknown)
    : undefined;

  if (!response.ok) {
    const err = (payload ?? {}) as BackendErrorEnvelope;
    throw new BackendHttpError(
      response.status,
      err.error?.message ?? `Backend API error (${response.status}).`,
    );
  }

  return payload as T;
}

export async function getBackendAuthState(): Promise<AuthStateResponse> {
  const status = await requestBackend<{ hasAccounts: boolean }>('GET', '/auth/status');
  const token = readStoredToken();
  if (!token) {
    return { session: null, hasAccounts: status.hasAccounts };
  }

  try {
    const res = await requestBackend<{ session: unknown }>('GET', '/auth/me', {
      token,
    });
    return {
      session: authSessionSchema.parse(res.session),
      hasAccounts: status.hasAccounts,
    };
  } catch (error) {
    if (error instanceof BackendHttpError && (error.statusCode === 401 || error.statusCode === 403)) {
      clearStoredToken();
      return { session: null, hasAccounts: status.hasAccounts };
    }
    throw error;
  }
}

export async function signUpBackendAccount(rawInput: SignUpInput): Promise<AuthSession> {
  const input = signUpInputSchema.parse(rawInput);
  const res = await requestBackend<{ token: string; session: unknown }>(
    'POST',
    '/auth/sign-up',
    { body: input },
  );
  writeStoredToken(res.token);
  return authSessionSchema.parse(res.session);
}

export async function signInBackendAccount(rawInput: SignInInput): Promise<AuthSession> {
  const input = signInInputSchema.parse(rawInput);
  const res = await requestBackend<{ token: string; session: unknown }>(
    'POST',
    '/auth/sign-in',
    { body: input },
  );
  writeStoredToken(res.token);
  return authSessionSchema.parse(res.session);
}

export async function signOutBackendAccount(): Promise<void> {
  const token = readStoredToken();
  try {
    if (token) {
      await requestBackend<void>('POST', '/auth/sign-out', { token });
    }
  } finally {
    clearStoredToken();
  }
}

export async function getBackendAuthProviders(): Promise<AuthProvidersResponse> {
  const res = await requestBackend<unknown>('GET', '/auth/providers');
  return authProvidersResponseSchema.parse(res);
}

export async function signInWithBackendOAuth(
  rawProvider: OAuthProviderId,
): Promise<AuthSession> {
  const provider = oauthProviderIdSchema.parse(rawProvider);

  const ticket = await new Promise<string>((resolveTicket, rejectTicket) => {
    let settled = false;
    const server = createServer((req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      if (reqUrl.pathname !== '/callback') {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      const oauthTicket = reqUrl.searchParams.get('oauth_ticket');
      const oauthError = reqUrl.searchParams.get('error');

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (oauthTicket) {
        res.end(
          '<!doctype html><html><body style="font-family:system-ui;background:#09090b;color:#edf3ff;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2>Signed in to AntFlow</h2><p style="color:#8898b3">You can close this browser tab and return to the AntFlow desktop app.</p></div></body></html>',
        );
      } else {
        res.end(
          '<!doctype html><html><body style="font-family:system-ui;background:#09090b;color:#fecaca;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2>Authentication failed</h2><p>Please return to AntFlow and try again.</p></div></body></html>',
        );
      }

      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        server.close();
        if (oauthTicket) {
          resolveTicket(oauthTicket);
        } else {
          rejectTicket(new Error(oauthError ?? 'OAuth callback did not return a ticket.'));
        }
      }
    });

    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        server.close();
        rejectTicket(new Error('OAuth sign-in timed out. Please try again.'));
      }
    }, 180_000);

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        settled = true;
        clearTimeout(timeout);
        server.close();
        rejectTicket(new Error('Failed to bind local OAuth loopback server.'));
        return;
      }

      const desktopCallback = `http://127.0.0.1:${address.port}/callback`;
      void requestBackend<{ authorizeUrl: string }>(
        'GET',
        `/auth/oauth/${encodeURIComponent(provider)}/start?client=desktop&desktopCallback=${encodeURIComponent(desktopCallback)}`,
      )
        .then(({ authorizeUrl }) => {
          return shell.openExternal(authorizeUrl);
        })
        .catch((err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            server.close();
            rejectTicket(err instanceof Error ? err : new Error(String(err)));
          }
        });
    });
  });

  const exchanged = await requestBackend<{ token: string; session: unknown }>(
    'POST',
    '/auth/oauth/exchange',
    { body: { ticket } },
  );
  writeStoredToken(exchanged.token);
  return authSessionSchema.parse(exchanged.session);
}
