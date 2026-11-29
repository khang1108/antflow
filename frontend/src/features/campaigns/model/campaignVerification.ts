import type { VerifierRecord } from './campaignModels';
import type { CampaignRecord } from './campaignWorkspace';

// Validates completeness of an already recorded Arbiter claim for display, never produces a verdict.
export function confirmationDisplayIssue(run: VerifierRecord, tier: CampaignRecord['tier']): string | null {
  if (tier !== 'T1' && tier !== 'T2') return 'Executable confirmation tier unavailable; analysis is not confirmation.';
  if (run.instance !== 'confirmation') return 'Exploration evidence is not a clean confirmation instance.';
  if (!run.reset?.ref) return 'Clean reset provenance unavailable.';
  if (!run.oracle?.ref) return 'Oracle provenance unavailable.';
  if (run.oracle.source === 'reviewed_invariant' && run.oracle.invariantReview !== 'usable') return 'Invariant is not frozen and reviewed as usable.';
  if (run.oracle.source === 'red_authored' && run.oracle.confidence !== 'lower') return 'Red-authored oracle requires lower confidence and independent controls.';
  const clean = run.checks.filter((check) => check.kind === 'clean');
  const exploit = run.checks.filter((check) => check.kind === 'exploit');
  const controls = run.checks.filter((check) => check.kind === 'control');
  if (!clean.length || clean.some((check) => check.outcome !== 'false')) return 'Clean baseline missing, failed or not false.';
  if (!exploit.length || exploit.some((check) => check.outcome !== 'true')) return 'Exploit was not independently reproduced.';
  if (!controls.length || controls.some((check) => !check.independent || check.outcome !== 'false')) return 'Independent controls missing, failed or not false.';
  return null;
}
