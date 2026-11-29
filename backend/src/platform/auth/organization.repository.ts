import { and, asc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { humanPrincipals, organizations } from '../../db/schema';

export interface OrganizationRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface HumanPrincipalRecord {
  id: string;
  orgId: string;
  email: string;
  displayName: string;
  roles: string[];
  authSource: string;
  isActive?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationRepository {
  ensureOrganization(input: { id: string; name: string }): Promise<OrganizationRecord>;
  ensurePrincipal(input: {
    id: string;
    orgId: string;
    email: string;
    displayName: string;
    roles: string[];
    authSource: string;
  }): Promise<HumanPrincipalRecord>;
  listPrincipalsByOrg(orgId: string): Promise<HumanPrincipalRecord[]>;
  getPrincipalById(orgId: string, principalId: string): Promise<HumanPrincipalRecord | null>;
}

export function createOrganizationRepository(
  client: DatabaseClient,
): OrganizationRepository {
  return {
    async ensureOrganization(input) {
      const existing = await client.db
        .select()
        .from(organizations)
        .where(eq(organizations.id, input.id))
        .get();
      if (existing) {
        return existing;
      }
      const now = new Date().toISOString();
      const record: OrganizationRecord = {
        id: input.id,
        name: input.name,
        createdAt: now,
        updatedAt: now,
      };
      await client.db.insert(organizations).values(record);
      return record;
    },

    async ensurePrincipal(input) {
      const existing = await client.db
        .select()
        .from(humanPrincipals)
        .where(eq(humanPrincipals.id, input.id))
        .get();
      if (existing) {
        return {
          id: existing.id,
          orgId: existing.orgId,
          email: existing.email,
          displayName: existing.displayName,
          roles: JSON.parse(existing.rolesJson) as string[],
          authSource: existing.authSource,
          createdAt: existing.createdAt,
          updatedAt: existing.updatedAt,
        };
      }
      const now = new Date().toISOString();
      await client.db.insert(humanPrincipals).values({
        id: input.id,
        orgId: input.orgId,
        email: input.email,
        displayName: input.displayName,
        rolesJson: JSON.stringify(input.roles),
        authSource: input.authSource,
        createdAt: now,
        updatedAt: now,
      });
      return {
        ...input,
        createdAt: now,
        updatedAt: now,
      };
    },

    async listPrincipalsByOrg(orgId) {
      const rows = await client.db
        .select()
        .from(humanPrincipals)
        .where(eq(humanPrincipals.orgId, orgId))
        .orderBy(asc(humanPrincipals.displayName))
        .all();

      return rows.map((row) => ({
        id: row.id,
        orgId: row.orgId,
        email: row.email,
        displayName: row.displayName,
        roles: JSON.parse(row.rolesJson) as string[],
        authSource: row.authSource,
        isActive: row.isActive,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }));
    },

    async getPrincipalById(orgId, principalId) {
      const row = await client.db
        .select()
        .from(humanPrincipals)
        .where(
          and(eq(humanPrincipals.orgId, orgId), eq(humanPrincipals.id, principalId)),
        )
        .get();

      if (!row) return null;
      return {
        id: row.id,
        orgId: row.orgId,
        email: row.email,
        displayName: row.displayName,
        roles: JSON.parse(row.rolesJson) as string[],
        authSource: row.authSource,
        isActive: row.isActive,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    },
  };
}
