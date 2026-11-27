export interface PipelineLogLine {
  time: string;
  tag: 'INTAKE' | 'GRAPH' | 'RED' | 'BLUE' | 'SHIELD' | 'GATE' | 'PR';
  message: string;
}

export type PipelineTelemetryTone =
  | 'default'
  | 'orange'
  | 'emerald'
  | 'amber'
  | 'cyan'
  | 'rose';

export type BattleShieldState =
  | 'standby'
  | 'scanning'
  | 'attacking'
  | 'deflecting'
  | 'verified';

export interface PipelineStage {
  id: string;
  code: string;
  title: string;
  shortTitle: string;
  ownerRole: string;
  tier: 'fast' | 'strong';
  sandbox: string;
  verdict: string;
  summary: string;
  inputArtifact: string;
  outputArtifact: string;
  accentHex: string;
  secondaryHex: string;
  activeNodeIndex: number;
  shieldState: BattleShieldState;
  logs: PipelineLogLine[];
  telemetry: {
    label: string;
    value: string;
    tone?: PipelineTelemetryTone;
  }[];
}

export const PIPELINE_STAGES: PipelineStage[] = [
  {
    id: 'signals',
    code: 'SIG',
    title: 'Signal Intake & Correlation',
    shortTitle: 'Signal Intake',
    ownerRole: 'Threat Intel & Triage',
    tier: 'fast',
    sandbox: 'Read-only manifest',
    verdict: 'SIGNALS_CORRELATED',
    summary:
      'Correlates OSV/CVE advisories, scheduled or diff-scoped audits, and live Shield Gateway :4330 traffic clusters.',
    inputArtifact: 'GHSA-49q2-7m8x + :4330 cluster',
    outputArtifact: 'WorkSession + antflow.target.json',
    accentHex: '#22d3ee',
    secondaryHex: '#06b6d4',
    activeNodeIndex: 0,
    shieldState: 'standby',
    logs: [
      {
        time: '00:00.12',
        tag: 'INTAKE',
        message: 'CVE/OSV matched GHSA-49q2-7m8x -> bound finledger-pay (antflow.target.json)',
      },
      {
        time: '00:00.28',
        tag: 'INTAKE',
        message: 'Audit diff queued + Shield :4330 traffic cluster (14 concurrent /v1/transfers)',
      },
      {
        time: '00:00.46',
        tag: 'INTAKE',
        message: 'WorkSession armed | Default-deny IAM | .env.sandbox dummy secrets loaded',
      },
    ],
    telemetry: [
      { label: 'Signal Sources', value: 'CVE, Audit, Traffic', tone: 'cyan' },
      { label: 'Audit Scope', value: 'full_service (TT-77)', tone: 'orange' },
      { label: 'Secrets', value: '.env.sandbox (dummy)', tone: 'emerald' },
    ],
  },
  {
    id: 'graphify',
    code: 'AST',
    title: 'Native Security Graphify',
    shortTitle: 'Security Graphify',
    ownerRole: 'Recon & Threat Modeler',
    tier: 'fast',
    sandbox: '0 LLM tokens',
    verdict: 'CODE_GRAPH_BUILT',
    summary:
      'Native TS/Python AST and FleetKnowledgeGraph map ENTRY_*, GUARDED_BY, and SINK_* paths at zero LLM cost.',
    inputArtifact: 'finledger-pay + fleet repo AST',
    outputArtifact: 'ThreatModelArtifact (3 paths)',
    accentHex: '#38bdf8',
    secondaryHex: '#0ea5e9',
    activeNodeIndex: 1,
    shieldState: 'scanning',
    logs: [
      {
        time: '00:01.04',
        tag: 'GRAPH',
        message: '142 AST nodes | 18 ENTRY_HTTP | 9 SINK_LEDGER | FleetKnowledgeGraph stitched',
      },
      {
        time: '00:01.28',
        tag: 'GRAPH',
        message: 'Pruned 2 false-positive decoys via GUARDED_BY(requireOrgScope)',
      },
      {
        time: '00:01.47',
        tag: 'GRAPH',
        message: 'Flagged sharedStateContention on /v1/transfers saga debit path',
      },
    ],
    telemetry: [
      { label: 'Reachable', value: '3 paths, 2 pruned', tone: 'cyan' },
      { label: 'Engine', value: 'TS / Python AST', tone: 'default' },
      { label: 'LLM Cost', value: '$0.00 (0 tokens)', tone: 'emerald' },
    ],
  },
  {
    id: 'red-exploit',
    code: 'RED',
    title: 'Isolated Docker Exploit Proof',
    shortTitle: 'Red Exploit',
    ownerRole: 'Red Team Operator',
    tier: 'strong',
    sandbox: '--network=none',
    verdict: 'CONFIRMED_EXPLOITABLE',
    summary:
      'Executes full-app PoCs inside hardened --network=none Docker to prove exploitability before any code edit.',
    inputArtifact: 'ThreatModelArtifact + HEAD image',
    outputArtifact: 'Confirmed PoC trace (RED)',
    accentHex: '#fb7185',
    secondaryHex: '#f43f5e',
    activeNodeIndex: 3,
    shieldState: 'attacking',
    logs: [
      {
        time: '00:03.90',
        tag: 'RED',
        message: 'Launched antflow-sandbox:latest (--network=none --cap-drop=ALL --read-only)',
      },
      {
        time: '00:04.42',
        tag: 'RED',
        message: 'Replayed 2x concurrent saga transfer payload against HEAD',
      },
      {
        time: '00:04.88',
        tag: 'RED',
        message: 'CONFIRMED_EXPLOITABLE (RED): 2/2 double-debit race succeeded',
      },
    ],
    telemetry: [
      { label: 'Isolation', value: '--network=none, ro', tone: 'rose' },
      { label: 'Oracle State', value: 'RED (HEAD proven)', tone: 'rose' },
      { label: 'Container Cap', value: '<= 20s, uid 65534', tone: 'default' },
    ],
  },
  {
    id: 'shield-blue',
    code: 'BLU',
    title: 'Shield :4330 & Worktree Patch',
    shortTitle: 'Shield & Patch',
    ownerRole: 'Containment & Blue Engineer',
    tier: 'strong',
    sandbox: 'Worktree + :4330',
    verdict: 'RED -> GREEN',
    summary:
      'Arms human-approved Shield :4330 containment (0% attack leak) while Blue patches an isolated per-finding worktree.',
    inputArtifact: 'Confirmed PoC + isolated worktree',
    outputArtifact: 'diffSha256 + 42/42 tests PASS',
    accentHex: '#34d399',
    secondaryHex: '#2dd4bf',
    activeNodeIndex: 2,
    shieldState: 'deflecting',
    logs: [
      {
        time: '00:06.15',
        tag: 'SHIELD',
        message: 'Human-approved Shield :4330 block_signature armed -> Attack leak 100% -> 0%',
      },
      {
        time: '00:08.22',
        tag: 'BLUE',
        message: 'Worktree antflow/fix-9a2f-V1: atomic ledger lock + idempotency guard',
      },
      {
        time: '00:10.05',
        tag: 'BLUE',
        message: 'Dual Oracle GREEN | 42/42 target tests PASS | 0 test files edited',
      },
    ],
    telemetry: [
      { label: 'Shield :4330', value: '0% Attack Leak', tone: 'emerald' },
      { label: 'Dual Oracle', value: 'RED -> GREEN', tone: 'emerald' },
      { label: 'Test Guard', value: '0 test files edited', tone: 'orange' },
    ],
  },
  {
    id: 'trust-pr',
    code: 'PR',
    title: '7-Gate Trust & Draft PR',
    shortTitle: '7-Gate & Draft PR',
    ownerRole: 'Gatekeeper & Arbiter',
    tier: 'fast',
    sandbox: 'Fail-closed G1-G7',
    verdict: 'DRAFT_PR_OPENED',
    summary:
      'Enforces G1-G7 against hidden held-out variants; single-use SHA256 human sign-off opens one Draft PR per finding.',
    inputArtifact: 'Patched worktree + held-out suite',
    outputArtifact: 'Draft PR #148 + TT-77 pack',
    accentHex: '#fb923c',
    secondaryHex: '#f97316',
    activeNodeIndex: 5,
    shieldState: 'verified',
    logs: [
      {
        time: '00:11.40',
        tag: 'GATE',
        message: 'G1-G7 PASS | 4/4 held-out variants blocked (hidden from Blue) | diffSha256 ok',
      },
      {
        time: '00:13.85',
        tag: 'PR',
        message: 'Human signed SHA256(github_draft_pr:9a2f:V1:d8e1...) -> single-use consumed',
      },
      {
        time: '00:15.10',
        tag: 'PR',
        message: 'Opened Draft PR #148 (1 Finding = 1 PR) + TT-77 / TT-50 audit pack',
      },
    ],
    telemetry: [
      { label: 'Trust Gates', value: '7 / 7 Passed (G1-G7)', tone: 'emerald' },
      { label: 'Isolation', value: '1 Finding = 1 PR', tone: 'orange' },
      { label: 'Compliance', value: 'TT-77 / TT-50 ready', tone: 'amber' },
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
  category: string;
  title: string;
  description: string;
  meta: string;
}

export const CORE_CAPABILITIES: CapabilityItem[] = [
  {
    category: 'AST Graph',
    title: 'Security Graphify',
    description: 'Maps ENTRY_*, GUARDED_BY, and SINK_* paths before any LLM call.',
    meta: '0 LLM tokens',
  },
  {
    category: 'Sandbox',
    title: 'Hardened Docker',
    description: 'Runs PoCs with --network=none, --cap-drop=ALL, and read-only rootfs.',
    meta: '<= 20s timeout',
  },
  {
    category: 'Worktrees',
    title: '1 Finding = 1 PR',
    description: 'Each confirmed bug gets an isolated git worktree and Draft PR.',
    meta: 'Never bundled',
  },
  {
    category: 'Governance',
    title: 'Action-Bound Approval',
    description: 'Single-use sign-off bound to SHA256(session:finding:diffSha256).',
    meta: 'Default-deny IAM',
  },
  {
    category: 'Boundary',
    title: 'Secret-Blind Runtime',
    description: 'Scrubs child envs and redacts outputs; .env.sandbox is synthetic.',
    meta: 'Zero PATs in browser',
  },
  {
    category: 'Compliance',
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
  { name: 'Trust Gatekeeper', tier: 'fast', focus: 'Enforces G1-G7 gates' },
  { name: 'Approval Coordinator', tier: 'fast', focus: 'Binds SHA256 sign-off' },
  { name: 'PR Publisher', tier: 'fast', focus: 'Opens 1 Draft PR / finding' },
];
