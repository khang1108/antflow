import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { llmProviderConfigs } from '../../../db/schema';
import type { LlmProviderType } from '../../security-engine/llm/modelRegistry';

export interface StoredLlmProviderConfig {
  id: string;
  orgId: string;
  principalId: string;
  displayName: string;
  provider: LlmProviderType;
  baseUrl: string | null;
  awsRegion: string | null;
  encryptedApiKey: string | null;
  apiKeyHint: string | null;
  defaultModel: string | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLlmProviderRecordInput {
  id: string;
  orgId: string;
  principalId: string;
  displayName: string;
  provider: LlmProviderType;
  baseUrl: string | null;
  awsRegion: string | null;
  encryptedApiKey: string | null;
  apiKeyHint: string | null;
  defaultModel: string | null;
  isDefault: boolean;
  nowIso: string;
}

export interface UpdateLlmProviderRecordInput {
  displayName?: string;
  baseUrl?: string | null;
  awsRegion?: string | null;
  encryptedApiKey?: string | null;
  apiKeyHint?: string | null;
  defaultModel?: string | null;
  isDefault?: boolean;
  updatedAt: string;
}

export interface LlmProviderRepository {
  listByPrincipal(orgId: string, principalId: string): Promise<StoredLlmProviderConfig[]>;
  listByOrg(orgId: string): Promise<StoredLlmProviderConfig[]>;
  findById(orgId: string, principalId: string, id: string): Promise<StoredLlmProviderConfig | null>;
  findDefaultByPrincipal(orgId: string, principalId: string): Promise<StoredLlmProviderConfig | null>;
  create(input: CreateLlmProviderRecordInput): Promise<StoredLlmProviderConfig>;
  update(
    orgId: string,
    principalId: string,
    id: string,
    patch: UpdateLlmProviderRecordInput,
  ): Promise<StoredLlmProviderConfig | null>;
  delete(orgId: string, principalId: string, id: string): Promise<boolean>;
  clearDefault(orgId: string, principalId: string): Promise<void>;
}

function mapRow(row: typeof llmProviderConfigs.$inferSelect): StoredLlmProviderConfig {
  return {
    id: row.id,
    orgId: row.orgId,
    principalId: row.principalId,
    displayName: row.displayName,
    provider: row.provider as LlmProviderType,
    baseUrl: row.baseUrl ?? null,
    awsRegion: row.awsRegion ?? null,
    encryptedApiKey: row.encryptedApiKey ?? null,
    apiKeyHint: row.apiKeyHint ?? null,
    defaultModel: row.defaultModel ?? null,
    isDefault: Boolean(row.isDefault),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createLlmProviderRepository(client: DatabaseClient): LlmProviderRepository {
  return {
    async listByPrincipal(orgId, principalId) {
      const rows = await client.db
        .select()
        .from(llmProviderConfigs)
        .where(
          and(
            eq(llmProviderConfigs.orgId, orgId),
            eq(llmProviderConfigs.principalId, principalId),
          ),
        )
        .orderBy(desc(llmProviderConfigs.isDefault), desc(llmProviderConfigs.createdAt))
        .all();
      return rows.map(mapRow);
    },

    async listByOrg(orgId) {
      const rows = await client.db
        .select()
        .from(llmProviderConfigs)
        .where(eq(llmProviderConfigs.orgId, orgId))
        .orderBy(desc(llmProviderConfigs.isDefault), desc(llmProviderConfigs.createdAt))
        .all();
      return rows.map(mapRow);
    },

    async findById(orgId, principalId, id) {
      const row = await client.db
        .select()
        .from(llmProviderConfigs)
        .where(
          and(
            eq(llmProviderConfigs.id, id),
            eq(llmProviderConfigs.orgId, orgId),
            eq(llmProviderConfigs.principalId, principalId),
          ),
        )
        .get();
      return row ? mapRow(row) : null;
    },

    async findDefaultByPrincipal(orgId, principalId) {
      const row = await client.db
        .select()
        .from(llmProviderConfigs)
        .where(
          and(
            eq(llmProviderConfigs.orgId, orgId),
            eq(llmProviderConfigs.principalId, principalId),
            eq(llmProviderConfigs.isDefault, true),
          ),
        )
        .get();
      return row ? mapRow(row) : null;
    },

    async create(input) {
      await client.db.insert(llmProviderConfigs).values({
        id: input.id,
        orgId: input.orgId,
        principalId: input.principalId,
        displayName: input.displayName,
        provider: input.provider,
        baseUrl: input.baseUrl,
        awsRegion: input.awsRegion,
        encryptedApiKey: input.encryptedApiKey,
        apiKeyHint: input.apiKeyHint,
        defaultModel: input.defaultModel,
        isDefault: input.isDefault,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });
      const saved = await this.findById(input.orgId, input.principalId, input.id);
      if (!saved) {
        throw new Error(`Failed to reload persisted LLM provider config '${input.id}'`);
      }
      return saved;
    },

    async update(orgId, principalId, id, patch) {
      const existing = await this.findById(orgId, principalId, id);
      if (!existing) {
        return null;
      }

      await client.db
        .update(llmProviderConfigs)
        .set({
          ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
          ...(patch.baseUrl !== undefined ? { baseUrl: patch.baseUrl } : {}),
          ...(patch.awsRegion !== undefined ? { awsRegion: patch.awsRegion } : {}),
          ...(patch.encryptedApiKey !== undefined
            ? { encryptedApiKey: patch.encryptedApiKey }
            : {}),
          ...(patch.apiKeyHint !== undefined ? { apiKeyHint: patch.apiKeyHint } : {}),
          ...(patch.defaultModel !== undefined ? { defaultModel: patch.defaultModel } : {}),
          ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
          updatedAt: patch.updatedAt,
        })
        .where(
          and(
            eq(llmProviderConfigs.id, id),
            eq(llmProviderConfigs.orgId, orgId),
            eq(llmProviderConfigs.principalId, principalId),
          ),
        );

      return this.findById(orgId, principalId, id);
    },

    async delete(orgId, principalId, id) {
      const existing = await this.findById(orgId, principalId, id);
      if (!existing) {
        return false;
      }
      await client.db
        .delete(llmProviderConfigs)
        .where(
          and(
            eq(llmProviderConfigs.id, id),
            eq(llmProviderConfigs.orgId, orgId),
            eq(llmProviderConfigs.principalId, principalId),
          ),
        );
      return true;
    },

    async clearDefault(orgId, principalId) {
      await client.db
        .update(llmProviderConfigs)
        .set({ isDefault: false })
        .where(
          and(
            eq(llmProviderConfigs.orgId, orgId),
            eq(llmProviderConfigs.principalId, principalId),
          ),
        );
    },
  };
}
