import { describe, expect, it } from 'vitest';
import type { AgentCatalogEntryDto, AgentTeamDto } from '@/shared/api/campaignsApi';
import { agentsByTeam } from './useAgentCatalog';

const agent = (name: string, team: AgentTeamDto): AgentCatalogEntryDto => ({
  name,
  team,
  effort: 'medium',
  stage: 'hunt',
  tools: [],
  skills: [],
  playbooks: [],
  maxSteps: 10,
  output: null,
  systemPrompt: '',
  setting: { modelId: null, providerConfigId: null, effortCeiling: null, enabled: true, disabledBy: null },
});

describe('agentsByTeam', () => {
  it('returns only the definitions whose team matches', () => {
    const catalog = [agent('authz-prober', 'red'), agent('arbiter-judge', 'arbiter'), agent('red-lead', 'red')];

    expect(agentsByTeam(catalog, 'arbiter').map((a) => a.name)).toEqual(['arbiter-judge']);
    expect(agentsByTeam(catalog, 'blue')).toEqual([]);
  });
});
