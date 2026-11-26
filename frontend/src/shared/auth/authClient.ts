import {
  signInInputSchema,
  signUpInputSchema,
  type AuthProvidersResponse,
  type AuthSession,
  type AuthStateResponse,
  type OAuthProviderId,
  type SignInInput,
  type SignUpInput,
} from '@contracts/index';
import { createAuthApi } from '@/shared/api/authApi';
import { ApiError, createHttpClient } from '@/shared/api/httpClient';

const BROWSER_TOKEN_KEY = 'antflow-auth-token-v1';

export function getStoredBrowserToken(): string | null {
  try {
    return localStorage.getItem(BROWSER_TOKEN_KEY);
  } catch {
    return null;
  }
}

function setStoredBrowserToken(token: string): void {
  try {
    localStorage.setItem(BROWSER_TOKEN_KEY, token);
  } catch {
    // Ignore storage quota errors
  }
}

function clearStoredBrowserToken(): void {
  try {
    localStorage.removeItem(BROWSER_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export const httpClient = createHttpClient({
  getToken: getStoredBrowserToken,
  onUnauthorized: clearStoredBrowserToken,
});

const authApi = createAuthApi(httpClient);

export const authClient = {
  async getProviders(): Promise<AuthProvidersResponse> {
    return authApi.getProviders();
  },

  async getSession(): Promise<AuthStateResponse> {
    const status = await authApi.getStatus();
    const token = getStoredBrowserToken();
    if (!token) {
      return { session: null, hasAccounts: status.hasAccounts };
    }

    try {
      const session = await authApi.getMe();
      return { session, hasAccounts: status.hasAccounts };
    } catch (error) {
      if (error instanceof ApiError && (error.statusCode === 401 || error.statusCode === 403)) {
        clearStoredBrowserToken();
        return { session: null, hasAccounts: status.hasAccounts };
      }
      throw error;
    }
  },

  async signUp(rawInput: SignUpInput): Promise<AuthSession> {
    const input = signUpInputSchema.parse(rawInput);
    const result = await authApi.signUp(input);
    setStoredBrowserToken(result.token);
    return result.session;
  },

  async signIn(rawInput: SignInInput): Promise<AuthSession> {
    const input = signInInputSchema.parse(rawInput);
    const result = await authApi.signIn(input);
    setStoredBrowserToken(result.token);
    return result.session;
  },

  async signInWithOAuth(provider: OAuthProviderId): Promise<void> {
    const authorizeUrl = await authApi.startWebOAuth(provider);
    window.location.assign(authorizeUrl);
  },

  async completeWebOAuth(ticket: string): Promise<AuthSession> {
    const result = await authApi.exchangeOAuthTicket(ticket);
    setStoredBrowserToken(result.token);
    return result.session;
  },

  async updateProfile(input: {
    displayName?: string;
    orgName?: string;
  }): Promise<AuthSession> {
    return authApi.updateProfile(input);
  },

  async signOut(): Promise<void> {
    const token = getStoredBrowserToken();
    try {
      if (token) {
        await authApi.signOut();
      }
    } finally {
      clearStoredBrowserToken();
    }
  },
};
