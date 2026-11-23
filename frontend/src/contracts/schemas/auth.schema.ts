import { z } from 'zod';

export const signUpInputSchema = z.object({
  orgName: z.string().trim().min(2, 'Organization name must be at least 2 characters').max(80),
  displayName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export type SignUpInput = z.infer<typeof signUpInputSchema>;

export const signInInputSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export type SignInInput = z.infer<typeof signInInputSchema>;

export const authSessionSchema = z.object({
  sessionId: z.string(),
  organization: z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    createdAt: z.string(),
  }),
  principal: z.object({
    id: z.string(),
    orgId: z.string(),
    displayName: z.string(),
    email: z.string(),
    initials: z.string(),
    roles: z.array(z.string()),
    authSource: z.enum(['local_session', 'oidc']),
  }),
  hasAccounts: z.boolean().optional(),
});

export type AuthSession = z.infer<typeof authSessionSchema>;

export interface AuthStateResponse {
  session: AuthSession | null;
  hasAccounts: boolean;
}

export const oauthProviderIdSchema = z.enum(['google', 'fpt_sso', 'github']);

export type OAuthProviderId = z.infer<typeof oauthProviderIdSchema>;

export const oauthProviderStatusSchema = z.object({
  id: oauthProviderIdSchema,
  displayName: z.string(),
  configured: z.boolean(),
});

export type OAuthProviderStatus = z.infer<typeof oauthProviderStatusSchema>;

export const authProvidersResponseSchema = z.object({
  local: z.boolean(),
  oauth: z.array(oauthProviderStatusSchema),
});

export type AuthProvidersResponse = z.infer<typeof authProvidersResponseSchema>;
