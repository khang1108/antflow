import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import {
  authSessions,
  humanPrincipals,
  oauthStates,
  oauthTickets,
  organizations,
  principalIdentities,
} from '../../db/schema';

/**
 * Persistence record for an Organization (tenant / isolation boundary).
 * Maps 1-to-1 to the `organizations` table.
 */
export interface StoredOrganization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Persistence record for a HumanPrincipal (user identity + credentials + RBAC roles).
 * Maps to `human_principals` with `rolesJson` parsed into `roles[]`.
 * Contains sensitive fields (`passwordSalt`, `passwordHash`) — never expose directly to API responses.
 */
export interface StoredPrincipal {
  id: string;
  orgId: string;
  email: string;
  displayName: string;
  initials: string;
  roles: string[];
  authSource: 'local_session' | 'oidc';
  passwordSalt: string | null;
  passwordHash: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Persistence record for an authentication session in `auth_sessions`.
 * Represents a single login instance; stores `tokenHash` (SHA-256), never the raw Bearer token.
 */
export interface StoredAuthSession {
  id: string;
  orgId: string;
  principalId: string;
  tokenHash: string;
  authSource: 'local_session' | 'oidc';
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  revokedAt: string | null;
  lastSeenAt: string;
  createdAt: string;
}

/**
 * Composite read model (aggregate view) returned when authenticating a token.
 * Joins the active session with its owning principal and organization in one repository call.
 */
export interface SessionWithPrincipal {
  session: StoredAuthSession;
  principal: StoredPrincipal;
  organization: StoredOrganization;
}

export interface StoredPrincipalIdentity {
  id: string;
  orgId: string;
  principalId: string;
  provider: string;
  providerSubjectId: string;
  emailAtProvider: string;
  avatarUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredOAuthState {
  state: string;
  provider: string;
  codeVerifier: string;
  nonce: string;
  browserBindingHash: string | null;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface StoredOAuthTicket {
  ticketHash: string;
  orgId: string;
  principalId: string;
  provider: string;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
}

export interface AuthRepository {
  countPrincipals(): Promise<number>;
  findPrincipalByEmail(email: string): Promise<StoredPrincipal | null>;
  findPrincipalById(principalId: string): Promise<StoredPrincipal | null>;
  findOrganizationById(orgId: string): Promise<StoredOrganization | null>;
  createOrganizationAndPrincipal(input: {
    organization: StoredOrganization;
    principal: Omit<StoredPrincipal, 'lastLoginAt'>;
  }): Promise<void>;
  createPrincipal(principal: Omit<StoredPrincipal, 'lastLoginAt'>): Promise<void>;
  listPrincipalsByOrg(orgId: string): Promise<StoredPrincipal[]>;
  updatePrincipalRoles(input: { orgId: string; principalId: string; roles: readonly string[]; updatedAt: string }): Promise<void>;
  updatePrincipalLastLogin(principalId: string, timestamp: string): Promise<void>;
  updatePrincipalProfile(input: {
    orgId: string;
    principalId: string;
    displayName: string;
    initials: string;
    updatedAt: string;
  }): Promise<void>;
  updateOrganizationProfile(input: {
    orgId: string;
    name: string;
    slug: string;
    updatedAt: string;
  }): Promise<void>;
  createSession(session: StoredAuthSession): Promise<void>;
  findSessionWithPrincipalByTokenHash(
    tokenHash: string,
  ): Promise<SessionWithPrincipal | null>;
  findSessionById(orgId: string, sessionId: string): Promise<StoredAuthSession | null>;
  listSessionsByPrincipal(
    orgId: string,
    principalId: string,
  ): Promise<StoredAuthSession[]>;
  touchSession(sessionId: string, lastSeenAt: string): Promise<void>;
  revokeSession(orgId: string, sessionId: string, revokedAt: string): Promise<boolean>;
  createOAuthState(record: StoredOAuthState): Promise<void>;
  consumeOAuthState(state: string, consumedAt: string): Promise<StoredOAuthState | null>;
  findPrincipalByIdentity(
    provider: string,
    providerSubjectId: string,
  ): Promise<StoredPrincipal | null>;
  createIdentity(record: StoredPrincipalIdentity): Promise<void>;
  createOAuthTicket(record: StoredOAuthTicket): Promise<void>;
  consumeOAuthTicket(ticketHash: string, consumedAt: string): Promise<StoredOAuthTicket | null>;
}

function mapPrincipal(row: typeof humanPrincipals.$inferSelect): StoredPrincipal {
  return {
    id: row.id,
    orgId: row.orgId,
    email: row.email,
    displayName: row.displayName,
    initials: row.initials,
    roles: JSON.parse(row.rolesJson) as string[],
    authSource: row.authSource === 'oidc' ? 'oidc' : 'local_session',
    passwordSalt: row.passwordSalt ?? null,
    passwordHash: row.passwordHash ?? null,
    isActive: row.isActive,
    lastLoginAt: row.lastLoginAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapSession(row: typeof authSessions.$inferSelect): StoredAuthSession {
  return {
    id: row.id,
    orgId: row.orgId,
    principalId: row.principalId,
    tokenHash: row.tokenHash,
    authSource: row.authSource === 'oidc' ? 'oidc' : 'local_session',
    userAgent: row.userAgent ?? null,
    ipAddress: row.ipAddress ?? null,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt ?? null,
    lastSeenAt: row.lastSeenAt,
    createdAt: row.createdAt,
  };
}

export function createAuthRepository(client: DatabaseClient): AuthRepository {
  return {
    async countPrincipals() {
      const row = await client.db
        .select({ count: sql<number>`count(*)` })
        .from(humanPrincipals)
        .get();
      return Number(row?.count ?? 0);
    },

    async findPrincipalByEmail(email) {
      const row = await client.db
        .select()
        .from(humanPrincipals)
        .where(eq(humanPrincipals.email, email.toLowerCase()))
        .get();
      return row ? mapPrincipal(row) : null;
    },

    async findPrincipalById(principalId) {
      const row = await client.db
        .select()
        .from(humanPrincipals)
        .where(eq(humanPrincipals.id, principalId))
        .get();
      return row ? mapPrincipal(row) : null;
    },

    async findOrganizationById(orgId) {
      const row = await client.db
        .select()
        .from(organizations)
        .where(eq(organizations.id, orgId))
        .get();
      return row ?? null;
    },

    async createOrganizationAndPrincipal({ organization, principal }) {
      await client.db.insert(organizations).values({
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        createdAt: organization.createdAt,
        updatedAt: organization.updatedAt,
      });

      await client.db.insert(humanPrincipals).values({
        id: principal.id,
        orgId: principal.orgId,
        email: principal.email.toLowerCase(),
        displayName: principal.displayName,
        initials: principal.initials,
        rolesJson: JSON.stringify(principal.roles),
        authSource: principal.authSource,
        passwordSalt: principal.passwordSalt,
        passwordHash: principal.passwordHash,
        isActive: principal.isActive,
        lastLoginAt: null,
        createdAt: principal.createdAt,
        updatedAt: principal.updatedAt,
      });
    },

    async createPrincipal(principal) {
      await client.db.insert(humanPrincipals).values({
        id: principal.id,
        orgId: principal.orgId,
        email: principal.email.toLowerCase(),
        displayName: principal.displayName,
        initials: principal.initials,
        rolesJson: JSON.stringify(principal.roles),
        authSource: principal.authSource,
        passwordSalt: principal.passwordSalt,
        passwordHash: principal.passwordHash,
        isActive: principal.isActive,
        lastLoginAt: null,
        createdAt: principal.createdAt,
        updatedAt: principal.updatedAt,
      });
    },

    async listPrincipalsByOrg(orgId) {
      const rows = await client.db.select().from(humanPrincipals).where(eq(humanPrincipals.orgId, orgId)).all();
      return rows.map(mapPrincipal);
    },

    async updatePrincipalRoles(input) {
      await client.db
        .update(humanPrincipals)
        .set({ rolesJson: JSON.stringify([...input.roles]), updatedAt: input.updatedAt })
        .where(and(eq(humanPrincipals.orgId, input.orgId), eq(humanPrincipals.id, input.principalId)));
    },

    async updatePrincipalLastLogin(principalId, timestamp) {
      await client.db
        .update(humanPrincipals)
        .set({
          lastLoginAt: timestamp,
          updatedAt: timestamp,
        })
        .where(eq(humanPrincipals.id, principalId));
    },

    async updatePrincipalProfile(input) {
      await client.db
        .update(humanPrincipals)
        .set({
          displayName: input.displayName,
          initials: input.initials,
          updatedAt: input.updatedAt,
        })
        .where(
          and(
            eq(humanPrincipals.orgId, input.orgId),
            eq(humanPrincipals.id, input.principalId),
          ),
        );
    },

    async updateOrganizationProfile(input) {
      await client.db
        .update(organizations)
        .set({
          name: input.name,
          slug: input.slug,
          updatedAt: input.updatedAt,
        })
        .where(eq(organizations.id, input.orgId));
    },

    async createSession(session) {
      await client.db.insert(authSessions).values({
        id: session.id,
        orgId: session.orgId,
        principalId: session.principalId,
        tokenHash: session.tokenHash,
        authSource: session.authSource,
        userAgent: session.userAgent,
        ipAddress: session.ipAddress,
        expiresAt: session.expiresAt,
        revokedAt: session.revokedAt,
        lastSeenAt: session.lastSeenAt,
        createdAt: session.createdAt,
      });
    },

    async findSessionWithPrincipalByTokenHash(tokenHash) {
      const sessionRow = await client.db
        .select()
        .from(authSessions)
        .where(eq(authSessions.tokenHash, tokenHash))
        .get();

      if (!sessionRow) {
        return null;
      }

      const [principalRow, orgRow] = await Promise.all([
        client.db
          .select()
          .from(humanPrincipals)
          .where(
            and(
              eq(humanPrincipals.id, sessionRow.principalId),
              eq(humanPrincipals.orgId, sessionRow.orgId),
            ),
          )
          .get(),
        client.db
          .select()
          .from(organizations)
          .where(eq(organizations.id, sessionRow.orgId))
          .get(),
      ]);

      if (!principalRow || !orgRow) {
        return null;
      }

      return {
        session: mapSession(sessionRow),
        principal: mapPrincipal(principalRow),
        organization: orgRow,
      };
    },

    async findSessionById(orgId, sessionId) {
      const row = await client.db
        .select()
        .from(authSessions)
        .where(and(eq(authSessions.orgId, orgId), eq(authSessions.id, sessionId)))
        .get();
      return row ? mapSession(row) : null;
    },

    async listSessionsByPrincipal(orgId, principalId) {
      const rows = await client.db
        .select()
        .from(authSessions)
        .where(
          and(
            eq(authSessions.orgId, orgId),
            eq(authSessions.principalId, principalId),
          ),
        )
        .orderBy(desc(authSessions.createdAt))
        .all();
      return rows.map(mapSession);
    },

    async touchSession(sessionId, lastSeenAt) {
      await client.db
        .update(authSessions)
        .set({ lastSeenAt })
        .where(eq(authSessions.id, sessionId));
    },

    async revokeSession(orgId, sessionId, revokedAt) {
      const existing = await client.db
        .select({ id: authSessions.id })
        .from(authSessions)
        .where(and(eq(authSessions.orgId, orgId), eq(authSessions.id, sessionId)))
        .get();

      if (!existing) {
        return false;
      }

      await client.db
        .update(authSessions)
        .set({ revokedAt })
        .where(and(eq(authSessions.orgId, orgId), eq(authSessions.id, sessionId)));

      return true;
    },

    async createOAuthState(record) {
      await client.db.insert(oauthStates).values({
        state: record.state,
        provider: record.provider,
        codeVerifier: record.codeVerifier,
        nonce: record.nonce,
        browserBindingHash: record.browserBindingHash,
        // Legacy columns from the removed desktop OAuth flow; every state is a web state now.
        clientType: 'web',
        desktopCallbackUrl: null,
        expiresAt: record.expiresAt,
        consumedAt: record.consumedAt,
        createdAt: record.createdAt,
      });
    },

    async consumeOAuthState(state, consumedAt) {
      const rows = await client.db
        .update(oauthStates)
        .set({ consumedAt })
        .where(and(eq(oauthStates.state, state), isNull(oauthStates.consumedAt)))
        .returning()
        .all();
      const row = rows[0];
      if (!row) return null;
      return {
        state: row.state,
        provider: row.provider,
        codeVerifier: row.codeVerifier,
        nonce: row.nonce,
        browserBindingHash: row.browserBindingHash ?? null,
        expiresAt: row.expiresAt,
        consumedAt: row.consumedAt ?? null,
        createdAt: row.createdAt,
      };
    },

    async findPrincipalByIdentity(provider, providerSubjectId) {
      const identity = await client.db
        .select()
        .from(principalIdentities)
        .where(
          and(
            eq(principalIdentities.provider, provider),
            eq(principalIdentities.providerSubjectId, providerSubjectId),
          ),
        )
        .get();

      if (!identity) return null;

      const principalRow = await client.db
        .select()
        .from(humanPrincipals)
        .where(
          and(
            eq(humanPrincipals.id, identity.principalId),
            eq(humanPrincipals.orgId, identity.orgId),
          ),
        )
        .get();

      return principalRow ? mapPrincipal(principalRow) : null;
    },

    async createIdentity(record) {
      await client.db.insert(principalIdentities).values(record);
    },

    async createOAuthTicket(record) {
      await client.db.insert(oauthTickets).values(record);
    },

    async consumeOAuthTicket(ticketHash, consumedAt) {
      const rows = await client.db
        .update(oauthTickets)
        .set({ consumedAt })
        .where(
          and(
            eq(oauthTickets.ticketHash, ticketHash),
            isNull(oauthTickets.consumedAt),
          ),
        )
        .returning()
        .all();
      const row = rows[0];
      if (!row) return null;
      return {
        ticketHash: row.ticketHash,
        orgId: row.orgId,
        principalId: row.principalId,
        provider: row.provider,
        expiresAt: row.expiresAt,
        consumedAt: row.consumedAt ?? null,
        createdAt: row.createdAt,
      };
    },
  };
}
