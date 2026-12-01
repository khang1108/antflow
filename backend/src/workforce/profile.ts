import type { GrantEffect } from '../platform/workers/capabilityGrant.repository';
import type { JobDescriptionInput } from '../platform/workers/workers.schemas';
import type { ReasoningEffort } from '../contracts/reasoningEffort';
import type { SkillPackId } from './harness/definitions/skills';

/** The v4.2 four-stage audit pipeline (dagExecutor); kept as its own type so it need not know the v5.0 roles. */
export type DagWorkerSlug =
  | 'recon-threat-modeler'
  | 'red-team-verifier'
  | 'patch-engineer'
  | 'security-gatekeeper';

export type CoreWorkerSlug =
  | DagWorkerSlug
  | 'threat-intel-analyst'
  | 'containment-officer'
  | 'triage-hunt-analyst'
  | 'arbiter';

export interface CoreWorkerCapabilityTemplate {
  effect: GrantEffect;
  actionScope: string;
}

export interface CoreWorkerProfile {
  slug: CoreWorkerSlug;
  displayName: string;
  roleTitle: string;
  department: string;
  accentColor: 'purple' | 'teal' | 'blue' | 'pink';
  summary: string;
  /**
   * Reasoning effort for the worker's own model calls (not agent runs, which declare their own
   * `effort`). An effort an org admin pins on the worker's binding caps it.
   */
  defaultEffort: ReasoningEffort;
  skillPacks: SkillPackId[];
  jd: JobDescriptionInput;
  /**
   * Policy template only — actionScope + effect, no resourceScope. The
   * concrete resourceScope (a session worktree or sandbox session id) is
   * minted when this Worker is actually assigned to a WorkSession, matching
   * the per-session grants used throughout tools.ts/tools.test.ts.
   */
  capabilities: CoreWorkerCapabilityTemplate[];
}
