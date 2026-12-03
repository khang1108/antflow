import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../core/errors';
import type { Campaign } from '../../../contracts/campaign';
import { assertBudgetNotExceeded, assertCoverageComplete } from './redLead';

const NOW = '2026-11-29T10:00:00.000Z';

function baseCampaign(overrides: Partial<Campaign> = {}): Campaign {
  return {
    id: 'camp_1',
    orgId: 'org_1',
    targetId: 'target_1',
    systemId: null,
    members: [],
    kind: 'audit',
    status: 'running',
    accountableHumanId: 'worker_recon',
    sessionId: 'session_1',
    playbookRuns: [],
    budgetStepsUsed: 0,
    budgetStepsMax: 400,
    control: 'run',
    stoppedAgents: [],
    originRef: null,
    createdAt: NOW,
    updatedAt: NOW,
    closedAt: null,
    ...overrides,
  };
}

describe('assertCoverageComplete — §3.1 mandatory-coverage rule', () => {
  it('throws when an applicable playbook never ran at all', () => {
    const campaign = baseCampaign({ playbookRuns: [] });
    expect(() => assertCoverageComplete(campaign, ['api1-bola'])).toThrow(ValidationError);
  });

  it('throws when an applicable playbook started but never finished', () => {
    const campaign = baseCampaign({
      playbookRuns: [
        { playbookId: 'api1-bola', playbookVersion: 1, status: 'running', cellsGenerated: 3, cellsRun: 1, cellResults: [], dynamicCells: [], startedAt: NOW, completedAt: null },
      ],
    });
    expect(() => assertCoverageComplete(campaign, ['api1-bola'])).toThrow(ValidationError);
  });

  it('passes once every applicable playbook is done', () => {
    const campaign = baseCampaign({
      playbookRuns: [
        { playbookId: 'api1-bola', playbookVersion: 1, status: 'done', cellsGenerated: 3, cellsRun: 3, cellResults: [], dynamicCells: [], startedAt: NOW, completedAt: NOW },
      ],
    });
    expect(() => assertCoverageComplete(campaign, ['api1-bola'])).not.toThrow();
  });
});

describe('assertBudgetNotExceeded', () => {
  it('throws once budgetStepsUsed reaches budgetStepsMax', () => {
    const campaign = baseCampaign({ budgetStepsUsed: 400, budgetStepsMax: 400 });
    expect(() => assertBudgetNotExceeded(campaign)).toThrow(ValidationError);
  });

  it('passes while budget remains', () => {
    const campaign = baseCampaign({ budgetStepsUsed: 399, budgetStepsMax: 400 });
    expect(() => assertBudgetNotExceeded(campaign)).not.toThrow();
  });
});
