import type { CoreWorkerProfile } from '../../profile';

export const threatIntelAnalystProfile: CoreWorkerProfile = {
  slug: 'threat-intel-analyst',
  displayName: 'Threat Intel Analyst',
  roleTitle: 'Threat Intel Analyst',
  department: 'Security',
  accentColor: 'blue',
  summary:
    'Normalizes a stored security advisory into a verified AdvisoryDigest (package, ranges, vulnerable symbols, class, severity). Read-only on stored advisories — no network, sandbox, worktree or SCM access.',
  defaultEffort: 'low',
  skillPacks: ['owasp-deep'],
  jd: {
    mission:
      'Turn one stored advisory into a precise AdvisoryDigest. Deterministic fields come from the advisory itself; propose vulnerable symbols and the vulnerability class only from what the advisory text supports.',
    responsibilities: [
      'Read the stored advisory through the control plane; never fetch anything from the network.',
      'Propose vulnerable symbols and a vulnerability class; the control plane verifies symbols against the installed package.',
      'Write a one-paragraph summary that states only what the advisory says.',
    ],
    permittedOutcomes: ['Emit an AdvisoryDigest for the advisory.'],
    capabilities: ['intel:advisory:read', 'redteam:blackboard:read', 'redteam:blackboard:write'],
    escalationPolicy:
      'Escalate to the accountable human if the advisory is ambiguous about the affected package or ranges — do not guess.',
    kpis: ['Share of proposed symbols that the static verifier confirms in the installed package.'],
    policyRefs: ['docs/[SPEC] - General.md#4.1'],
  },
  capabilities: [
    { effect: 'allow', actionScope: 'intel:advisory:read' },
    { effect: 'deny', actionScope: 'sandbox:exec:run' },
    { effect: 'deny', actionScope: 'workspace:worktree:write' },
    { effect: 'allow', actionScope: 'redteam:blackboard:read' },
    { effect: 'allow', actionScope: 'redteam:blackboard:write' },
  ],
};
