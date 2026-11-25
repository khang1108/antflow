export type WorkerModelTier = 'fast' | 'strong';

export interface ShowcaseWorker {
  slug: string;
  roleTitle: string;
  hex: string;
  secondaryHex: string;
  roleTag: string;
  tier: WorkerModelTier;
  deskId: string;
  iamScope: string;
  superpower: string;
  foilGradient: string;
}

export const SHOWCASE_WORKERS: readonly ShowcaseWorker[] = [
  {
    slug: 'threat-intel-analyst',
    roleTitle: 'Threat Intel Analyst',
    hex: '#38bdf8',
    secondaryHex: '#22d3ee',
    roleTag: 'INTEL',
    tier: 'fast',
    deskId: 'desk-a-01',
    iamScope: 'intel:advisory:read · no sandbox/SCM',
    superpower: 'Normalizes CVE/GHSA advisories into verified symbol digests before execution.',
    foilGradient:
      'linear-gradient(125deg, rgba(56,189,248,0.28) 0%, rgba(34,211,238,0.12) 45%, rgba(168,85,247,0.24) 100%)',
  },
  {
    slug: 'triage-hunt-analyst',
    roleTitle: 'Triage & Hunt Analyst',
    hex: '#f472b6',
    secondaryHex: '#ec4899',
    roleTag: 'HUNT',
    tier: 'fast',
    deskId: 'desk-a-02',
    iamScope: 'monitoring:traffic:read · PII-redacted',
    superpower: 'Clusters redacted telemetry anomalies and matches live probes to known findings.',
    foilGradient:
      'linear-gradient(125deg, rgba(244,114,182,0.28) 0%, rgba(236,72,153,0.12) 45%, rgba(251,146,60,0.24) 100%)',
  },
  {
    slug: 'recon-threat-modeler',
    roleTitle: 'Recon & Threat Modeler',
    hex: '#22d3ee',
    secondaryHex: '#818cf8',
    roleTag: 'GRAPHIFY',
    tier: 'fast',
    deskId: 'desk-a-03',
    iamScope: 'workspace:files:read · 0 LLM AST',
    superpower: 'Walks Security Graphify ENTRY→GUARD→SINK maps and prunes guarded decoys.',
    foilGradient:
      'linear-gradient(125deg, rgba(34,211,238,0.3) 0%, rgba(129,140,248,0.14) 50%, rgba(52,211,153,0.24) 100%)',
  },
  {
    slug: 'red-team-verifier',
    roleTitle: 'Red Team Operator',
    hex: '#fb7185',
    secondaryHex: '#fb923c',
    roleTag: 'RED TEAM',
    tier: 'strong',
    deskId: 'desk-b-01',
    iamScope: 'sandbox:exec:run · worktree write denied',
    superpower: 'Boots full apps in --network=none Docker to prove exploits and freeze checks.',
    foilGradient:
      'linear-gradient(125deg, rgba(251,113,133,0.32) 0%, rgba(251,146,60,0.16) 48%, rgba(236,72,153,0.28) 100%)',
  },
  {
    slug: 'patch-engineer',
    roleTitle: 'Blue Team Engineer',
    hex: '#34d399',
    secondaryHex: '#22d3ee',
    roleTag: 'BLUE TEAM',
    tier: 'strong',
    deskId: 'desk-b-02',
    iamScope: 'worktree:write · 1 finding = 1 branch',
    superpower: 'Crafts minimal root-cause patches plus new regression tests in isolated worktrees.',
    foilGradient:
      'linear-gradient(125deg, rgba(52,211,153,0.3) 0%, rgba(34,211,238,0.14) 50%, rgba(56,189,248,0.24) 100%)',
  },
  {
    slug: 'containment-officer',
    roleTitle: 'Containment Officer',
    hex: '#fbbf24',
    secondaryHex: '#f97316',
    roleTag: 'SHIELD',
    tier: 'fast',
    deskId: 'desk-b-03',
    iamScope: 'containment:propose · human-signed only',
    superpower: 'Selects surgical Shield Gateway :4330 playbook rules with strict route TTLs.',
    foilGradient:
      'linear-gradient(125deg, rgba(251,191,36,0.28) 0%, rgba(249,115,22,0.14) 50%, rgba(251,113,133,0.22) 100%)',
  },
  {
    slug: 'arbiter',
    roleTitle: 'Arbiter',
    hex: '#a855f7',
    secondaryHex: '#ec4899',
    roleTag: 'JUDGE',
    tier: 'fast',
    deskId: 'desk-a-04',
    iamScope: 'sandbox:exec:run · held-out evaluator',
    superpower: 'Scores Red variants and Blue patches deterministically against frozen checks.',
    foilGradient:
      'linear-gradient(125deg, rgba(168,85,247,0.3) 0%, rgba(236,72,153,0.14) 50%, rgba(56,189,248,0.24) 100%)',
  },
  {
    slug: 'security-gatekeeper',
    roleTitle: 'Security Gatekeeper',
    hex: '#fb923c',
    secondaryHex: '#34d399',
    roleTag: 'GATE G1-G7',
    tier: 'fast',
    deskId: 'desk-a-05',
    iamScope: 'approval:request · require_approval patch',
    superpower: 'Enforces the 7-gate fail-closed Trust Gate and binds SHA256 Draft PR sign-offs.',
    foilGradient:
      'linear-gradient(125deg, rgba(251,146,60,0.3) 0%, rgba(52,211,153,0.14) 50%, rgba(168,85,247,0.24) 100%)',
  },
];

export type SimulationPhase = 'normal' | 'attacking' | 'contained';

export interface FleetSimScenario {
  id: 'saga-race' | 'miniapp-cmrf' | 'webhook-ssrf';
  title: string;
  shortLabel: string;
  cwe: string;
  sourceRepo: 'superapp-mini-gateway';
  targetRepo: 'finledger-pay' | 'docflow-vault-py';
  protocol: string;
  entryRoute: string;
  sinkSymbol: string;
  decoyGuard: string;
  decoyRoute: string;
  worktreeBranch: string;
  containmentRule: string;
  accentHex: string;
  summary: string;
}

export const FLEET_SIM_SCENARIOS: readonly FleetSimScenario[] = [
  {
    id: 'saga-race',
    title: 'Saga Transfer Race',
    shortLabel: 'Saga Race · CWE-362',
    cwe: 'CWE-362',
    sourceRepo: 'superapp-mini-gateway',
    targetRepo: 'finledger-pay',
    protocol: 'HTTP + Kafka',
    entryRoute: 'POST /v1/mini/transfer',
    sinkSymbol: 'SINK_LEDGER: debitWallet()',
    decoyGuard: 'GUARDED_BY(requireOrgScope)',
    decoyRoute: 'POST /v1/internal/reconcile',
    worktreeBranch: 'antflow/fix-9a2f-V1',
    containmentRule: 'block_signature: transfer_race',
    accentHex: '#fb923c',
    summary:
      'Concurrent HTTP + Kafka saga replay double-debits wallet balance across gateway and ledger.',
  },
  {
    id: 'miniapp-cmrf',
    title: 'Cross-MiniApp CMRF Hijack',
    shortLabel: 'MiniApp CMRF · Hijack',
    cwe: 'CWE-601 / CMRF',
    sourceRepo: 'superapp-mini-gateway',
    targetRepo: 'finledger-pay',
    protocol: 'OAuth Callback + HTTP',
    entryRoute: 'GET /oauth/miniapp/callback',
    sinkSymbol: 'SINK_TOKEN: issueSessionToken()',
    decoyGuard: 'GUARDED_BY(verifySignedState)',
    decoyRoute: 'GET /oauth/partner/strict-callback',
    worktreeBranch: 'antflow/fix-4c1b-V2',
    containmentRule: 'block_signature: callback_redirect',
    accentHex: '#ec4899',
    summary:
      'Unvalidated 302 callback redirect leaks mini-app OAuth grant across superapp-mini-gateway into finledger-pay.',
  },
  {
    id: 'webhook-ssrf',
    title: 'Chained SSRF / Zip-Slip',
    shortLabel: 'Chained SSRF · Zip-Slip',
    cwe: 'CWE-918 / CWE-22',
    sourceRepo: 'superapp-mini-gateway',
    targetRepo: 'docflow-vault-py',
    protocol: 'HTTP + gRPC',
    entryRoute: 'POST /v1/webhooks/fetch-archive',
    sinkSymbol: 'SINK_FS: extractBundleZip()',
    decoyGuard: 'GUARDED_BY(allowlistHost)',
    decoyRoute: 'POST /v1/docs/verified-mirror',
    worktreeBranch: 'antflow/fix-7e09-V3',
    containmentRule: 'block_signature: metadata_ssrf',
    accentHex: '#22d3ee',
    summary:
      'Gateway webhook relay hits Python FastAPI gRPC fetcher, chaining metadata SSRF into Zip-Slip archive write.',
  },
];

export interface SimulationSnapshot {
  scenarioId: FleetSimScenario['id'];
  phase: SimulationPhase;
  attackPassPct: number;
  legitBlocked: number;
  shieldActive: boolean;
  decoyPruned: boolean;
  oracleState: string;
  statusText: string;
  worktreeStatus: string;
  legitRpsLabel: string;
}

const DEFAULT_SCENARIO: FleetSimScenario = {
  id: 'saga-race',
  title: 'Saga Transfer Race',
  shortLabel: 'Saga Race · CWE-362',
  cwe: 'CWE-362',
  sourceRepo: 'superapp-mini-gateway',
  targetRepo: 'finledger-pay',
  protocol: 'HTTP + Kafka',
  entryRoute: 'POST /v1/mini/transfer',
  sinkSymbol: 'SINK_LEDGER: debitWallet()',
  decoyGuard: 'GUARDED_BY(requireOrgScope)',
  decoyRoute: 'POST /v1/internal/reconcile',
  worktreeBranch: 'antflow/fix-9a2f-V1',
  containmentRule: 'block_signature: transfer_race',
  accentHex: '#fb923c',
  summary:
    'Concurrent HTTP + Kafka saga replay double-debits wallet balance across gateway and ledger.',
};

export function computeSimulationSnapshot(
  scenarioId: string,
  phase: SimulationPhase,
): SimulationSnapshot {
  const scenario =
    FLEET_SIM_SCENARIOS.find((item) => item.id === scenarioId) ??
    FLEET_SIM_SCENARIOS[0] ??
    DEFAULT_SCENARIO;

  if (phase === 'normal') {
    return {
      scenarioId: scenario.id,
      phase,
      attackPassPct: 0,
      legitBlocked: 0,
      shieldActive: false,
      decoyPruned: true,
      oracleState: 'MONITORING',
      statusText: `40 rps legit · 0% error · ${scenario.decoyGuard} pruned`,
      worktreeStatus: `Standby · ${scenario.worktreeBranch}`,
      legitRpsLabel: '40 rps legit · 0% error',
    };
  }

  if (phase === 'attacking') {
    return {
      scenarioId: scenario.id,
      phase,
      attackPassPct: 100,
      legitBlocked: 0,
      shieldActive: false,
      decoyPruned: true,
      oracleState: 'RED · EXPLOIT PROVEN IN SANDBOX',
      statusText: `EXPLOIT PROVEN IN SANDBOX · ${scenario.sourceRepo} -> ${scenario.targetRepo}`,
      worktreeStatus: `Patching in ${scenario.worktreeBranch}...`,
      legitRpsLabel: '40 rps legit · Attack surge active',
    };
  }

  return {
    scenarioId: scenario.id,
    phase,
    attackPassPct: 0,
    legitBlocked: 0,
    shieldActive: true,
    decoyPruned: true,
    oracleState: 'GREEN · G1–G7 VERIFIED',
    statusText: `Shield :4330 armed (${scenario.containmentRule}) · Attack Pass: 100% -> 0%`,
    worktreeStatus: `${scenario.worktreeBranch} · G1–G7 VERIFIED`,
    legitRpsLabel: '40 rps legit · 0 blocked',
  };
}

export interface ArchitecturePillar {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  metric: string;
  accentHex: string;
  glowRgba: string;
}

export const ARCHITECTURE_PILLARS: readonly ArchitecturePillar[] = [
  {
    id: 'security-graphify',
    eyebrow: 'AST + Fleet Graph',
    title: 'Security Graphify AST',
    description:
      'Parses TypeScript Compiler API & Python AST into ENTRY_*, GUARDED_BY, and cross-repo SINK_* paths.',
    metric: '0 LLM tokens',
    accentHex: '#22d3ee',
    glowRgba: 'rgba(34, 211, 238, 0.16)',
  },
  {
    id: 'hardened-docker',
    eyebrow: 'Ephemeral Sandbox',
    title: 'Hardened --network=none Docker',
    description:
      'Boots real targets with --cap-drop=ALL, read-only rootfs, and synthetic .env.sandbox secrets.',
    metric: '<= 20s · ro rootfs',
    accentHex: '#fb7185',
    glowRgba: 'rgba(251, 113, 133, 0.16)',
  },
  {
    id: 'per-finding-worktree',
    eyebrow: 'Isolated Remediation',
    title: 'Per-Finding Worktree',
    description:
      'Every confirmed bug gets its own antflow/fix-<session>-<finding> branch and regression test.',
    metric: '1 Finding = 1 Draft PR',
    accentHex: '#34d399',
    glowRgba: 'rgba(52, 211, 153, 0.16)',
  },
  {
    id: 'shield-gateway',
    eyebrow: 'Runtime Containment',
    title: 'Shield Gateway :4330',
    description:
      'Arms human-approved block_signature rules with PII-masked telemetry and zero legit traffic loss.',
    metric: '0 legit blocked',
    accentHex: '#fbbf24',
    glowRgba: 'rgba(251, 191, 36, 0.16)',
  },
  {
    id: 'seven-gate-oracle',
    eyebrow: 'Anti-Reward-Hacking',
    title: '7-Gate Fail-Closed Oracle',
    description:
      'Scores frozen impact checks, hidden held-out variants, diff scope, and untouched target tests.',
    metric: 'G1–G7 fail-closed',
    accentHex: '#a855f7',
    glowRgba: 'rgba(168, 85, 247, 0.16)',
  },
  {
    id: 'sha256-approval',
    eyebrow: 'Audit & Compliance',
    title: 'SHA256 Approval & TT-77',
    description:
      'Single-use sign-off bound to SHA256(session:finding:diffSha256) with NHNN TT-77 / TT-50 packs.',
    metric: 'TT-77 / TT-50 ready',
    accentHex: '#fb923c',
    glowRgba: 'rgba(251, 146, 60, 0.16)',
  },
];
