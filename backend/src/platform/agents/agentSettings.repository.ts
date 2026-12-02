import { and, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { agentSettings } from '../../db/schema';
import { LLM_REASONING_EFFORTS, type LlmReasoningEffort, type ModelSelection } from '../../integrations/llm/modelRegistry';

export type AgentSettingScope = 'team' | 'agent';

/** One row of `agent_settings`. A null field inherits the next level (agent -> team -> org default). */
export interface AgentSetting {
  scopeKind: AgentSettingScope;
  scopeId: string;
  model: ModelSelection | null;
  effort: LlmReasoningEffort | null;
  enabled: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface AgentSettingsRepository {
  listByOrg(orgId: string): Promise<AgentSetting[]>;
  upsert(orgId: string, setting: AgentSetting): Promise<AgentSetting>;
}

function toEffort(value: string | null): LlmReasoningEffort | null {
  return value && (LLM_REASONING_EFFORTS as readonly string[]).includes(value) ? (value as LlmReasoningEffort) : null;
}

export function createAgentSettingsRepository(client: DatabaseClient): AgentSettingsRepository {
  return {
    async listByOrg(orgId) {
      const rows = await client.db.select().from(agentSettings).where(eq(agentSettings.orgId, orgId)).all();
      return rows.map((row) => ({
        scopeKind: row.scopeKind === 'agent' ? 'agent' : 'team',
        scopeId: row.scopeId,
        model: row.providerConfigId && row.modelId ? { providerConfigId: row.providerConfigId, modelId: row.modelId } : null,
        effort: toEffort(row.effort),
        enabled: row.enabled,
        updatedBy: row.updatedBy,
        updatedAt: row.updatedAt,
      }));
    },

    async upsert(orgId, setting) {
      const values = {
        orgId,
        scopeKind: setting.scopeKind,
        scopeId: setting.scopeId,
        providerConfigId: setting.model?.providerConfigId ?? null,
        modelId: setting.model?.modelId ?? null,
        effort: setting.effort,
        enabled: setting.enabled,
        updatedBy: setting.updatedBy,
        updatedAt: setting.updatedAt,
      };
      const existing = await client.db
        .select({ scopeId: agentSettings.scopeId })
        .from(agentSettings)
        .where(and(eq(agentSettings.orgId, orgId), eq(agentSettings.scopeKind, setting.scopeKind), eq(agentSettings.scopeId, setting.scopeId)))
        .get();
      if (existing) {
        await client.db
          .update(agentSettings)
          .set(values)
          .where(and(eq(agentSettings.orgId, orgId), eq(agentSettings.scopeKind, setting.scopeKind), eq(agentSettings.scopeId, setting.scopeId)));
      } else {
        await client.db.insert(agentSettings).values(values);
      }
      return setting;
    },
  };
}
