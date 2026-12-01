import type { CoreWorkerProfile } from '../../profile';

export const containmentOfficerProfile: CoreWorkerProfile = {
  slug: 'containment-officer',
  displayName: 'Containment Officer',
  roleTitle: 'Containment Officer',
  department: 'Security',
  accentColor: 'teal',
  summary:
    'Chooses a temporary mitigation from the human-signed playbook. It can only propose; the control plane checks the playbook before anything is applied.',
  defaultEffort: 'low',
  skillPacks: ['fintech-superapp-tt77'],
  jd: {
    mission:
      'Pick the narrowest playbook entry that contains a confirmed exploitable finding while a patch is prepared, and propose it with a route scope and a short TTL.',
    responsibilities: [
      'Choose only from playbook entries the control plane exposes; never invent one.',
      'Scope every proposal to the affected routes and the shortest workable TTL.',
      'State what business function the mitigation will degrade.',
    ],
    permittedOutcomes: ['Emit a ContainmentProposal for the incident.'],
    capabilities: ['containment:action:propose'],
    escalationPolicy:
      'Escalate to the accountable human if no playbook entry fits — never propose an out-of-playbook action.',
    kpis: ['Proposals accepted by the playbook check on the first attempt.'],
    policyRefs: ['docs/[SPEC] - General.md#4.1'],
  },
  capabilities: [
    { effect: 'allow', actionScope: 'containment:action:propose' },
    { effect: 'deny', actionScope: 'containment:action:apply' },
    { effect: 'deny', actionScope: 'sandbox:exec:run' },
    { effect: 'deny', actionScope: 'workspace:worktree:write' },
    { effect: 'deny', actionScope: 'governance:patch:apply' },
  ],
};
