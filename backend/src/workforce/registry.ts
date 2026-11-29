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
 * The Built-in Core Workers. The first four are the v4.2 audit pipeline
 * (docs/momo_shieldops_spec.md §3.1.1): Recon -> Red-Team Verifier -> Patch
 * Engineer -> Security Gatekeeper. The last four complete the v5.0 six-role
 * response team (§4.1): Threat Intel Analyst, Containment Officer, Triage &
 * Hunt Analyst and Arbiter. `red-team-verifier` / `patch-engineer` keep their
 * slugs (stored worker identity) but are presented as Red Team Operator /
 * Blue Team Engineer.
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
