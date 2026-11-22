import { and, eq, isNull } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { githubInstallations, githubInstallStates } from '../../../db/schema';

export interface StoredGitHubInstallation {
  id: string;
  orgId: string;
  installationId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  permissions: Record<string, string>;
  connectedByPrincipalId: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertGitHubInstallationInput {
  id: string;
  orgId: string;
  installationId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  permissions: Record<string, string>;
  connectedByPrincipalId: string;
  nowIso: string;
}

export interface GitHubIntegrationRepository {
  findByOrg(orgId: string): Promise<StoredGitHubInstallation | null>;
  upsertInstallation(input: UpsertGitHubInstallationInput): Promise<StoredGitHubInstallation>;
  deleteByOrg(orgId: string): Promise<string | null>;
  createInstallState(input: {
    state: string;
    orgId: string;
    principalId: string;
    expiresAt: string;
    createdAt: string;
  }): Promise<void>;
  consumeInstallState(
    state: string,
    nowIso: string,
  ): Promise<{ orgId: string; principalId: string } | null>;
}

function mapInstallation(row: typeof githubInstallations.$inferSelect): StoredGitHubInstallation {
  return {
    id: row.id,
    orgId: row.orgId,
    installationId: row.installationId,
    accountLogin: row.accountLogin,
    accountType: row.accountType,
    repositorySelection: row.repositorySelection,
    permissions: JSON.parse(row.permissionsJson) as Record<string, string>,
    connectedByPrincipalId: row.connectedByPrincipalId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createGitHubIntegrationRepository(
  client: DatabaseClient,
): GitHubIntegrationRepository {
  return {
    async findByOrg(orgId) {
      const row = await client.db
        .select()
        .from(githubInstallations)
        .where(eq(githubInstallations.orgId, orgId))
        .get();
      return row ? mapInstallation(row) : null;
    },

    async upsertInstallation(input) {
      const permissionsJson = JSON.stringify(input.permissions);
      await client.db
        .insert(githubInstallations)
        .values({
          id: input.id,
          orgId: input.orgId,
          installationId: input.installationId,
          accountLogin: input.accountLogin,
          accountType: input.accountType,
          repositorySelection: input.repositorySelection,
          permissionsJson,
          connectedByPrincipalId: input.connectedByPrincipalId,
          createdAt: input.nowIso,
          updatedAt: input.nowIso,
        })
        .onConflictDoUpdate({
          target: githubInstallations.orgId,
          set: {
            installationId: input.installationId,
            accountLogin: input.accountLogin,
            accountType: input.accountType,
            repositorySelection: input.repositorySelection,
            permissionsJson,
            connectedByPrincipalId: input.connectedByPrincipalId,
            updatedAt: input.nowIso,
          },
        });

      const saved = await this.findByOrg(input.orgId);
      if (!saved) {
        throw new Error(`Failed to reload persisted GitHub installation for org '${input.orgId}'`);
      }
      return saved;
    },

    async deleteByOrg(orgId) {
      const existing = await this.findByOrg(orgId);
      if (!existing) {
        return null;
      }
      await client.db.delete(githubInstallations).where(eq(githubInstallations.orgId, orgId));
      return existing.installationId;
    },

    async createInstallState(input) {
      await client.db.insert(githubInstallStates).values({
        state: input.state,
        orgId: input.orgId,
        principalId: input.principalId,
        expiresAt: input.expiresAt,
        consumedAt: null,
        createdAt: input.createdAt,
      });
    },

    async consumeInstallState(state, nowIso) {
      const rows = await client.db
        .update(githubInstallStates)
        .set({ consumedAt: nowIso })
        .where(and(eq(githubInstallStates.state, state), isNull(githubInstallStates.consumedAt)))
        .returning()
        .all();
      const row = rows[0];
      if (!row || row.expiresAt <= nowIso) {
        return null;
      }
      return { orgId: row.orgId, principalId: row.principalId };
    },
  };
}
