import { z } from 'zod';
import {
  authProvidersResponseSchema,
  authSessionSchema,
  signInInputSchema,
  signUpInputSchema,
  type AuthProvidersResponse,
  type AuthSession,
  type OAuthProviderId,
  type SignInInput,
  type SignUpInput,
} from '@contracts/index';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import type { HttpClient } from './httpClient';

const authStatusResponseSchema = z.object({
  hasAccounts: z.boolean(),
});

const authTokenResponseSchema = z.object({
  token: z.string().min(1),
  expiresAt: z.string(),
  session: authSessionSchema,
});

const authMeResponseSchema = z.object({
  session: authSessionSchema,
});

const oauthStartResponseSchema = z.object({
  authorizeUrl: z.string().url(),
});

export type AuthTokenResponse = z.infer<typeof authTokenResponseSchema>;

export function createAuthApi(http: HttpClient) {
  return {
    async getStatus(): Promise<{ hasAccounts: boolean }> {
      const data = await http.get<unknown>(API_ENDPOINTS.auth.status, {
        skipAuth: true,
      });
      return authStatusResponseSchema.parse(data);
    },

    async getProviders(): Promise<AuthProvidersResponse> {
      const data = await http.get<unknown>(API_ENDPOINTS.auth.providers, {
        skipAuth: true,
      });
      return authProvidersResponseSchema.parse(data);
    },

    async startWebOAuth(provider: OAuthProviderId): Promise<string> {
      const data = await http.get<unknown>(
        `${API_ENDPOINTS.auth.oauthStart(provider)}?client=web`,
        { skipAuth: true },
      );
      return oauthStartResponseSchema.parse(data).authorizeUrl;
    },

    async exchangeOAuthTicket(ticket: string): Promise<AuthTokenResponse> {
      const data = await http.post<unknown>(
        API_ENDPOINTS.auth.oauthExchange,
        { ticket },
        { skipAuth: true },
      );
      return authTokenResponseSchema.parse(data);
    },

    async signUp(rawInput: SignUpInput): Promise<AuthTokenResponse> {
      const input = signUpInputSchema.parse(rawInput);
      const data = await http.post<unknown>(API_ENDPOINTS.auth.signUp, input, {
        skipAuth: true,
      });
      return authTokenResponseSchema.parse(data);
    },

    async signIn(rawInput: SignInInput): Promise<AuthTokenResponse> {
      const input = signInInputSchema.parse(rawInput);
      const data = await http.post<unknown>(API_ENDPOINTS.auth.signIn, input, {
        skipAuth: true,
      });
      return authTokenResponseSchema.parse(data);
    },

    async getMe(): Promise<AuthSession> {
      const data = await http.get<unknown>(API_ENDPOINTS.auth.me);
      return authMeResponseSchema.parse(data).session;
    },

    async signOut(): Promise<void> {
      await http.post<void>(API_ENDPOINTS.auth.signOut);
    },
  };
}
