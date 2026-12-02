import { describe, expect, it } from 'vitest';
import type { AgentCatalogEntryDto } from '@/shared/api/campaignsApi';
import { agentsOwnedBy } from './useAgentCatalog';

const agent = (name: string, ownerWorker: string): AgentCatalogEntryDto => ({
  name,
  team: 'red',
  ownerWorker,
  effort: 'medium',
  stage: 'hunt',
  requestedTools: [],
  skills: [],
  playbooks: [],
  maxSteps: 10,
  output: null,
  systemPrompt: '',
});

describe('agentsOwnedBy', () => {
  it('returns only the definitions whose owner is the worker role title', () => {
    const catalog = [agent('authz-prober', 'Red Team Operator'), agent('arbiter-judge', 'Arbiter'), agent('red-lead', 'Recon & Threat Modeler')];

    expect(agentsOwnedBy(catalog, 'Arbiter').map((a) => a.name)).toEqual(['arbiter-judge']);
    expect(agentsOwnedBy(catalog, 'Blue Team Engineer')).toEqual([]);
  });
});
