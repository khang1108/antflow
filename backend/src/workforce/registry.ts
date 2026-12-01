import type { CoreWorkerProfile } from './profile';
import { reconThreatModelerProfile } from './roles/recon-threat-modeler/profile';
import { redTeamVerifierProfile } from './roles/red-team-verifier/profile';
import { patchEngineerProfile } from './roles/patch-engineer/profile';
import { securityGatekeeperProfile } from './roles/security-gatekeeper/profile';
import { threatIntelAnalystProfile } from './roles/threat-intel-analyst/profile';
import { containmentOfficerProfile } from './roles/containment-officer/profile';
import { triageHuntAnalystProfile } from './roles/triage-hunt-analyst/profile';
import { arbiterProfile } from './roles/arbiter/profile';

export type { CoreWorkerCapabilityTemplate, CoreWorkerProfile, CoreWorkerSlug, DagWorkerSlug } from './profile';

/**
 * The 8 core workers of the fixed response team (docs/[SPEC] - General.md §4.1).
 * `red-team-verifier` / `patch-engineer` keep their slugs (stored worker
 * identity) but are presented as Red Team Operator / Blue Team Engineer.
 */
export const CORE_WORKER_PROFILES: readonly CoreWorkerProfile[] = [
  reconThreatModelerProfile,
  redTeamVerifierProfile,
  patchEngineerProfile,
  securityGatekeeperProfile,
  threatIntelAnalystProfile,
  containmentOfficerProfile,
  triageHuntAnalystProfile,
  arbiterProfile,
];
