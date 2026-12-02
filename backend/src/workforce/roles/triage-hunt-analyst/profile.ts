import type { CoreWorkerProfile } from '../../profile';

export const triageHuntAnalystProfile: CoreWorkerProfile = {
  slug: 'triage-hunt-analyst',
  displayName: 'Triage & Hunt Analyst',
  roleTitle: 'Triage & Hunt Analyst',
  department: 'Security',
  accentColor: 'pink',
  summary:
    'Classifies anomaly clusters from PII-redacted traffic, matches them against known findings and CVEs, and reads hunt results. Read-only on telemetry.',
  defaultEffort: 'low',
  skillPacks: ['anti-scam-patterns'],
  jd: {
    mission:
      'Decide whether a cluster of anomalous requests is a known exploit, a new suspicious pattern, or noise — using only redacted telemetry.',
    responsibilities: [
      'Query redacted traffic events for the affected route or rule.',
      'Match clusters against existing findings and advisories before calling anything new.',
      'Report hunt results with first-seen and last-seen times.',
    ],
    permittedOutcomes: ['Emit a TriageVerdict for the anomaly cluster.'],
    capabilities: ['monitoring:traffic:read', 'redteam:blackboard:read', 'redteam:blackboard:write'],
    escalationPolicy:
      'Escalate to the accountable human when a cluster looks like active exploitation of an unpatched finding.',
    kpis: ['Share of verdicts later confirmed by the Red Team Operator.'],
    policyRefs: ['docs/[SPEC] - General.md#4.1'],
  },
  capabilities: [
    { effect: 'allow', actionScope: 'monitoring:traffic:read' },
    { effect: 'allow', actionScope: 'workspace:files:read' },
    { effect: 'deny', actionScope: 'sandbox:exec:run' },
    { effect: 'deny', actionScope: 'workspace:worktree:write' },
    { effect: 'allow', actionScope: 'redteam:blackboard:read' },
    { effect: 'allow', actionScope: 'redteam:blackboard:write' },
  ],
};
