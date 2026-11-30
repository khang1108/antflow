import type { CampaignDetailRead, CampaignEntry, CampaignRead, CampaignStatus } from './campaignReadModel';

export const CAMPAIGN_STATES: Record<CampaignStatus, { label: string; tone: 'neutral' | 'active' | 'warning' | 'danger' | 'clean'; explanation: string }> = {
  planning: { label: 'Planning', tone: 'neutral', explanation: 'Planning the investigation.' },
  running: { label: 'Running', tone: 'active', explanation: 'The investigation is in progress.' },
  awaiting_confirmation: { label: 'Awaiting confirmation', tone: 'warning', explanation: 'Candidates are awaiting independent judgment.' },
  closed_confirmed: { label: 'Confirmed findings', tone: 'danger', explanation: 'At least one candidate was confirmed. Remediation continues in Incidents.' },
  closed_clean: { label: 'Clean within tested scope', tone: 'clean', explanation: 'No findings confirmed within the evidenced test scope. This is not a guarantee that the application is secure.' },
  closed_inconclusive: { label: 'Inconclusive', tone: 'warning', explanation: 'No findings confirmed, but testing was incomplete or blocked.' },
  failed: { label: 'Failed', tone: 'danger', explanation: 'The investigation encountered a technical failure; it is not a clean result.' },
  cancelled: { label: 'Cancelled', tone: 'neutral', explanation: 'The investigation was stopped.' },
};
export function isActiveCampaign(campaign: CampaignRead) {
  return ['planning', 'running', 'awaiting_confirmation'].includes(campaign.status);
}

// Static definition ownership from the handoff, not runtime identity or permission evidence.
export const AGENT_CATALOG = [
  { name: 'red-lead', owner: 'Recon & Threat Modeler', task: 'Plan and coordinate the campaign' },
  { name: 'surface-mapper', owner: 'Recon & Threat Modeler', task: 'Map routes, objects and guards' },
  { name: 'threat-modeler', owner: 'Recon & Threat Modeler', task: 'Form code-grounded attack hypotheses' },
  { name: 'invariant-operationalizer', owner: 'Recon & Threat Modeler', task: 'Compose checks for human-declared invariants' },
  { name: 'identity-provisioner', owner: 'Red Team Operator', task: 'Acquire and verify sandbox test identities' },
  { name: 'authz-prober', owner: 'Red Team Operator', task: 'Test cross-principal object access' },
  { name: 'state-race-hunter', owner: 'Red Team Operator', task: 'Test concurrent state-changing flows' },
  { name: 'open-hunter', owner: 'Red Team Operator', task: 'Investigate threat-model hypotheses' },
  { name: 'path-verifier', owner: 'Red Team Operator', task: 'Verify advisory and runtime hypotheses' },
  { name: 'exploit-author', owner: 'Red Team Operator', task: 'Compose a minimal exploit scenario' },
  { name: 'patch-breaker', owner: 'Red Team Operator', task: 'Re-attack proposed fixes' },
  { name: 'variant-adversary', owner: 'Red Team Operator', task: 'Generate isolated held-out variants' },
  { name: 'skill-improver', owner: 'Red Team Operator', task: 'Propose skill improvements for review' },
  { name: 'root-cause-analyst', owner: 'Blue Team Engineer', task: 'Explain the confirmed flaw' },
  { name: 'patch-author', owner: 'Blue Team Engineer', task: 'Patch an isolated finding worktree' },
  { name: 'regression-writer', owner: 'Blue Team Engineer', task: 'Test exploit prevention and normal behavior' },
  { name: 'patch-strategy-improver', owner: 'Blue Team Engineer', task: 'Propose patch-strategy improvements' },
  { name: 'advisory-analyst', owner: 'Threat Intel Analyst', task: 'Assess advisory trigger conditions' },
] as const;
export function agentDefinition(name: string) {
  return AGENT_CATALOG.find((agent) => agent.name === name);
}
export const PLAYBOOK_LABELS: Readonly<Record<string, string>> = {
  'api1-bola': 'Object access control', 'api6-flow-race': 'Concurrent business flows',
  'open-hunt': 'Open-ended hypothesis hunting', 'advisory-verify': 'Advisory verification',
  'hypothesis-verify': 'Runtime hypothesis verification',
};
export const CELL_LABELS = {
  probed_negative: 'Probed negative', candidate_submitted: 'Candidate submitted',
  blocked: 'Blocked', not_applicable: 'Not applicable',
} as const;
export function campaignCoverage(campaign: CampaignRead) {
  const cells = campaign.playbookRuns.flatMap((run) => run.cellResults);
  return {
    generated: campaign.playbookRuns.reduce((sum, run) => sum + run.cellsGenerated, 0),
    recorded: cells.length,
    negative: cells.filter((cell) => cell.outcome === 'probed_negative').length,
    blocked: cells.filter((cell) => cell.outcome === 'blocked').length,
    candidates: cells.filter((cell) => cell.outcome === 'candidate_submitted').length,
    notApplicable: cells.filter((cell) => cell.outcome === 'not_applicable').length,
  };
}
export function recordedAgentName(entry: CampaignEntry) {
  // Digests are posted by red-lead, not necessarily by the agent they describe.
  return /^Agent run: ([a-z0-9-]+) \(/.exec(entry.body)?.[1] ?? entry.authorAgent;
}
export function parseAgentDigest(entry: CampaignEntry) {
  const match = /^Agent run: ([a-z0-9-]+) \(([^\n]+)\) — (\d+) step\(s\), stopped: ([^\n]+?), tokens (\d+) in \/ (\d+) out\./.exec(entry.body);
  if (!match) return null;
  return {
    agent: match[1]!, model: match[2]!, steps: Number(match[3]), stopReason: match[4]!,
    inputTokens: Number(match[5]), outputTokens: Number(match[6]),
  };
}
export function campaignAgents(detail: CampaignDetailRead) {
  const names = new Set([
    ...detail.entries.map(recordedAgentName),
    ...detail.candidates.map((candidate) => candidate.submittedByAgent),
    ...detail.campaign.playbookRuns.flatMap((run) => run.cellResults.map((cell) => cell.agent)),
  ]);
  return [...names].filter((name) => name !== 'orchestrator').sort((a, b) => a === 'red-lead' ? -1 : b === 'red-lead' ? 1 : a.localeCompare(b)).map((name) => ({
    name, definition: agentDefinition(name),
    entries: detail.entries.filter((entry) => recordedAgentName(entry) === name),
    digests: detail.entries.filter((entry) => parseAgentDigest(entry)?.agent === name),
  }));
}
export function campaignPrincipals(entries: CampaignEntry[]) {
  return [...new Set(entries.flatMap((entry) => entry.body.match(/\{\{principal:[a-z0-9_]+\}\}/gi) ?? []))];
}
export function campaignTimestamp(value: string | null) {
  return value ? new Date(value).toLocaleString() : '—';
}
