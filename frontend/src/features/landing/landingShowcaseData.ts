export type WorkerModelTier = 'fast' | 'strong';

export interface ShowcaseWorker {
  slug: string;
  roleTitle: string;
  roleTag: string;
  pod: string;
  tier: WorkerModelTier;
  deskId: string;
  iamScope: string;
  superpower: string;
  featured: boolean;
}

export const SHOWCASE_WORKERS: readonly ShowcaseWorker[] = [
  {
    slug: 'threat-intel-analyst',
    roleTitle: 'Threat Intel Analyst',
    roleTag: 'Advisory Intake',
    pod: 'Detect Pod A',
    tier: 'fast',
    deskId: 'desk-a-01',
    iamScope: 'intel:advisory:read, no sandbox or SCM write',
    superpower:
      'Normalizes CVE and GHSA advisories into verified symbol digests before execution starts.',
    featured: false,
  },
  {
    slug: 'triage-hunt-analyst',
    roleTitle: 'Triage & Hunt Analyst',
    roleTag: 'Telemetry Hunt',
    pod: 'Detect Pod A',
    tier: 'fast',
    deskId: 'desk-a-02',
    iamScope: 'monitoring:traffic:read, PII-redacted',
    superpower:
      'Clusters redacted gateway anomalies and correlates live probes to confirmed findings.',
    featured: false,
  },
  {
    slug: 'recon-threat-modeler',
    roleTitle: 'Recon & Threat Modeler',
    roleTag: 'Security Graphify',
    pod: 'Detect Pod A',
    tier: 'fast',
    deskId: 'desk-a-03',
    iamScope: 'workspace:files:read, 0 LLM AST pass',
    superpower:
      'Walks Security Graphify entry, guard, and sink paths while pruning guarded decoy routes.',
    featured: true,
  },
  {
    slug: 'red-team-verifier',
    roleTitle: 'Red Team Operator',
    roleTag: 'Exploit Verification',
    pod: 'Verify Pod B',
    tier: 'strong',
    deskId: 'desk-b-01',
    iamScope: 'sandbox:exec:run, worktree write denied',
    superpower:
      'Boots full applications inside network-isolated Docker sandboxes to prove exploits.',
    featured: true,
  },
  {
    slug: 'patch-engineer',
    roleTitle: 'Blue Team Engineer',
    roleTag: 'Worktree Remediation',
    pod: 'Verify Pod B',
    tier: 'strong',
    deskId: 'desk-b-02',
    iamScope: 'worktree:write, 1 finding per branch',
    superpower:
      'Writes minimal root-cause patches and new regression checks inside isolated git worktrees.',
    featured: true,
  },
  {
    slug: 'containment-officer',
    roleTitle: 'Containment Officer',
    roleTag: 'Gateway Shield',
    pod: 'Verify Pod B',
    tier: 'fast',
    deskId: 'desk-b-03',
    iamScope: 'containment:propose, human sign-off required',
    superpower:
      'Selects surgical Shield Gateway :4330 containment rules bounded by strict route TTLs.',
    featured: false,
  },
  {
    slug: 'arbiter',
    roleTitle: 'Arbiter',
    roleTag: 'Held-Out Judge',
    pod: 'Detect Pod A',
    tier: 'fast',
    deskId: 'desk-a-04',
    iamScope: 'sandbox:exec:run, held-out evaluator',
    superpower:
      'Scores Red exploit variants and Blue patches deterministically against frozen checks.',
    featured: false,
  },
  {
    slug: 'security-gatekeeper',
    roleTitle: 'Security Gatekeeper',
    roleTag: 'Trust Gate G1-G7',
    pod: 'Detect Pod A',
    tier: 'fast',
    deskId: 'desk-a-05',
    iamScope: 'approval:request, patch approval ceiling',
    superpower:
      'Enforces the seven-gate fail-closed Trust Gate and binds SHA256 Draft PR sign-offs.',
    featured: false,
  },
];

export type SimulationPhase = 'normal' | 'attacking' | 'contained';

export type FleetTargetRepo = 'finledger-pay' | 'superapp-mini-gateway' | 'docflow-vault-py';

export interface FleetSimScenario {
  id: 'saga-race' | 'miniapp-cmrf' | 'webhook-ssrf';
  focusRepo: FleetTargetRepo;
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
  ruleSnippet: string;
  blastNodes: readonly string[];
  summary: string;
}

export const FLEET_SIM_SCENARIOS: readonly FleetSimScenario[] = [
  {
    id: 'saga-race',
    focusRepo: 'finledger-pay',
    title: 'Saga Transfer Race',
    shortLabel: 'finledger-pay',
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
    ruleSnippet:
      'POST /v1/mini/transfer -> kafka:transfer.saga -> debitWallet()\nshield.arm({ signature: "transfer_race", port: 4330, ttlHours: 24 })',
    blastNodes: ['superapp-mini-gateway', 'Kafka transfer.saga', 'finledger-pay'],
    summary:
      'Concurrent HTTP and Kafka saga replay double-debits wallet balance across gateway and ledger.',
  },
  {
    id: 'miniapp-cmrf',
    focusRepo: 'superapp-mini-gateway',
    title: 'Cross-MiniApp CMRF Hijack',
    shortLabel: 'superapp-mini-gateway',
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
    ruleSnippet:
      'GET /oauth/miniapp/callback?redirect=untrusted -> issueSessionToken()\nshield.arm({ signature: "callback_redirect", port: 4330, ttlHours: 24 })',
    blastNodes: ['superapp-mini-gateway', 'OAuth Callback', 'finledger-pay'],
    summary:
      'Unvalidated 302 callback redirect leaks mini-app OAuth grant across superapp-mini-gateway into finledger-pay.',
  },
  {
    id: 'webhook-ssrf',
    focusRepo: 'docflow-vault-py',
    title: 'Chained SSRF and Zip-Slip',
    shortLabel: 'docflow-vault-py',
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
    ruleSnippet:
      'POST /v1/webhooks/fetch-archive -> grpc.fetch -> extractBundleZip()\nshield.arm({ signature: "metadata_ssrf", port: 4330, ttlHours: 24 })',
    blastNodes: ['superapp-mini-gateway', 'gRPC Fetcher', 'docflow-vault-py'],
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
  focusRepo: 'finledger-pay',
  title: 'Saga Transfer Race',
  shortLabel: 'finledger-pay',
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
  ruleSnippet:
    'POST /v1/mini/transfer -> kafka:transfer.saga -> debitWallet()\nshield.arm({ signature: "transfer_race", port: 4330, ttlHours: 24 })',
  blastNodes: ['superapp-mini-gateway', 'Kafka transfer.saga', 'finledger-pay'],
  summary:
    'Concurrent HTTP and Kafka saga replay double-debits wallet balance across gateway and ledger.',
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
      oracleState: 'Monitoring',
      statusText: `40 rps legit, 0% error, ${scenario.decoyGuard} pruned`,
      worktreeStatus: `Standby on ${scenario.worktreeBranch}`,
      legitRpsLabel: '40 rps legit, 0% error',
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
      oracleState: 'RED: Exploit proven in sandbox',
      statusText: `Exploit proven in sandbox across ${scenario.sourceRepo} to ${scenario.targetRepo}`,
      worktreeStatus: `Patching in ${scenario.worktreeBranch}`,
      legitRpsLabel: '40 rps legit, attack surge active',
    };
  }

  return {
    scenarioId: scenario.id,
    phase,
    attackPassPct: 0,
    legitBlocked: 0,
    shieldActive: true,
    decoyPruned: true,
    oracleState: 'GREEN: G1-G7 verified',
    statusText: `Shield :4330 armed (${scenario.containmentRule}), attack pass dropped 100% to 0%`,
    worktreeStatus: `${scenario.worktreeBranch} verified (G1-G7)`,
    legitRpsLabel: '40 rps legit, 0 blocked',
  };
}
