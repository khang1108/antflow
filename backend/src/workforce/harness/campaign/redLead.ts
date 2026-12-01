import { ValidationError } from '../../../core/errors';
import type { Campaign } from '../../../contracts/campaign';

/**
 * Enforces the §3.1 mandatory-coverage rule: a campaign can never close "clean" (`closed_clean`)
 * while an applicable playbook either never started, or started but never finished. This is a
 * code-enforced gate, not something red-lead decides for itself at runtime.
 */
export function assertCoverageComplete(campaign: Campaign, applicablePlaybookIds: readonly string[]): void {
  const runsById = new Map(campaign.playbookRuns.map((run) => [run.playbookId, run]));
  const incomplete = applicablePlaybookIds.filter((playbookId) => runsById.get(playbookId)?.status !== 'done');
  if (incomplete.length > 0) {
    throw new ValidationError(
      `Campaign ${campaign.id} cannot close clean — applicable playbook(s) never completed: ${incomplete.join(', ')}`,
    );
  }
}

/**
 * Enforces red-lead's step budget (`budgetStepsMax`). Called before every spawn/tool-call the
 * orchestrator makes on the campaign's behalf — once the budget is exhausted, the campaign must
 * stop spawning new agents rather than silently keep going.
 */
export function assertBudgetNotExceeded(campaign: Campaign): void {
  if (campaign.budgetStepsUsed >= campaign.budgetStepsMax) {
    throw new ValidationError(
      `Campaign ${campaign.id} has exhausted its step budget (${campaign.budgetStepsUsed}/${campaign.budgetStepsMax})`,
    );
  }
}
