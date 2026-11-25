import { ForbiddenError } from '../../core/errors';
import type { AutonomyPolicy, Rollout, TrustReport } from '../security-engine/contracts/incident';
import type { TargetManifest } from '../security-engine/contracts/types';

export class RolloutNotAllowedError extends ForbiddenError {
  constructor(readonly reason: string) {
    super(`Rollout not allowed: ${reason}`);
  }
}

export interface AssertRolloutAllowedInput {
  trustReport: Pick<TrustReport, 'verdict' | 'autonomyLevel' | 'diffSha256' | 'findingId'> | null;
  policy: Pick<AutonomyPolicy, 'id' | 'status' | 'expiresAt' | 'level2Enabled' | 'targetId'> | null;
  manifest: Pick<TargetManifest, 'targetId' | 'deployment'>;
  /** Any non-terminal rollout on the same target (there may be at most one). */
  activeRollout: Pick<Rollout, 'id'> | null;
  /** Diff hash of the worktree as it is now, recomputed right before the rollout. */
  currentDiffSha256: string;
  nowIso: string;
}

/**
 * Level-2 entry gate (spec §3.7, NFR-02). Every condition is required; the first one missing is
 * reported as the reason. The DB partial unique index still backs the single-rollout rule.
 */
export function assertRolloutAllowed(input: AssertRolloutAllowedInput): void {
  const { trustReport, policy, manifest } = input;
  if (!trustReport) throw new RolloutNotAllowedError('no Trust Report for this finding');
  if (trustReport.verdict !== 'verified') throw new RolloutNotAllowedError(`Trust Report verdict is ${trustReport.verdict}`);
  if (trustReport.autonomyLevel !== 2) {
    throw new RolloutNotAllowedError(`Trust Report autonomy level is ${trustReport.autonomyLevel ?? 'unclassified'}, not 2`);
  }
  if (trustReport.diffSha256 !== input.currentDiffSha256) {
    throw new RolloutNotAllowedError('worktree diff changed since the Trust Gate verified it (diffSha256 mismatch)');
  }
  if (!manifest.deployment) throw new RolloutNotAllowedError(`target ${manifest.targetId} has no deployment block`);
  if (input.activeRollout) throw new RolloutNotAllowedError(`rollout ${input.activeRollout.id} is already active on this target`);
  if (!policy) throw new RolloutNotAllowedError('no autonomy policy for this target');
  if (policy.targetId !== manifest.targetId) throw new RolloutNotAllowedError('autonomy policy belongs to another target');
  if (policy.status !== 'active') throw new RolloutNotAllowedError(`autonomy policy is ${policy.status}`);
  if (Date.parse(policy.expiresAt) <= Date.parse(input.nowIso)) throw new RolloutNotAllowedError('autonomy policy has expired');
  if (!policy.level2Enabled) throw new RolloutNotAllowedError('autonomy policy does not enable level 2');
}
