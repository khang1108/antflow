import type { TargetManifest } from '../security-engine/contracts/types';

export type DeploymentConfig = NonNullable<TargetManifest['deployment']>;

export interface DeploymentTarget {
  orgId: string;
  targetId: string;
  /** Target checkout the stable variant runs from. */
  repoRoot: string;
  deployment: DeploymentConfig;
}

export interface Upstream {
  url: URL;
  containerId: string;
  /** Commit the container serves; null when the checkout has no git HEAD. */
  commitSha: string | null;
}

/**
 * Runs the stable and candidate variants of a target. Implementations never receive secrets and
 * never touch production infrastructure: P3 ships only the local Docker adapter.
 */
export interface DeploymentPort {
  ensureStable(target: DeploymentTarget): Promise<Upstream>;
  /** Refuses unless the worktree HEAD equals `commitSha` and has no tracked modifications. */
  startCandidate(target: DeploymentTarget, worktreePath: string, commitSha: string): Promise<Upstream>;
  stopCandidate(target: Pick<DeploymentTarget, 'orgId' | 'targetId'>): Promise<void>;
  /** PR merged: the running candidate becomes the stable pointer; the old stable stops. No rebuild. */
  promoteCandidate(target: Pick<DeploymentTarget, 'orgId' | 'targetId'>): Promise<Upstream>;
  current(target: Pick<DeploymentTarget, 'orgId' | 'targetId'>): { stable: Upstream | null; candidate: Upstream | null };
  stopAll(): Promise<void>;
}
