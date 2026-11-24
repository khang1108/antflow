export interface PipelineLogLine {
  time: string;
  tag: 'INTAKE' | 'GRAPH' | 'RED' | 'BLUE' | 'GATE' | 'PR';
  message: string;
}

export interface PipelineStage {
  id: string;
  step: string;
  title: string;
  shortTitle: string;
  worker: string;
  tier: 'fast' | 'strong';
  sandbox: string;
  verdict: string;
  summary: string;
  logs: PipelineLogLine[];
  telemetry: {
    label: string;
    value: string;
    tone?: 'default' | 'orange' | 'emerald' | 'amber';
  }[];
}

export const PIPELINE_STAGES: PipelineStage[] = [
  {
    id: 'intake',
    step: '01',
    title: 'Advisory Intake',
    shortTitle: 'Intake',
    worker: 'Intake Triage',
    tier: 'fast',
    sandbox: 'Read-only manifest',
    verdict: 'TARGET_BOUND',
    summary: 'Binds CVE/GHSA advisories to antflow.target.json.',
    logs: [
      { time: '00:00.12', tag: 'INTAKE', message: 'Target bound: finledger-pay (antflow.target.json)' },
      { time: '00:00.34', tag: 'INTAKE', message: 'Matched GHSA-49q2-7m8x · Saga Transfer Race' },
      { time: '00:00.51', tag: 'INTAKE', message: 'WorkSession ready · 0 LLM tokens spent' },
    ],
    telemetry: [
      { label: 'Runtime', value: 'Node.js 22 / TS', tone: 'default' },
      { label: 'Scope', value: 'full_service (TT-77)', tone: 'orange' },
      { label: 'Secrets', value: '.env.sandbox (dummy)', tone: 'emerald' },
    ],
  },
  {
    id: 'graphify',
    step: '02',
    title: 'Security Graphify',
    shortTitle: 'Graphify',
    worker: 'Reachability Analyst',
    tier: 'fast',
    sandbox: '0 LLM tokens',
    verdict: 'CODE_GRAPH_BUILT',
    summary: 'Native AST graph maps routes, guards, and sinks.',
    logs: [
      { time: '00:01.04', tag: 'GRAPH', message: '142 AST nodes · 18 ENTRY_HTTP · 9 SINK_LEDGER' },
      { time: '00:01.28', tag: 'GRAPH', message: 'Pruned 2 decoys via GUARDED_BY(requireOrgScope)' },
      { time: '00:01.47', tag: 'GRAPH', message: 'Flagged sharedStateContention on /v1/transfers' },
    ],
    telemetry: [
      { label: 'Reachable', value: '3 paths · 2 pruned', tone: 'orange' },
      { label: 'Engine', value: 'TS / Python AST', tone: 'default' },
      { label: 'LLM Cost', value: '$0.00', tone: 'emerald' },
    ],
  },
  {
    id: 'engagement',
    step: '03',
    title: 'Red↔Blue Engagement',
    shortTitle: 'Red↔Blue',
    worker: 'Red Team + Blue Patcher',
    tier: 'strong',
    sandbox: '--network=none',
    verdict: 'RED → GREEN',
    summary: 'Proves exploitability in Docker; patches in a clean worktree.',
    logs: [
      { time: '00:04.10', tag: 'RED', message: 'PoC run in antflow-sandbox (--network=none)' },
      { time: '00:04.88', tag: 'RED', message: 'CONFIRMED_EXPLOITABLE: 2/2 concurrent race' },
      { time: '00:08.22', tag: 'BLUE', message: 'Worktree antflow/fix-9a2f-V1: added ledger lock' },
      { time: '00:10.05', tag: 'BLUE', message: 'Oracle GREEN · 42/42 target tests PASS' },
    ],
    telemetry: [
      { label: 'Isolation', value: '--network=none · ro', tone: 'emerald' },
      { label: 'Oracle', value: 'RED → GREEN', tone: 'emerald' },
      { label: 'Test Guard', value: '0 test files edited', tone: 'orange' },
    ],
  },
  {
    id: 'trust-gate',
    step: '04',
    title: '7-Gate Trust Gate',
    shortTitle: 'Trust Gate',
    worker: 'Trust Gatekeeper',
    tier: 'fast',
    sandbox: 'Fail-closed G1–G7',
    verdict: 'TRUST_PASS',
    summary: 'Fail-closed checks against held-out variants and diff scope.',
    logs: [
      { time: '00:11.14', tag: 'GATE', message: 'G1–G3 Exploit, patch & suite: PASS' },
      { time: '00:11.62', tag: 'GATE', message: 'G4 Held-out variants: 4/4 blocked' },
      { time: '00:11.95', tag: 'GATE', message: 'G5–G7 Scope, integrity & test guard: PASS' },
    ],
    telemetry: [
      { label: 'Gates', value: '7 / 7 Passed', tone: 'emerald' },
      { label: 'Separation', value: 'Held-out hidden', tone: 'orange' },
      { label: 'Autonomy', value: 'Level 3 Approval', tone: 'amber' },
    ],
  },
  {
    id: 'draft-pr',
    step: '05',
    title: 'Human-Approved Draft PR',
    shortTitle: 'Draft PR',
    worker: 'PR Publisher',
    tier: 'fast',
    sandbox: 'SHA256 bound',
    verdict: 'DRAFT_PR_OPENED',
    summary: 'Single-use human sign-off opens 1 Draft PR per finding.',
    logs: [
      { time: '00:12.30', tag: 'PR', message: 'Bound to SHA256(github_draft_pr:9a2f:V1)' },
      { time: '00:14.02', tag: 'PR', message: 'Human approved · TOCTOU diffSha256 verified' },
      { time: '00:15.44', tag: 'PR', message: 'Opened Draft PR #148 + TT-77 report' },
    ],
    telemetry: [
      { label: 'Isolation', value: '1 Finding = 1 PR', tone: 'orange' },
      { label: 'Merge', value: 'Draft only', tone: 'emerald' },
      { label: 'Audit', value: 'TT-77 / TT-50', tone: 'default' },
    ],
  },
];

export interface TrustGateItem {
  code: string;
  name: string;
  detail: string;
}

export const TRUST_GATES: TrustGateItem[] = [
  { code: 'G1', name: 'Exploit Proven', detail: 'Reproduces on HEAD (RED).' },
  { code: 'G2', name: 'Patch Verified', detail: 'Blocked on worktree (GREEN).' },
  { code: 'G3', name: 'Suite Intact', detail: 'Full testCommand passes.' },
  { code: 'G4', name: 'Held-Out Set', detail: 'Mutated variants blocked.' },
  { code: 'G5', name: 'Diff Scope', detail: 'Authorized files only.' },
  { code: 'G6', name: 'Test Guard', detail: 'Existing tests untouched.' },
  { code: 'G7', name: 'Integrity', detail: 'Verified diffSha256.' },
];

export interface CapabilityItem {
  eyebrow: string;
  title: string;
  description: string;
  meta: string;
}

export const CORE_CAPABILITIES: CapabilityItem[] = [
  {
    eyebrow: 'AST Graph',
    title: 'Security Graphify',
    description: 'Maps ENTRY_*, GUARDED_BY, and SINK_* paths before any LLM call.',
    meta: '0 LLM tokens',
  },
  {
    eyebrow: 'Sandbox',
    title: 'Hardened Docker',
    description: 'Runs PoCs with --network=none, --cap-drop=ALL, and read-only rootfs.',
    meta: '<= 20s timeout',
  },
  {
    eyebrow: 'Worktrees',
    title: '1 Finding = 1 PR',
    description: 'Each confirmed bug gets an isolated git worktree and Draft PR.',
    meta: 'Never bundled',
  },
  {
    eyebrow: 'Governance',
    title: 'Action-Bound Approval',
    description: 'Single-use sign-off bound to SHA256(session:finding:diffSha256).',
    meta: 'Default-deny IAM',
  },
  {
    eyebrow: 'Boundary',
    title: 'Secret-Blind Runtime',
    description: 'Scrubs child envs and redacts outputs; .env.sandbox is synthetic.',
    meta: 'Zero PATs in browser',
  },
  {
    eyebrow: 'Compliance',
    title: 'TT-77 & TT-50 Ready',
    description: 'Immutable event traces, cost telemetry, and exportable audit packs.',
    meta: 'Evidence before KPIs',
  },
];

export interface WorkerRoleItem {
  name: string;
  tier: 'fast' | 'strong';
  focus: string;
}

export const RESPONSE_TEAM: WorkerRoleItem[] = [
  { name: 'Watchdog Monitor', tier: 'fast', focus: 'Tracks CVE/GHSA & drift' },
  { name: 'Intake Triage', tier: 'fast', focus: 'Binds target manifests' },
  { name: 'Reachability Analyst', tier: 'fast', focus: 'Builds AST & prunes decoys' },
  { name: 'Red-Team Exploiter', tier: 'strong', focus: 'Proves PoCs in Docker' },
  { name: 'Blue-Team Patcher', tier: 'strong', focus: 'Patches in isolated worktree' },
  { name: 'Trust Gatekeeper', tier: 'fast', focus: 'Enforces G1–G7 gates' },
  { name: 'Approval Coordinator', tier: 'fast', focus: 'Binds SHA256 sign-off' },
  { name: 'PR Publisher', tier: 'fast', focus: 'Opens 1 Draft PR / finding' },
];
