import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../../db/client';
import { llmProviderConfigs } from '../../../db/schema';
import type { LlmProviderType } from '../../security-engine/llm/modelRegistry';

/**
 * Provider configs are org-level: any org admin manages them, members only ever see the
 * secret-blind catalog. `principalId` records who created the row.
 */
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
  allowedModels: string[];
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
  allowedModels: string[];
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
  allowedModels?: string[];
  isDefault?: boolean;
  updatedAt: string;
}

export interface LlmProviderRepository {
  listByOrg(orgId: string): Promise<StoredLlmProviderConfig[]>;
  findById(orgId: string, id: string): Promise<StoredLlmProviderConfig | null>;
  findDefault(orgId: string): Promise<StoredLlmProviderConfig | null>;
  create(input: CreateLlmProviderRecordInput): Promise<StoredLlmProviderConfig>;
  update(
    orgId: string,
    id: string,
    patch: UpdateLlmProviderRecordInput,
  ): Promise<StoredLlmProviderConfig | null>;
  delete(orgId: string, id: string): Promise<boolean>;
  clearDefault(orgId: string): Promise<void>;
}

function parseAllowedModels(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0)
      : [];
  } catch {
    return [];
  }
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
    allowedModels: parseAllowedModels(row.allowedModelsJson),
    isDefault: Boolean(row.isDefault),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createLlmProviderRepository(client: DatabaseClient): LlmProviderRepository {
  const inOrg = (orgId: string, id: string) =>
    and(eq(llmProviderConfigs.id, id), eq(llmProviderConfigs.orgId, orgId));

  return {
    async listByOrg(orgId) {
      const rows = await client.db
        .select()
        .from(llmProviderConfigs)
        .where(eq(llmProviderConfigs.orgId, orgId))
        .orderBy(desc(llmProviderConfigs.isDefault), desc(llmProviderConfigs.createdAt))
        .all();
      return rows.map(mapRow);
    },

    async findById(orgId, id) {
      const row = await client.db.select().from(llmProviderConfigs).where(inOrg(orgId, id)).get();
      return row ? mapRow(row) : null;
    },

    async findDefault(orgId) {
      // uq_llm_provider_configs_org_default guarantees at most one row.
      const row = await client.db
        .select()
        .from(llmProviderConfigs)
        .where(and(eq(llmProviderConfigs.orgId, orgId), eq(llmProviderConfigs.isDefault, true)))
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
        allowedModelsJson: JSON.stringify(input.allowedModels),
        isDefault: input.isDefault,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });
      const saved = await this.findById(input.orgId, input.id);
      if (!saved) {
        throw new Error(`Failed to reload persisted LLM provider config '${input.id}'`);
      }
      return saved;
    },

    async update(orgId, id, patch) {
      const existing = await this.findById(orgId, id);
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
          ...(patch.allowedModels !== undefined
            ? { allowedModelsJson: JSON.stringify(patch.allowedModels) }
            : {}),
          ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
          updatedAt: patch.updatedAt,
        })
        .where(inOrg(orgId, id));

      return this.findById(orgId, id);
    },

    async delete(orgId, id) {
      const existing = await this.findById(orgId, id);
      if (!existing) {
        return false;
      }
      await client.db.delete(llmProviderConfigs).where(inOrg(orgId, id));
      return true;
    },

    async clearDefault(orgId) {
      await client.db
        .update(llmProviderConfigs)
        .set({ isDefault: false })
        .where(eq(llmProviderConfigs.orgId, orgId));
    },
  };
}
