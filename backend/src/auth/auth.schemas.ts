import { z } from 'zod';

export const signUpInputSchema = z.object({
  orgName: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(80),
  displayName: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(80),
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export type SignUpInput = z.infer<typeof signUpInputSchema>;

export const signInInputSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128),
});

export type SignInInput = z.infer<typeof signInInputSchema>;

export const updateProfileInputSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(2, 'Display name must be at least 2 characters')
      .max(80)
      .optional(),
    orgName: z
      .string()
      .trim()
      .min(2, 'Organization name must be at least 2 characters')
      .max(80)
      .optional(),
  })
  .strict()
  .refine((val) => val.displayName !== undefined || val.orgName !== undefined, {
    message: 'Provide displayName or orgName to update',
  });

export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;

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

export const authTokenResponseSchema = z.object({
  token: z.string(),
  expiresAt: z.string(),
  session: authSessionSchema,
});

export type AuthTokenResponse = z.infer<typeof authTokenResponseSchema>;

export const revokeSessionParamsSchema = z.object({
  sessionId: z.string().min(1),
});

export type RevokeSessionParams = z.infer<typeof revokeSessionParamsSchema>;

export const oauthProviderIdSchema = z.enum(['google', 'fpt_sso', 'github']);

export const oauthProviderParamsSchema = z.object({
  provider: oauthProviderIdSchema,
});

export const oauthCallbackQuerySchema = z.object({
  code: z.string().min(1, 'Authorization code is required'),
  state: z.string().min(1, 'OAuth state is required'),
  iss: z.string().optional(),
});

export const oauthExchangeInputSchema = z.object({
  ticket: z.string().min(1, 'OAuth exchange ticket is required'),
});

export interface AuthSessionSummary {
  id: string;
  authSource: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  revokedAt: string | null;
  lastSeenAt: string;
  createdAt: string;
  isCurrent: boolean;
}
