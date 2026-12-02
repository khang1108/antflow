import type { LlmReasoningEffortDto, ModelSelectionDto } from '../integrationsApi';

export const AGENT_TEAMS = ['red', 'blue', 'arbiter', 'intel'] as const;

export type AgentTeamDto = (typeof AGENT_TEAMS)[number];

export const AGENT_TEAM_LABELS: Record<AgentTeamDto, string> = {
  red: 'Red Team',
  blue: 'Blue Team',
  arbiter: 'Arbiter',
  intel: 'Threat Intel',
};

export interface AgentEffectiveSettingDto {
  modelId: string | null;
  providerConfigId: string | null;
  effortCeiling: LlmReasoningEffortDto | null;
  enabled: boolean;
  disabledBy: 'team' | 'agent' | null;
}

export interface AgentSettingDto {
  scopeKind: 'team' | 'agent';
  scopeId: string;
  model: ModelSelectionDto | null;
  effort: LlmReasoningEffortDto | null;
  enabled: boolean;
  updatedBy: string;
  updatedAt: string;
}

export type UpdateAgentSettingInputDto =
  | {
      scopeKind: 'team';
      scopeId: AgentTeamDto;
      model: ModelSelectionDto | null;
      effort: LlmReasoningEffortDto | null;
      enabled: boolean;
    }
  | {
      scopeKind: 'agent';
      scopeId: string;
      model: ModelSelectionDto | null;
      effort: LlmReasoningEffortDto | null;
      enabled: boolean;
    };

export interface AgentCatalogEntryDto {
  name: string;
  team: AgentTeamDto;
  effort: LlmReasoningEffortDto;
  stage: string;
  tools: string[];
  skills: string[];
  playbooks: string[];
  maxSteps: number;
  output: string | null;
  systemPrompt: string;
  setting: AgentEffectiveSettingDto;
}

export interface AgentCostDto {
  team: AgentTeamDto;
  agent: string;
  modelId: string;
  runs: number;
  steps: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number | null;
}
