/** Anchor id of a workstation desk in the floor plan (`desk-a-01`..`desk-b-05`). */
export type DeskId = string;

/**
 * The response team is a fixed roster, so every agent owns one fixed desk.
 * Keys are the backend core worker slugs (`CORE_WORKER_PROFILES`).
 * Pod A holds the detect / analyse roles, Pod B the verify / respond roles.
 */
export const DESK_BY_SLUG: Record<string, DeskId> = {
  'threat-intel-analyst': 'desk-a-01',
  'triage-hunt-analyst': 'desk-a-02',
  'recon-threat-modeler': 'desk-a-03',
  arbiter: 'desk-a-04',
  'security-gatekeeper': 'desk-a-05',
  'red-team-verifier': 'desk-b-01',
  'patch-engineer': 'desk-b-02',
  'containment-officer': 'desk-b-03',
};

/**
 * The frontend worker record carries the backend `roleTitle` (as `role`) but not the slug.
 * Role titles are unique across the core profiles, so they identify the slug.
 * Mirrors `CORE_WORKER_PROFILES` in backend security-engine/workforce/workerProfiles.ts.
 */
export const SLUG_BY_ROLE_TITLE: Readonly<Record<string, string>> = {
  'Threat Intel Analyst': 'threat-intel-analyst',
  'Triage & Hunt Analyst': 'triage-hunt-analyst',
  'Recon & Threat Modeler': 'recon-threat-modeler',
  Arbiter: 'arbiter',
  'Security Gatekeeper': 'security-gatekeeper',
  'Red Team Operator': 'red-team-verifier',
  'Blue Team Engineer': 'patch-engineer',
  'Containment Officer': 'containment-officer',
};
