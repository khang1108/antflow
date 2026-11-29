import { createHash } from 'node:crypto';
import type { AuthenticatedContext, SessionVerifier } from '../../core/http';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../core/errors';
import type { Clock, PasswordHasher, TokenGenerator } from '../../core/security';
import type { DatabaseClient } from '../../db/client';
import type { AuditRepository } from '../../core/audit/auditRepository';
import type {
  AuthRepository,
  StoredOrganization,
  StoredPrincipal,
} from './auth.repository';
import {
  authSessionSchema,
  updateProfileInputSchema,
  type AuthSession,
  type AuthSessionSummary,
  type AuthTokenResponse,
  type SignInInput,
  type SignUpInput,
  type UpdateProfileInput,
} from './auth.schemas';
import type {
  OAuthProviderId,
  PublicOAuthProviderStatus,
} from './providers/oauthProvider';
import type { OAuthProviderRegistry } from './providers/registry';

const DEFAULT_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const OAUTH_STATE_TTL_MS = 1000 * 60 * 15; // 15 minutes
const OAUTH_TICKET_TTL_MS = 1000 * 60; // 60 seconds

function computePkceChallenge(codeVerifier: string): string {
  return createHash('sha256').update(codeVerifier, 'utf8').digest('base64url');
}

export interface RequestMeta {
  correlationId: string;
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface AuthServiceDeps {
  dbClient: DatabaseClient;
  authRepo: AuthRepository;
  auditRepo: AuditRepository;
  passwordHasher: PasswordHasher;
  tokenGenerator: TokenGenerator;
  clock: Clock;
  sessionTtlMs?: number;
  oauthProviders?: OAuthProviderRegistry;
  publicBaseUrl?: string;
  webAppUrl?: string;
  /**
   * Runs after a brand-new organization is committed (sign-up or first OAuth login). Used to
   * provision the fixed response team. Failures are swallowed: the pipeline also seeds core
   * workers lazily, so a failed hook must not block the user from signing in.
   */
  onOrganizationCreated?: (input: { orgId: string; ownerPrincipalId: string; correlationId: string }) => Promise<void>;
}

export interface StartOAuthResult {
  authorizeUrl: string;
  browserBindingToken: string;
}

export interface CompleteOAuthResult {
  redirectUrl: string;
}

export interface AuthService extends SessionVerifier {
  getAuthStatus(): Promise<{ hasAccounts: boolean }>;
  listOAuthProviders(): PublicOAuthProviderStatus[];
  startOAuth(input: { providerId: OAuthProviderId }): Promise<StartOAuthResult>;
  completeOAuthCallback(input: {
    providerId: OAuthProviderId;
    code: string;
    state: string;
    iss?: string;
    browserBindingToken?: string;
    correlationId: string;
  }): Promise<CompleteOAuthResult>;
  exchangeOAuthTicket(ticket: string, meta: RequestMeta): Promise<AuthTokenResponse>;
  signUp(input: SignUpInput, meta: RequestMeta): Promise<AuthTokenResponse>;
  signIn(input: SignInInput, meta: RequestMeta): Promise<AuthTokenResponse>;
  getSession(ctx: AuthenticatedContext): Promise<AuthSession>;
  updateProfile(ctx: AuthenticatedContext, rawInput: UpdateProfileInput): Promise<AuthSession>;
  signOut(ctx: AuthenticatedContext): Promise<void>;
  listSessions(ctx: AuthenticatedContext): Promise<AuthSessionSummary[]>;
  revokeSession(ctx: AuthenticatedContext, targetSessionId: string): Promise<void>;
}

function toInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || 'U';
}

function toSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'workspace'
  );
}

function buildAuthSessionDto(
  sessionId: string,
  organization: StoredOrganization,
  principal: StoredPrincipal,
): AuthSession {
  return authSessionSchema.parse({
    sessionId,
    organization: {
      id: organization.id,
      name: organization.name,
      slug: organization.slug || toSlug(organization.name),
      createdAt: organization.createdAt,
    },
    principal: {
      id: principal.id,
      orgId: principal.orgId,
      displayName: principal.displayName,
      email: principal.email,
      initials: principal.initials || toInitials(principal.displayName),
      roles: principal.roles,
      authSource: principal.authSource,
    },
  });
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  const sessionTtlMs = deps.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
  const publicBaseUrl = (deps.publicBaseUrl ?? 'http://127.0.0.1:4310').replace(/\/+$/, '');
  const webAppUrl = (deps.webAppUrl ?? 'http://127.0.0.1:4173').replace(/\/+$/, '');

  /** Best-effort post-commit hook; never lets a provisioning failure break sign-in. */
  async function notifyOrganizationCreated(
    orgId: string,
    ownerPrincipalId: string,
    correlationId: string,
  ): Promise<void> {
    if (!deps.onOrganizationCreated) return;
    try {
      await deps.onOrganizationCreated({ orgId, ownerPrincipalId, correlationId });
    } catch (error) {
      // Not rethrown: sign-in must succeed; GET /workers self-heals the missing roles.
      console.error(
        `[auth] response team provisioning failed for org ${orgId}: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  return {
    async getAuthStatus() {
      const count = await deps.authRepo.countPrincipals();
      return { hasAccounts: count > 0 };
    },

    listOAuthProviders() {
      return deps.oauthProviders?.listPublicStatus() ?? [];
    },

    async startOAuth({ providerId }) {
      if (!deps.oauthProviders) {
        throw new NotFoundError('OAuth providers are not enabled.');
      }
      const provider = deps.oauthProviders.get(providerId);
      if (!provider.isConfigured()) {
        throw new ValidationError(
          `${provider.displayName} OAuth credentials are not configured on the backend.`,
        );
      }

      const state = deps.tokenGenerator.generateToken();
      const codeVerifier = deps.tokenGenerator.generateToken();
      const nonce = deps.tokenGenerator.generateToken();
      const browserBindingToken = deps.tokenGenerator.generateToken();
      const browserBindingHash = deps.tokenGenerator.hashToken(browserBindingToken);

      const now = deps.clock.now();
      const nowIso = now.toISOString();
      const expiresAtIso = new Date(now.getTime() + OAUTH_STATE_TTL_MS).toISOString();

      await deps.authRepo.createOAuthState({
        state,
        provider: providerId,
        codeVerifier,
        nonce,
        browserBindingHash,
        expiresAt: expiresAtIso,
        consumedAt: null,
        createdAt: nowIso,
      });

      const redirectUri = `${publicBaseUrl}/api/v1/auth/oauth/${providerId}/callback`;
      const authorizeUrl = await provider.buildAuthorizeUrl({
        state,
        codeChallenge: computePkceChallenge(codeVerifier),
        nonce,
        redirectUri,
      });

      return { authorizeUrl, browserBindingToken };
    },

    async completeOAuthCallback({
      providerId,
      code,
      state,
      iss,
      browserBindingToken,
      correlationId,
    }) {
      if (!deps.oauthProviders) {
        throw new NotFoundError('OAuth providers are not enabled.');
      }
      const provider = deps.oauthProviders.get(providerId);

      const now = deps.clock.now();
      const nowIso = now.toISOString();
      const storedState = await deps.authRepo.consumeOAuthState(state, nowIso);

      if (!storedState || storedState.provider !== providerId) {
        throw new UnauthorizedError('Invalid or already used OAuth state.');
      }

      if (new Date(storedState.expiresAt).getTime() <= now.getTime()) {
        throw new UnauthorizedError('OAuth login session has expired. Please try again.');
      }

      // Always enforced: legacy states without a binding hash can never satisfy this check.
      if (
        !browserBindingToken ||
        !storedState.browserBindingHash ||
        deps.tokenGenerator.hashToken(browserBindingToken) !== storedState.browserBindingHash
      ) {
        throw new UnauthorizedError('OAuth browser session binding mismatch (CSRF check).');
      }

      const redirectUri = `${publicBaseUrl}/api/v1/auth/oauth/${providerId}/callback`;
      const profile = await provider.exchangeCode({
        code,
        codeVerifier: storedState.codeVerifier,
        redirectUri,
        expectedNonce: storedState.nonce,
        expectedIssuerParam: iss,
      });

      let principal = await deps.authRepo.findPrincipalByIdentity(
        profile.provider,
        profile.providerSubjectId,
      );

      if (!principal) {
        const existingByEmail = await deps.authRepo.findPrincipalByEmail(profile.email);
        if (existingByEmail) {
          // Prevent pre-account takeover: never silently link external OAuth to an unverified/password account
          if (existingByEmail.authSource === 'local_session') {
            throw new ConflictError(
              'An account with this email already exists using a password. Sign in with your password to link this provider.',
            );
          }

          await deps.authRepo.createIdentity({
            id: deps.tokenGenerator.generateId('ident'),
            orgId: existingByEmail.orgId,
            principalId: existingByEmail.id,
            provider: profile.provider,
            providerSubjectId: profile.providerSubjectId,
            emailAtProvider: profile.email,
            avatarUrl: profile.avatarUrl ?? null,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          principal = existingByEmail;
        }
      }

      if (!principal) {
        const defaultPolicy = provider.defaultOrgPolicy;
        const targetOrgId =
          defaultPolicy?.orgId ?? deps.tokenGenerator.generateId('org');
        const targetOrgName =
          defaultPolicy?.orgName ?? `${profile.displayName}'s Workspace`;
        const principalId = deps.tokenGenerator.generateId('human');
        const roles = defaultPolicy?.defaultRoles ?? ['org_admin', 'approver'];

        const newPrincipal: Omit<StoredPrincipal, 'lastLoginAt'> = {
          id: principalId,
          orgId: targetOrgId,
          email: profile.email,
          displayName: profile.displayName,
          initials: toInitials(profile.displayName),
          roles,
          authSource: 'oidc',
          passwordSalt: null,
          passwordHash: null,
          isActive: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        let createdOrganization = false;
        await deps.dbClient.withTransaction(async () => {
          const existingOrg = await deps.authRepo.findOrganizationById(targetOrgId);
          if (!existingOrg) {
            createdOrganization = true;
            await deps.authRepo.createOrganizationAndPrincipal({
              organization: {
                id: targetOrgId,
                name: targetOrgName,
                slug: toSlug(targetOrgName),
                createdAt: nowIso,
                updatedAt: nowIso,
              },
              principal: newPrincipal,
            });
          } else {
            await deps.authRepo.createPrincipal(newPrincipal);
          }

          await deps.authRepo.createIdentity({
            id: deps.tokenGenerator.generateId('ident'),
            orgId: targetOrgId,
            principalId,
            provider: profile.provider,
            providerSubjectId: profile.providerSubjectId,
            emailAtProvider: profile.email,
            avatarUrl: profile.avatarUrl ?? null,
            createdAt: nowIso,
            updatedAt: nowIso,
          });

          await deps.auditRepo.append(
            { orgId: targetOrgId, actorId: principalId, correlationId },
            {
              action: 'auth.oauth_register',
              targetType: 'human_principal',
              targetId: principalId,
              outcome: 'success',
              evidence: {
                provider: profile.provider,
              },
            },
          );
        });

        principal = { ...newPrincipal, lastLoginAt: null };
        if (createdOrganization) {
          await notifyOrganizationCreated(targetOrgId, principalId, correlationId);
        }
      }

      if (!principal.isActive) {
        throw new ForbiddenError('This account is disabled.');
      }

      const rawTicket = deps.tokenGenerator.generateToken();
      const ticketHash = deps.tokenGenerator.hashToken(rawTicket);
      const ticketExpiresAt = new Date(now.getTime() + OAUTH_TICKET_TTL_MS).toISOString();

      await deps.authRepo.createOAuthTicket({
        ticketHash,
        orgId: principal.orgId,
        principalId: principal.id,
        provider: profile.provider,
        expiresAt: ticketExpiresAt,
        consumedAt: null,
        createdAt: nowIso,
      });

      const redirectTarget = new URL(webAppUrl);
      redirectTarget.searchParams.set('oauth_ticket', rawTicket);

      return { redirectUrl: redirectTarget.toString() };
    },

    async exchangeOAuthTicket(rawTicket, meta) {
      const now = deps.clock.now();
      const nowIso = now.toISOString();
      const ticketHash = deps.tokenGenerator.hashToken(rawTicket);

      const ticket = await deps.authRepo.consumeOAuthTicket(ticketHash, nowIso);
      if (!ticket) {
        throw new UnauthorizedError('Invalid or already consumed OAuth ticket.');
      }
      if (new Date(ticket.expiresAt).getTime() <= now.getTime()) {
        throw new UnauthorizedError('OAuth ticket has expired.');
      }

      const principal = await deps.authRepo.findPrincipalById(ticket.principalId);
      if (!principal || principal.orgId !== ticket.orgId) {
        throw new UnauthorizedError('Account for OAuth ticket was not found.');
      }
      if (!principal.isActive) {
        throw new ForbiddenError('This account is disabled.');
      }

      const organization = await deps.authRepo.findOrganizationById(principal.orgId);
      if (!organization) {
        throw new UnauthorizedError('Organization for this account was not found.');
      }

      const expiresAtIso = new Date(now.getTime() + sessionTtlMs).toISOString();
      const sessionId = deps.tokenGenerator.generateId('sess');
      const rawToken = deps.tokenGenerator.generateToken();
      const tokenHash = deps.tokenGenerator.hashToken(rawToken);

      await deps.dbClient.withTransaction(async () => {
        await deps.authRepo.updatePrincipalLastLogin(principal.id, nowIso);
        await deps.authRepo.createSession({
          id: sessionId,
          orgId: principal.orgId,
          principalId: principal.id,
          tokenHash,
          authSource: 'oidc',
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
          expiresAt: expiresAtIso,
          revokedAt: null,
          lastSeenAt: nowIso,
          createdAt: nowIso,
        });
        await deps.auditRepo.append(
          {
            orgId: principal.orgId,
            actorId: principal.id,
            correlationId: meta.correlationId,
          },
          {
            action: 'auth.oauth_sign_in',
            targetType: 'auth_session',
            targetId: sessionId,
            outcome: 'success',
            evidence: {
              provider: ticket.provider,
            },
          },
        );
      });

      return {
        token: rawToken,
        expiresAt: expiresAtIso,
        session: buildAuthSessionDto(sessionId, organization, principal),
      };
    },

    async signUp(input, meta) {
      const existing = await deps.authRepo.findPrincipalByEmail(input.email);
      if (existing) {
        throw new ConflictError('An account with this email already exists.');
      }

      const now = deps.clock.now();
      const nowIso = now.toISOString();
      const expiresAtIso = new Date(now.getTime() + sessionTtlMs).toISOString();

      const orgId = deps.tokenGenerator.generateId('org');
      const principalId = deps.tokenGenerator.generateId('human');
      const sessionId = deps.tokenGenerator.generateId('sess');
      const rawToken = deps.tokenGenerator.generateToken();
      const tokenHash = deps.tokenGenerator.hashToken(rawToken);
      const { saltHex, hashHex } = deps.passwordHasher.hash(input.password);

      const organization: StoredOrganization = {
        id: orgId,
        name: input.orgName,
        slug: toSlug(input.orgName),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const principal: Omit<StoredPrincipal, 'lastLoginAt'> = {
        id: principalId,
        orgId,
        email: input.email.toLowerCase(),
        displayName: input.displayName,
        initials: toInitials(input.displayName),
        roles: ['org_admin', 'approver'],
        authSource: 'local_session',
        passwordSalt: saltHex,
        passwordHash: hashHex,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await deps.dbClient.withTransaction(async () => {
        await deps.authRepo.createOrganizationAndPrincipal({
          organization,
          principal,
        });

        await deps.authRepo.createSession({
          id: sessionId,
          orgId,
          principalId,
          tokenHash,
          authSource: 'local_session',
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
          expiresAt: expiresAtIso,
          revokedAt: null,
          lastSeenAt: nowIso,
          createdAt: nowIso,
        });

        await deps.auditRepo.append(
          { orgId, actorId: principalId, correlationId: meta.correlationId },
          {
            action: 'auth.sign_up',
            targetType: 'human_principal',
            targetId: principalId,
            outcome: 'success',
            evidence: {
              sessionId,
              orgSlug: organization.slug,
            },
          },
        );
      });

      await notifyOrganizationCreated(orgId, principalId, meta.correlationId);

      return {
        token: rawToken,
        expiresAt: expiresAtIso,
        session: buildAuthSessionDto(sessionId, organization, {
          ...principal,
          lastLoginAt: nowIso,
        }),
      };
    },

    async signIn(input, meta) {
      const principal = await deps.authRepo.findPrincipalByEmail(input.email);
      if (!principal || !principal.passwordSalt || !principal.passwordHash) {
        throw new UnauthorizedError('Invalid email or password.');
      }

      if (!principal.isActive) {
        await deps.auditRepo.append(
          {
            orgId: principal.orgId,
            actorId: principal.id,
            correlationId: meta.correlationId,
          },
          {
            action: 'auth.sign_in',
            targetType: 'human_principal',
            targetId: principal.id,
            outcome: 'denied',
            evidence: { reason: 'account_disabled' },
          },
        );
        throw new ForbiddenError('This account is disabled.');
      }

      const validPassword = deps.passwordHasher.verify(
        input.password,
        principal.passwordSalt,
        principal.passwordHash,
      );

      if (!validPassword) {
        await deps.auditRepo.append(
          {
            orgId: principal.orgId,
            actorId: principal.id,
            correlationId: meta.correlationId,
          },
          {
            action: 'auth.sign_in',
            targetType: 'human_principal',
            targetId: principal.id,
            outcome: 'denied',
            evidence: { reason: 'invalid_password' },
          },
        );
        throw new UnauthorizedError('Invalid email or password.');
      }

      const organization = await deps.authRepo.findOrganizationById(principal.orgId);
      if (!organization) {
        throw new UnauthorizedError('Organization for this account was not found.');
      }

      const now = deps.clock.now();
      const nowIso = now.toISOString();
      const expiresAtIso = new Date(now.getTime() + sessionTtlMs).toISOString();
      const sessionId = deps.tokenGenerator.generateId('sess');
      const rawToken = deps.tokenGenerator.generateToken();
      const tokenHash = deps.tokenGenerator.hashToken(rawToken);

      await deps.dbClient.withTransaction(async () => {
        await deps.authRepo.updatePrincipalLastLogin(principal.id, nowIso);
        await deps.authRepo.createSession({
          id: sessionId,
          orgId: principal.orgId,
          principalId: principal.id,
          tokenHash,
          authSource: 'local_session',
          userAgent: meta.userAgent ?? null,
          ipAddress: meta.ipAddress ?? null,
          expiresAt: expiresAtIso,
          revokedAt: null,
          lastSeenAt: nowIso,
          createdAt: nowIso,
        });
        await deps.auditRepo.append(
          {
            orgId: principal.orgId,
            actorId: principal.id,
            correlationId: meta.correlationId,
          },
          {
            action: 'auth.sign_in',
            targetType: 'auth_session',
            targetId: sessionId,
            outcome: 'success',
          },
        );
      });

      return {
        token: rawToken,
        expiresAt: expiresAtIso,
        session: buildAuthSessionDto(sessionId, organization, principal),
      };
    },

    async verifyAccessToken(token) {
      const tokenHash = deps.tokenGenerator.hashToken(token);
      const found = await deps.authRepo.findSessionWithPrincipalByTokenHash(tokenHash);
      if (!found) {
        throw new UnauthorizedError('Invalid or unknown session token.');
      }

      const { session, principal } = found;
      if (session.revokedAt) {
        throw new UnauthorizedError('Session has been revoked.');
      }

      const now = deps.clock.now();
      if (new Date(session.expiresAt).getTime() <= now.getTime()) {
        throw new UnauthorizedError('Session has expired.');
      }

      if (!principal.isActive) {
        throw new ForbiddenError('This account is disabled.');
      }

      return {
        sessionId: session.id,
        orgId: principal.orgId,
        actorId: principal.id,
        roles: principal.roles,
        email: principal.email,
      };
    },

    async getSession(ctx) {
      const [principal, session] = await Promise.all([
        deps.authRepo.findPrincipalByEmail(ctx.email),
        deps.authRepo.findSessionById(ctx.orgId, ctx.sessionId),
      ]);

      if (!principal || !session || session.revokedAt) {
        throw new UnauthorizedError('Active session not found.');
      }

      const organization = await deps.authRepo.findOrganizationById(ctx.orgId);
      if (!organization) {
        throw new UnauthorizedError('Organization not found.');
      }

      await deps.authRepo.touchSession(session.id, deps.clock.now().toISOString());
      return buildAuthSessionDto(session.id, organization, principal);
    },

    async updateProfile(ctx, rawInput) {
      const input = updateProfileInputSchema.parse(rawInput);

      const [principal, organization] = await Promise.all([
        deps.authRepo.findPrincipalById(ctx.actorId),
        deps.authRepo.findOrganizationById(ctx.orgId),
      ]);

      if (!principal || principal.orgId !== ctx.orgId) {
        throw new UnauthorizedError('Active principal not found.');
      }

      if (!organization) {
        throw new UnauthorizedError('Organization not found.');
      }

      const shouldUpdateOrgName =
        input.orgName !== undefined && input.orgName !== organization.name;
      if (shouldUpdateOrgName && !ctx.roles.includes('org_admin')) {
        throw new ForbiddenError(
          'Only organization admins can rename the organization',
        );
      }

      const nextDisplayName = input.displayName;
      const shouldUpdateDisplayName =
        nextDisplayName !== undefined &&
        (nextDisplayName !== principal.displayName ||
          principal.initials !== toInitials(nextDisplayName));

      const updatedFields: string[] = [];
      if (shouldUpdateDisplayName) {
        updatedFields.push('displayName');
      }
      if (shouldUpdateOrgName) {
        updatedFields.push('orgName');
      }

      const nowIso = deps.clock.now().toISOString();

      if (updatedFields.length > 0) {
        await deps.dbClient.withTransaction(async () => {
          if (shouldUpdateDisplayName && nextDisplayName !== undefined) {
            await deps.authRepo.updatePrincipalProfile({
              orgId: ctx.orgId,
              principalId: ctx.actorId,
              displayName: nextDisplayName,
              initials: toInitials(nextDisplayName),
              updatedAt: nowIso,
            });
          }

          if (shouldUpdateOrgName && input.orgName !== undefined) {
            await deps.authRepo.updateOrganizationProfile({
              orgId: ctx.orgId,
              name: input.orgName,
              slug: toSlug(input.orgName),
              updatedAt: nowIso,
            });
          }

          await deps.auditRepo.append(ctx, {
            action: 'auth.profile.updated',
            targetType: 'human_principal',
            targetId: ctx.actorId,
            outcome: 'success',
            evidence: {
              updatedFields,
            },
          });
        });
      }

      const [updatedPrincipal, updatedOrg] = await Promise.all([
        deps.authRepo.findPrincipalById(ctx.actorId),
        deps.authRepo.findOrganizationById(ctx.orgId),
      ]);

      if (!updatedPrincipal || updatedPrincipal.orgId !== ctx.orgId || !updatedOrg) {
        throw new UnauthorizedError('Active session not found.');
      }

      return buildAuthSessionDto(ctx.sessionId, updatedOrg, updatedPrincipal);
    },

    async signOut(ctx) {
      const nowIso = deps.clock.now().toISOString();
      await deps.dbClient.withTransaction(async () => {
        await deps.authRepo.revokeSession(ctx.orgId, ctx.sessionId, nowIso);
        await deps.auditRepo.append(ctx, {
          action: 'auth.sign_out',
          targetType: 'auth_session',
          targetId: ctx.sessionId,
          outcome: 'success',
        });
      });
    },

    async listSessions(ctx) {
      const sessions = await deps.authRepo.listSessionsByPrincipal(
        ctx.orgId,
        ctx.actorId,
      );
      return sessions.map((s) => ({
        id: s.id,
        authSource: s.authSource,
        userAgent: s.userAgent,
        ipAddress: s.ipAddress,
        expiresAt: s.expiresAt,
        revokedAt: s.revokedAt,
        lastSeenAt: s.lastSeenAt,
        createdAt: s.createdAt,
        isCurrent: s.id === ctx.sessionId,
      }));
    },

    async revokeSession(ctx, targetSessionId) {
      const target = await deps.authRepo.findSessionById(ctx.orgId, targetSessionId);
      if (!target) {
        throw new NotFoundError('Session not found.');
      }

      const isAdmin = ctx.roles.includes('org_admin');
      if (target.principalId !== ctx.actorId && !isAdmin) {
        throw new ForbiddenError('Cannot revoke a session owned by another principal.');
      }

      const nowIso = deps.clock.now().toISOString();
      await deps.dbClient.withTransaction(async () => {
        await deps.authRepo.revokeSession(ctx.orgId, targetSessionId, nowIso);
        await deps.auditRepo.append(ctx, {
          action: 'auth.session_revoked',
          targetType: 'auth_session',
          targetId: targetSessionId,
          outcome: 'success',
          evidence: {
            targetPrincipalId: target.principalId,
          },
        });
      });
    },
  };
}
