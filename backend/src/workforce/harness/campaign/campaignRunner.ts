import { declaredOutputSatisfied } from '../../../contracts/playbook';
import { awaitSteering, gateTools, SteeringStop } from './steering';
import type { CampaignAgentRunResult, OpenCampaignAgentRun } from './campaignAgentRuns.repository';
import type { RawToolCall } from './campaignToolCalls.repository';
import { estimateLlmCostUsd } from '../../../integrations/llm/costRecorder';
import type { ToolSet } from 'ai';
import { ValidationError } from '../../../core/errors';
import type { RequestContext } from '../../../core/context';
import type { Clock } from '../../../core/security/ports';
import type { Campaign, CampaignCellResult, CampaignKind, CampaignPlaybookRun, FindingCandidate } from '../../../contracts/campaign';
import { MAX_DYNAMIC_CELLS } from '../../../contracts/campaign';
import type { AgentDefinition, PlaybookDefinition } from '../../../contracts/playbook';
import type { RawCodeGraphNode, SecurityCodeGraph } from '../../../engine/code-graph/types';
import { AgentDisabledError, agentRefOf, type AgentModelResolver } from '../../../platform/agents/agentSettings.service';
import { actorOf, agentPrincipalId, type AgentActor } from '../agentPermissions';
import type { JudgeVerdict } from '../../../contracts/judge';
import {
  CROSS_SERVICE_PATH_KIND,
  evaluateAppliesWhen,
  expandMatrix,
  systemPathLabel,
  type AppliesWhenContext,
  type MatrixCell,
  type SystemPathInput,
} from '../../playbookRunner';
import type { EntryExposure, SystemSnapshotMember } from '../../../contracts/system';
import { runAgent } from '../agentRuntime';
import type { SkillOverrideResolver } from '../definitions/skills';
import type { StepToolCallsEvent, WorkerAttemptTrace, WorkerFsmConfig } from '../agentHarness';
import type { CampaignBlackboardRepository } from './campaignBlackboard';
import type { PrincipalRegistry } from '../principals';
import type { CampaignRepository } from './campaign.repository';
import {
  createCampaignTools,
  FINISH_TASK_TOOL,
  type RecordCellResultInput,
  type RegisterHypothesisInput,
  type RegisterPrincipalRecipeInput,
  type RegisterPrincipalReport,
  type SpawnAgentInput,
  type SpawnAgentResult,
} from './campaignTools';
import { cellId, checkCellEvidence, missingCellIds, routeMatches, type ObservedProbe } from './cellCoverage';
import { assertBudgetNotExceeded, assertCoverageComplete } from './redLead';

const RED_LEAD = 'red-lead';
const ORCHESTRATOR = 'orchestrator';
const MAX_CANDIDATES_JUDGED = 5;
const MAX_CELLS_IN_PROMPT = 200;
/** Hunter runs the orchestrator itself makes per playbook still missing cell results (§3.1). */
const MAX_ORCHESTRATOR_HUNTER_RUNS = 2;


export interface RunRedCampaignDeps {
  campaigns: CampaignRepository;
  blackboard: CampaignBlackboardRepository;
  agents: ReadonlyMap<string, AgentDefinition>;
  playbooks: ReadonlyMap<string, PlaybookDefinition>;
  clock: Clock;
  /** The agent's model (agent override -> team -> org default); throws `AgentDisabledError` when switched off. */
  resolveAgentModel: AgentModelResolver;
  /** Target-bound security tools (query_code_graph, read_file_slice, sandbox_http_probe, ...) for one agent. */
  securityToolsFor: (agent: AgentActor) => ToolSet;
  /**
   * The Arbiter (design §7): one arbiter-judge session per candidate on a fresh system instance.
   * The returned verdict has already passed the citation rule.
   */
  judgeCandidate: (candidate: FindingCandidate, playbook: PlaybookDefinition) => Promise<{ sessionId: string; verdict: JudgeVerdict; reasoning: string }>;
  /**
   * Called once exploration is over and before the first judge session: the long-lived
   * exploration instance is released so a judge's fresh instance never waits on it (§14.9 slots).
   */
  beforeJudging?: () => Promise<void>;
  /** Org-approved versions of the skill packs agents preload (design §10.2); shipped files otherwise. */
  resolveSkillOverride?: SkillOverrideResolver;
  onAgentTrace?: (event: { agent: string; team: string; modelId: string; playbookId?: string; trace: WorkerAttemptTrace }) => Promise<void>;
  /** Tokens a run spent before it failed or was stopped (no trace exists); goes to the same ledger. */
  onFailedRunUsage?: (event: { agent: string; modelId: string; inputTokens: number; outputTokens: number }) => Promise<void> | void;
  /**
   * Agent-run ledger: a run is opened before its first model step (so the UI sees it live) and
   * closed when it ends — successful or not — so cost and the agent tree survive a campaign that
   * fails mid-way (PR #38 follow-up plan §3.4, in git history).
   */
  agentRunLedger?: {
    open: (run: Omit<OpenCampaignAgentRun, 'orgId'>) => Promise<string>;
    close: (runId: string, result: CampaignAgentRunResult) => Promise<void>;
  };
  /**
   * Stores each step's tool calls under the run (display excerpts). The implementation redacts
   * secrets; the runner masks test-principal values before handing the calls over.
   */
  toolCallLedger?: {
    record: (event: { campaignId: string; runId: string; step: number; calls: RawToolCall[]; recordedAt: string }) => Promise<void>;
  };
  /**
   * Test-probes and registers a principal recipe (register_principal_recipe). Absent = the
   * campaign cannot acquire identities and only declared principals exist.
   */
  registerPrincipal?: (agentName: string, campaignId: string, input: RegisterPrincipalRecipeInput) => Promise<RegisterPrincipalReport>;
  /**
   * Design §10 row 1 / plan 6.8: an ACTIVE suppression rule (activated by a second person) matching
   * the candidate. A suppressed candidate is rejected with the rule id and never reaches the judge.
   */
  suppressionFor?: (candidate: FindingCandidate) => Promise<{ ruleId: string; reason: string } | null>;
  /** Seam for tests; the steering gate's wait between polls while paused. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RunRedCampaignInput {
  ctx: RequestContext;
  targetId: string;
  kind: CampaignKind;
  accountableHumanId: string;
  sessionId: string;
  codeGraph: SecurityCodeGraph;
  /** Declared principals plus the recipes agents register during the campaign. */
  principals: PrincipalRegistry;
  /** Why this campaign runs (advisory, audit hypothesis, runtime anomaly) — context for red-lead. */
  brief: string;
  /** Paths the triggering incident already proved reachable; scopes the verify playbooks. */
  incidentPaths?: AppliesWhenContext['incidentPaths'];
  budgetStepsMax?: number;
  /**
   * Design §14.6: the system under test. Absent = a system of one (`targetId` + `codeGraph`). The
   * first member is the entry member; `targetId`/`codeGraph` must be that member's.
   */
  system?: CampaignSystemInput;
  /** Called once the campaign row exists (an audit run links itself to it, plan 6.12). */
  onCreated?: (campaignId: string) => Promise<void>;
  /** Plan 6.10 / 6.11: a focused run (runtime anomaly, threat bulletin, graph-less target). */
  focus?: CampaignFocus;
  /** The signal that started this campaign (e.g. 'CVE-2025-29927'), shown on the campaign. */
  originRef?: string;
}

/**
 * A focused campaign runs only the named playbooks (chosen by anomaly kind or vulnerability class,
 * regardless of their `campaign_kinds`), with cells narrowed to the observed routes when the graph
 * has them. If none of them matches the graph, `open-hunt` runs on the observed routes instead, so
 * a focused run never ends with nothing to do.
 */
export interface CampaignFocus {
  playbookIds: readonly string[];
  routes?: ReadonlyArray<{ method: string; path: string }>;
}

export const FOCUS_FALLBACK_PLAYBOOK = 'open-hunt';

function routeOf(node: RawCodeGraphNode): { method: string; path: string } {
  const method = typeof node.metadata?.httpMethod === 'string' ? node.metadata.httpMethod : '';
  const path = typeof node.metadata?.routePath === 'string' ? node.metadata.routePath : node.label;
  return { method, path };
}

function sameRoute(a: { method: string; path: string }, b: { method: string; path: string }): boolean {
  const norm = (p: string) => p.split('?')[0]!.replace(/\{([^}]+)\}/g, ':$1').replace(/:[A-Za-z_][A-Za-z0-9_]*/g, ':p').replace(/\/+$/, '') || '/';
  return (!a.method || !b.method || a.method.toUpperCase() === b.method.toUpperCase()) && norm(a.path) === norm(b.path);
}

/** Pure: the playbooks a focused run executes (see CampaignFocus). */
export function selectFocusedPlaybooks(
  playbooks: ReadonlyMap<string, PlaybookDefinition>,
  members: ReadonlyArray<{ targetId: string; codeGraph: SecurityCodeGraph }>,
  focus: CampaignFocus,
  context: AppliesWhenContext = {},
): ApplicablePlaybook[] {
  const multi = members.length > 1;
  const pick = (playbookId: string, anyRoute: boolean): ApplicablePlaybook | null => {
    const playbook = playbooks.get(playbookId);
    if (!playbook) return null;
    const query = anyRoute ? 'entry_http where any' : playbook.frontmatter.applies_when.graphQuery;
    const cells: MatrixCell[] = [];
    const matchedRoutes: string[] = [];
    for (const [index, member] of members.entries()) {
      const memberContext = index === 0 ? context : { ...context, incidentPaths: undefined };
      let matched = evaluateAppliesWhen(member.codeGraph, query, memberContext);
      if (focus.routes && focus.routes.length > 0) {
        const onRoute = matched.filter((node) => focus.routes!.some((r) => sameRoute(routeOf(node), r)));
        if (onRoute.length > 0 || anyRoute) matched = onRoute;
      }
      if (matched.length === 0) continue;
      const systemLevel = query.trim().startsWith(CROSS_SERVICE_PATH_KIND);
      cells.push(...expandMatrix(playbook.frontmatter.matrix, matched).map((cell) => (systemLevel || !multi ? cell : { ...cell, service: member.targetId })));
      matchedRoutes.push(...matched.map((node) => (systemLevel ? node.label : `${multi ? `${member.targetId}: ` : ''}${`${routeOf(node).method} ${routeOf(node).path}`.trim()}`)));
      if (systemLevel) break;
    }
    return matchedRoutes.length > 0 ? { playbook, cells, matchedRoutes } : null;
  };
  const chosen = focus.playbookIds.map((id) => pick(id, false)).filter((entry): entry is ApplicablePlaybook => entry !== null);
  if (chosen.length > 0) return chosen;
  const fallback = pick(FOCUS_FALLBACK_PLAYBOOK, true);
  if (fallback) return [fallback];
  // Graph-less target (design §11.2 T2): no route is known yet; the playbook's cells are added as
  // hunters register hypotheses from the live surface they crawl.
  const openHunt = playbooks.get(FOCUS_FALLBACK_PLAYBOOK);
  return openHunt ? [{ playbook: openHunt, cells: [], matchedRoutes: ['(no code graph: map the live surface first)'] }] : [];
}

export interface CampaignSystemMember extends SystemSnapshotMember {
  codeGraph: SecurityCodeGraph;
}

export interface CampaignSystemInput {
  systemId: string;
  members: CampaignSystemMember[];
  /** Fleet attack paths / trust gaps whose producer and consumer are both members. */
  paths: SystemPathInput[];
  /** Hosts in member env the harness could not map to a member (§14.4). */
  unresolvedHosts?: ReadonlyArray<{ targetId: string; envKey: string; host: string; reason: string }>;
}

export interface ConfirmedCampaignFinding {
  candidate: FindingCandidate;
  /** The judge session whose recorded requests prove it. */
  judgeSessionId: string;
}

export interface RedCampaignResult {
  campaign: Campaign;
  candidates: FindingCandidate[];
  confirmed: ConfirmedCampaignFinding[];
  /** Why the campaign closed the way it did, for incident evidence. */
  summary: string;
  /** What was and was not tested (identities, routes touched vs exposed, cells per playbook). */
  scope: string;
}

interface ApplicablePlaybook {
  playbook: PlaybookDefinition;
  cells: MatrixCell[];
  matchedRoutes: string[];
}

const SINGLE_PHASE = 'work';
const IDENTITY_PROVISIONER = 'identity-provisioner';
const THREAT_MODELER = 'threat-modeler';
const OPEN_HUNT = 'open-hunt';

/** red-lead may spawn red campaign agents only; engagement-stage agents run in 05-engagement. */
function isSpawnable(agent: AgentDefinition): boolean {
  return agent.frontmatter.team === 'red' && agent.frontmatter.stage === 'campaign' && agent.frontmatter.name !== RED_LEAD;
}

function fsmFor(toolNames: readonly string[]): WorkerFsmConfig {
  return {
    initialPhase: SINGLE_PHASE,
    phases: { [SINGLE_PHASE]: { allowedTools: toolNames } },
    terminalTools: [FINISH_TASK_TOOL],
  };
}

function finishSummary(trace: WorkerAttemptTrace, text: string, toolResults: ReadonlyArray<{ toolName: string; output: unknown }>): string {
  const finish = [...toolResults].reverse().find((result) => result.toolName === FINISH_TASK_TOOL);
  const summary = (finish?.output as { summary?: string } | undefined)?.summary;
  return summary ?? (text.trim() || `halted: ${trace.haltedReason}`);
}

/**
 * One line per agent run on the blackboard: what the agent actually did (tool calls, refused calls,
 * why it stopped). Without it an agent that registers nothing is indistinguishable from one that
 * never ran.
 */
export function agentRunDigest(
  agentName: string,
  modelId: string,
  trace: WorkerAttemptTrace,
  toolResults: ReadonlyArray<{ toolName: string; output: unknown; isError?: boolean }>,
  summary: string,
): string {
  const calls = new Map<string, number>();
  for (const step of trace.steps) for (const call of step.toolCalls) calls.set(call.toolName, (calls.get(call.toolName) ?? 0) + 1);
  const errors = toolResults.filter((r) => r.isError);
  const errorLines = errors.slice(0, 5).map((r) => {
    const raw = r.output instanceof Error ? r.output.message : typeof r.output === 'string' ? r.output : JSON.stringify(r.output);
    return `  - ${r.toolName}: ${String(raw).replace(/\s+/g, ' ').slice(0, 240)}`;
  });
  return [
    `Agent run: ${agentName} (${modelId}) — ${trace.steps.length} step(s), stopped: ${trace.haltedReason}, tokens ${trace.totalInputTokens} in / ${trace.totalOutputTokens} out.`,
    `Tool calls: ${[...calls].map(([name, n]) => `${name}×${n}`).join(', ') || 'none'}.`,
    ...(errors.length > 0 ? [`Refused or failed calls: ${errors.length}`, ...errorLines] : []),
    `Summary: ${summary.replace(/\s+/g, ' ').slice(0, 400)}`,
  ].join('\n');
}

/** The playbook's hunter: holds the playbook, can probe the sandbox and can submit candidates. */
export function isPlaybookHunter(agent: AgentDefinition, playbookId: string): boolean {
  const { playbooks, tools } = agent.frontmatter;
  return playbooks.includes(playbookId) && tools.includes('sandbox_http_probe') && tools.includes('submit_candidate');
}

export function selectApplicablePlaybooks(
  lead: AgentDefinition,
  playbooks: ReadonlyMap<string, PlaybookDefinition>,
  graph: SecurityCodeGraph,
  kind: CampaignKind,
  context: AppliesWhenContext = {},
): ApplicablePlaybook[] {
  const applicable: ApplicablePlaybook[] = [];
  for (const playbookId of lead.frontmatter.playbooks) {
    const playbook = playbooks.get(playbookId);
    if (!playbook) throw new ValidationError(`red-lead references unknown playbook '${playbookId}'`);
    if (!playbook.frontmatter.campaign_kinds.includes(kind)) continue;
    const matched = evaluateAppliesWhen(graph, playbook.frontmatter.applies_when.graphQuery, context);
    if (matched.length === 0) continue;
    applicable.push({
      playbook,
      cells: expandMatrix(playbook.frontmatter.matrix, matched),
      matchedRoutes: matched.map((node) => `${node.metadata?.httpMethod ?? ''} ${node.metadata?.routePath ?? node.label}`.trim()),
    });
  }
  return applicable;
}

/**
 * Design §14.6: applicability over a whole system. Node-kind playbooks are evaluated on every
 * member's graph; with several members each cell carries the member it belongs to (`service`).
 * `cross_service_path` playbooks are evaluated once, on the system's cross-service paths.
 */
export function selectSystemPlaybooks(
  lead: AgentDefinition,
  playbooks: ReadonlyMap<string, PlaybookDefinition>,
  members: ReadonlyArray<{ targetId: string; codeGraph: SecurityCodeGraph }>,
  kind: CampaignKind,
  context: AppliesWhenContext = {},
): ApplicablePlaybook[] {
  if (members.length === 1) return selectApplicablePlaybooks(lead, playbooks, members[0]!.codeGraph, kind, context);
  const applicable: ApplicablePlaybook[] = [];
  for (const playbookId of lead.frontmatter.playbooks) {
    const playbook = playbooks.get(playbookId);
    if (!playbook) throw new ValidationError(`red-lead references unknown playbook '${playbookId}'`);
    if (!playbook.frontmatter.campaign_kinds.includes(kind)) continue;
    const query = playbook.frontmatter.applies_when.graphQuery;
    const cells: MatrixCell[] = [];
    const matchedRoutes: string[] = [];
    for (const [index, member] of members.entries()) {
      // The triggering incident's paths (advisory, hypothesis) are the entry member's.
      const memberContext = index === 0 ? context : { ...context, incidentPaths: undefined };
      const matched = evaluateAppliesWhen(member.codeGraph, query, memberContext);
      if (matched.length === 0) continue;
      const systemLevel = query.trim().startsWith(CROSS_SERVICE_PATH_KIND);
      cells.push(...expandMatrix(playbook.frontmatter.matrix, matched).map((cell) => (systemLevel ? cell : { ...cell, service: member.targetId })));
      matchedRoutes.push(
        ...matched.map((node) =>
          systemLevel ? node.label : `${member.targetId}: ${`${node.metadata?.httpMethod ?? ''} ${node.metadata?.routePath ?? node.label}`.trim()}`,
        ),
      );
      if (systemLevel) break;
    }
    if (matchedRoutes.length === 0) continue;
    applicable.push({ playbook, cells, matchedRoutes });
  }
  return applicable;
}

/** Static matrix cells, then the cells added while the campaign ran (open-hunt hypotheses). */
function allCells(entry: ApplicablePlaybook, run: Pick<CampaignPlaybookRun, 'dynamicCells'> | undefined): MatrixCell[] {
  return [...entry.cells, ...(run?.dynamicCells ?? [])];
}

function playbookBrief(entry: ApplicablePlaybook, run?: Pick<CampaignPlaybookRun, 'dynamicCells'>): string {
  const { frontmatter, body } = entry.playbook;
  const all = allCells(entry, run);
  const cells = all.slice(0, MAX_CELLS_IN_PROMPT).map((cell, index) => `  - ${cellId(index)}: ${JSON.stringify(cell)}`);
  const more = all.length > MAX_CELLS_IN_PROMPT ? [`  - … ${all.length - MAX_CELLS_IN_PROMPT} more`] : [];
  const none = all.length === 0 ? ['  (none yet: cells are added as hypotheses are registered)'] : [];
  return [
    `PLAYBOOK ${frontmatter.id} v${frontmatter.version} (${frontmatter.basis.join(', ')})`,
    `Matched routes: ${entry.matchedRoutes.join('; ')}`,
    `Setup: ${frontmatter.setup.join(' | ') || 'none'}`,
    `Matrix cells (record each with record_cell_result; the playbook is only done once every cell has an evidenced result):`,
    ...cells,
    ...more,
    ...none,
    `Techniques: ${frontmatter.techniques.join(' | ') || 'none'}`,
    `Oracle hint: ${frontmatter.oracle_hint}`,
    `Controls the Arbiter will derive${frontmatter.control_mode === 'adaptive' ? ' (every one that discriminates for your exploit; at least one must show causation: payload, identity or concurrency)' : ''}: ${frontmatter.controls.map((c) => `${c.id} (${c.derivation}): ${c.description}`).join(' | ')}`,
    '',
    body,
  ].join('\n');
}

/**
 * Runs one red-team campaign (design §3): red-lead steers, sub-agents work through the shared
 * blackboard, every candidate goes through the Arbiter's differential oracle, and the campaign can
 * only close clean once every applicable playbook's hunter actually ran (§3.1). If red-lead skips
 * an applicable playbook, the orchestrator runs its hunter itself rather than closing clean.
 */
export async function runRedCampaign(deps: RunRedCampaignDeps, input: RunRedCampaignInput): Promise<RedCampaignResult> {
  const { ctx } = input;
  const lead = deps.agents.get(RED_LEAD);
  if (!lead) throw new ValidationError('Agent definition red-lead is missing');

  const members: CampaignSystemMember[] = input.system?.members ?? [
    { targetId: input.targetId, displayName: input.targetId, exposure: 'public' as EntryExposure, commitSha: null, codeGraph: input.codeGraph },
  ];
  if (members[0]!.targetId !== input.targetId) throw new ValidationError('The entry member must be the campaign target');
  const memberIds = members.map((m) => m.targetId);
  const multi = members.length > 1;
  const systemPaths = input.system?.paths ?? [];
  const appliesContext = { ...(input.incidentPaths ? { incidentPaths: input.incidentPaths } : {}), systemPaths };
  const applicable = input.focus
    ? selectFocusedPlaybooks(deps.playbooks, members, input.focus, appliesContext)
    : selectSystemPlaybooks(lead, deps.playbooks, members, input.kind, appliesContext);
  const applicableById = new Map(applicable.map((entry) => [entry.playbook.frontmatter.id, entry]));
  const applicablePlaybooks = new Map(applicable.map((entry) => [entry.playbook.frontmatter.id, entry.playbook]));

  let campaign = await deps.campaigns.create({
    orgId: ctx.orgId,
    targetId: input.targetId,
    kind: input.kind,
    accountableHumanId: input.accountableHumanId,
    sessionId: input.sessionId,
    ...(input.system
      ? {
          systemId: input.system.systemId,
          members: members.map(({ targetId, displayName, exposure, commitSha }) => ({ targetId, displayName, exposure, commitSha })),
        }
      : {}),
    applicablePlaybooks: applicable.map((entry) => ({
      playbookId: entry.playbook.frontmatter.id,
      playbookVersion: entry.playbook.frontmatter.version,
      cellsGenerated: entry.cells.length,
    })),
    budgetStepsMax: input.budgetStepsMax,
    ...(input.originRef ? { originRef: input.originRef } : {}),
    nowIso: deps.clock.now().toISOString(),
  });
  const campaignId = campaign.id;
  if (input.onCreated) await input.onCreated(campaignId).catch(() => undefined);

  const note = (kind: 'note' | 'escalation', body: string, playbookId?: string) =>
    deps.blackboard.appendEntry(ctx, {
      campaignId,
      authorAgent: ORCHESTRATOR,
      kind,
      body: body.slice(0, 4000),
      relatedPlaybookId: playbookId ?? null,
    });

  await note(
    'note',
    [
      `Campaign ${campaignId} on ${systemLine()}. ${input.brief}`,
      ...(input.system?.unresolvedHosts?.length
        ? [
            `Unresolved hosts (member env points at a host the harness could not map to a member; calls to it fail inside the sandbox): ${input.system.unresolvedHosts
              .map((u) => `${u.targetId} ${u.envKey} -> ${u.host} (${u.reason})`)
              .join('; ')}`,
          ]
        : []),
      applicable.length > 0
        ? `Applicable playbooks (must all run): ${applicable.map((e) => `${e.playbook.frontmatter.id} on ${e.matchedRoutes.length} route(s), ${e.cells.length} cell(s)`).join('; ')}`
        : 'No playbook applies to this target code graph.',
      input.principals.describeForPrompt(),
    ].join('\n'),
  );

  function systemLine(): string {
    if (!multi) return input.targetId;
    const links = systemPaths.map((p) => `  - ${systemPathLabel(p)}${p.trustGap ? ' [trust gap]' : ''}${p.consumerGuarded ? '' : ' [consumer unguarded]'}`);
    return [
      `system ${input.system!.systemId} — members (pass one as \`service\` to sandbox_http_probe, submit_candidate, read_file_slice, search_code): ${members
        .map((m) => `${m.targetId} (${m.exposure})`)
        .join(', ')}`,
      ...(links.length > 0 ? ['Cross-service paths:', ...links] : ['No cross-service attack path is known between members.']),
    ].join('\n');
  }

  async function refresh(): Promise<Campaign> {
    campaign = await deps.campaigns.get(ctx.orgId, campaignId);
    return campaign;
  }

  // Design §10 row 4: every agent step first passes the human's steering (pause waits, stop aborts).
  const steeringFor = (agentName: string) => () =>
    awaitSteering(
      {
        read: refresh,
        nowMs: () => deps.clock.now().getTime(),
        sleep: deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
      },
      agentName,
    );
  const campaignStopped = async () => (await refresh()).control === 'stop_requested';

  /**
   * Every playbook-run write is read-modify-write on the campaign row, and a model may issue several
   * tool calls in one step (12 `register_hypothesis` calls were seen in a live run, all answered
   * with `c1`, 11 of them lost). They are serialized here so no update overwrites another.
   */
  let campaignWrites: Promise<unknown> = Promise.resolve();
  const serialized = <T>(work: () => Promise<T>): Promise<T> => {
    const result = campaignWrites.then(work, work);
    campaignWrites = result.catch(() => undefined);
    return result;
  };

  async function applyRun(playbookId: string, patch: Partial<CampaignPlaybookRun>): Promise<void> {
    const current = await refresh();
    const runs = current.playbookRuns.map((run) => (run.playbookId === playbookId ? { ...run, ...patch } : run));
    campaign = await deps.campaigns.update(ctx.orgId, campaignId, { playbookRuns: runs }, deps.clock.now().toISOString());
  }
  const updateRun = (playbookId: string, patch: Partial<CampaignPlaybookRun>): Promise<void> =>
    serialized(() => applyRun(playbookId, patch));

  async function chargeSteps(steps: number): Promise<number> {
    const current = await refresh();
    const used = current.budgetStepsUsed + steps;
    campaign = await deps.campaigns.update(ctx.orgId, campaignId, { budgetStepsUsed: used }, deps.clock.now().toISOString());
    return Math.max(0, current.budgetStepsMax - used);
  }

  /**
   * One shared step budget for the whole agent tree (review F3). Every model step is charged as
   * it finishes; a parent's step that spawned a child is still in flight (uncharged) while the
   * child runs, so it is reserved here and the child gets only what is left after it.
   */
  let inFlightSteps = 0;
  const budgetLeft = () => campaign.budgetStepsMax - campaign.budgetStepsUsed - inFlightSteps;

  /** Every request the campaign's agents really sent to the sandbox; cell evidence is checked against it. */
  const observedProbes: ObservedProbe[] = [];

  function observingProbes(agentName: string, tools: ToolSet): ToolSet {
    const probe = tools.sandbox_http_probe;
    if (!probe?.execute) return tools;
    const execute = probe.execute.bind(probe);
    return {
      ...tools,
      sandbox_http_probe: {
        ...probe,
        execute: async (input: unknown, options: Parameters<typeof execute>[1]) => {
          const output: unknown = await execute(input, options);
          recordObservedProbes(agentName, input, output);
          return output;
        },
      },
    };
  }

  function recordObservedProbes(agentName: string, toolInput: unknown, output: unknown): void {
    const probeInput = toolInput as { service?: unknown; requests?: Array<{ method?: unknown; path?: unknown; service?: unknown }> } | undefined;
    const requests = probeInput?.requests;
    const responses = (output as { responses?: Array<{ index?: unknown; status?: unknown }> } | undefined)?.responses;
    const observations = (output as { observations?: Array<{ service?: unknown }> } | undefined)?.observations;
    const observedServices = Array.isArray(observations)
      ? observations.map((o) => o.service).filter((s): s is string => typeof s === 'string')
      : [];
    if (!Array.isArray(requests) || !Array.isArray(responses)) return;
    const entry = typeof probeInput?.service === 'string' ? probeInput.service : memberIds[0]!;
    requests.forEach((request, index) => {
      if (typeof request.path !== 'string') return;
      const statuses = responses
        .filter((r) => r.index === index)
        .map((r) => (typeof r.status === 'number' ? r.status : null));
      if (statuses.length === 0) return;
      observedProbes.push({
        agent: agentName,
        service: typeof request.service === 'string' ? request.service : entry,
        ...(observedServices.length > 0 ? { observedServices } : {}),
        method: String(request.method ?? 'GET'),
        path: request.path,
        principals: principalsIn(request),
        statuses,
      });
    });
  }

  /** Principal names a request authenticated as, from its `{{principal:name}}` placeholders. */
  function principalsIn(request: unknown): string[] {
    const text = JSON.stringify(request) ?? '';
    return [...new Set([...text.matchAll(/\{\{principal:([A-Za-z0-9_.-]+)\}\}/g)].map((m) => m[1]!))];
  }

  const recordCellResult = (agentName: string, input: RecordCellResultInput) =>
    serialized(() => recordCellResultNow(agentName, input));
  async function recordCellResultNow(agentName: string, input: RecordCellResultInput) {
    const entry = applicableById.get(input.playbookId);
    if (!entry) throw new ValidationError(`Playbook '${input.playbookId}' does not apply to this campaign`);
    const index = Number(input.cellId.slice(1)) - 1;
    const cells = allCells(entry, (await refresh()).playbookRuns.find((r) => r.playbookId === input.playbookId));
    const cell = cells[index];
    if (!cell) throw new ValidationError(`Playbook '${input.playbookId}' has no cell ${input.cellId} (cells c1..c${cells.length})`);
    const candidates = await deps.blackboard.listCandidates(ctx.orgId, campaignId);
    const check = checkCellEvidence({
      cell,
      outcome: input.outcome,
      ...(input.candidateId ? { candidateId: input.candidateId } : {}),
      playbookCandidateIds: new Set(candidates.filter((c) => c.playbookId === input.playbookId).map((c) => c.id)),
      probes: observedProbes,
    });
    if (!check.ok) throw new ValidationError(`${input.cellId} not recorded: ${check.reason}`);
    const run = (await refresh()).playbookRuns.find((r) => r.playbookId === input.playbookId);
    const result: CampaignCellResult = {
      cellId: input.cellId,
      outcome: input.outcome,
      agent: agentName,
      evidence: input.evidence,
      candidateId: input.candidateId ?? null,
      recordedAt: deps.clock.now().toISOString(),
    };
    const cellResults = [...(run?.cellResults ?? []).filter((r) => r.cellId !== input.cellId), result];
    await applyRun(input.playbookId, { cellResults, cellsRun: cellResults.length });
    const missing = missingCellIds(cells.length, cellResults);
    return { cellsCovered: cellResults.length, cellsTotal: cells.length, missing };
  }

  const graphRoutes = members.flatMap((member) =>
    member.codeGraph.nodes
      .filter((node) => node.kind === 'entry_http' && node.metadata?.routePath)
      .map((node) => ({ service: member.targetId, method: (node.metadata?.httpMethod ?? '').toUpperCase(), path: node.metadata!.routePath! })),
  );

  const registerHypothesis = (agentName: string, hypothesis: RegisterHypothesisInput) =>
    serialized(() => registerHypothesisNow(agentName, hypothesis));
  async function registerHypothesisNow(agentName: string, hypothesis: RegisterHypothesisInput) {
    const entry = applicableById.get(OPEN_HUNT);
    if (!entry) throw new ValidationError(`Playbook ${OPEN_HUNT} does not apply to this campaign`);
    const requested = hypothesis.route.trim().replace(/^[A-Z]+\s+/, '');
    if (hypothesis.service !== undefined && !memberIds.includes(hypothesis.service)) {
      throw new ValidationError(`'${hypothesis.service}' is not a member of this system (members: ${memberIds.join(', ')})`);
    }
    const routes = graphRoutes.filter((r) => hypothesis.service === undefined || r.service === hypothesis.service);
    const exact = routes.filter((r) => r.path === requested);
    const candidates = exact.length > 0 ? exact : routes.filter((r) => routeMatches(r.path, requested));
    if (new Set(candidates.map((r) => r.service)).size > 1) {
      throw new ValidationError(`'${hypothesis.route}' exists on several members (${[...new Set(candidates.map((r) => r.service))].join(', ')}); pass \`service\``);
    }
    const route = candidates[0];
    if (!route) {
      throw new ValidationError(`'${hypothesis.route}' is not an HTTP entrypoint in the code graph; hypotheses must enter through a route the app exposes`);
    }
    const run = (await refresh()).playbookRuns.find((r) => r.playbookId === OPEN_HUNT);
    const dynamicCells = run?.dynamicCells ?? [];
    const duplicate = dynamicCells.findIndex(
      (c) => c.route === route.path && (c.service ?? memberIds[0]) === route.service && c.cwe === hypothesis.cwe && c.title === hypothesis.title,
    );
    if (duplicate !== -1) {
      return { playbookId: OPEN_HUNT, cellId: cellId(entry.cells.length + duplicate), hypothesesTotal: dynamicCells.length };
    }
    if (dynamicCells.length >= MAX_DYNAMIC_CELLS) throw new ValidationError(`At most ${MAX_DYNAMIC_CELLS} hypotheses per campaign`);
    const cell: Record<string, string> = {
      ...(multi ? { service: route.service } : {}),
      route: route.path,
      ...(route.method ? { method: route.method } : {}),
      cwe: hypothesis.cwe,
      title: hypothesis.title,
      rationale: hypothesis.rationale,
      ...(hypothesis.files.length > 0 ? { files: hypothesis.files.join(', ') } : {}),
      by: agentName,
    };
    const next = [...dynamicCells, cell];
    // A new cell re-opens the playbook: it is only done once this cell is evidenced too.
    await applyRun(OPEN_HUNT, {
      dynamicCells: next,
      cellsGenerated: entry.cells.length + next.length,
      ...(run?.status === 'done' ? { status: 'running', completedAt: null } : {}),
    });
    return { playbookId: OPEN_HUNT, cellId: cellId(entry.cells.length + next.length - 1), hypothesesTotal: next.length };
  }

  /**
   * What this campaign did and did not test, stated plainly: identities it had, routes it actually
   * sent traffic to versus the routes the code exposes, and each playbook's cell outcomes.
   */
  function scopeReport(final: Campaign): { full: string; short: string } {
    const touched = graphRoutes.filter((route) =>
      observedProbes.some(
        (probe) =>
          (probe.service ?? memberIds[0]) === route.service &&
          routeMatches(route.path, probe.path) &&
          (!route.method || route.method.toUpperCase() === probe.method.toUpperCase()),
      ),
    );
    const untouched = graphRoutes.filter((route) => !touched.includes(route));
    const label = (route: { method: string; path: string }) => `${route.method} ${route.path}`.trim();
    // §14.6 scope report per member: routes touched / never touched, and each cross-service path
    // exercised through its producer (the consumer showed activity) or directly at the consumer.
    const memberLines = multi
      ? members.map((member) => {
          const own = graphRoutes.filter((r) => r.service === member.targetId);
          const ownTouched = touched.filter((r) => r.service === member.targetId);
          const never = own.filter((r) => !ownTouched.includes(r));
          return `- ${member.targetId} (${member.exposure}${member.commitSha ? `, ${member.commitSha.slice(0, 12)}` : ''}): ${ownTouched.length}/${own.length} route(s) probed${never.length > 0 ? `; never touched: ${never.slice(0, 15).map(label).join(', ')}${never.length > 15 ? `, … ${never.length - 15} more` : ''}` : ''}`;
        })
      : [];
    const pathLines = systemPaths.map((path) => {
      const viaProducer = observedProbes.some(
        (p) => p.service === path.producerServiceId && (p.observedServices ?? []).includes(path.consumerServiceId),
      );
      const direct = observedProbes.some((p) => p.service === path.consumerServiceId);
      const how = [viaProducer ? 'via producer' : null, direct ? 'direct to consumer' : null].filter(Boolean).join(' + ');
      return `- ${systemPathLabel(path)}: ${how ? `exercised (${how})` : 'never exercised'}`;
    });
    const playbookLines = applicable.map((entry) => {
      const run = final.playbookRuns.find((r) => r.playbookId === entry.playbook.frontmatter.id);
      const results = run?.cellResults ?? [];
      const count = (outcome: string) => results.filter((r) => r.outcome === outcome).length;
      const total = allCells(entry, run).length;
      const cwes = [...new Set((run?.dynamicCells ?? []).map((cell) => cell.cwe).filter(Boolean))];
      return `- ${entry.playbook.frontmatter.id}: ${results.length}/${total} cell(s) evidenced (${count('probed_negative')} negative, ${count('blocked')} blocked, ${count('not_applicable')} n/a, ${count('candidate_submitted')} candidate)${cwes.length > 0 ? `; hypotheses: ${cwes.join(', ')}` : entry.playbook.frontmatter.id === OPEN_HUNT ? '; no hypothesis registered' : ''}`;
    });
    const principals = input.principals.size;
    const full = [
      `Identities: ${principals} test principal(s)${principals < 2 ? ' — authorization between two callers could not be tested' : ''}.`,
      multi
        ? `HTTP entrypoints across ${members.length} members: ${graphRoutes.length}; sent traffic to ${touched.length}.`
        : `HTTP entrypoints in the code graph: ${graphRoutes.length}; sent traffic to ${touched.length}; never touched ${untouched.length}${untouched.length > 0 ? `: ${untouched.slice(0, 25).map(label).join(', ')}${untouched.length > 25 ? `, … ${untouched.length - 25} more` : ''}` : ''}.`,
      ...(memberLines.length > 0 ? ['Members:', ...memberLines] : []),
      ...(pathLines.length > 0 ? ['Cross-service paths:', ...pathLines] : []),
      ...(playbookLines.length > 0 ? ['Playbooks:', ...playbookLines] : ['No playbook applied.']),
    ].join('\n');
    const short = `${principals} principal(s), ${touched.length}/${graphRoutes.length} route(s) probed${applicable.some((e) => e.playbook.frontmatter.id === OPEN_HUNT) ? `, ${final.playbookRuns.find((r) => r.playbookId === OPEN_HUNT)?.dynamicCells.length ?? 0} open-hunt hypothesis(es)` : ''}.`;
    return { full, short };
  }

  /** Run id of the red-lead run, once it has started; parent of every spawned sub-agent. */
  let leadRunId: string | null = null;

  async function runCampaignAgent(
    agent: AgentDefinition,
    task: string,
    options: { playbookId?: string; parentRunId?: string; spawnAgent?: (spawn: SpawnAgentInput) => Promise<SpawnAgentResult> },
  ): Promise<{ summary: string; trace: WorkerAttemptTrace }> {
    assertBudgetNotExceeded(await refresh());
    const owner = await deps.resolveAgentModel(ctx.orgId, agentRefOf(agent));
    const actor = actorOf(agent);

    const available: ToolSet = {
      ...observingProbes(agent.frontmatter.name, deps.securityToolsFor(actor)),
      ...createCampaignTools({
        ctx: { ...ctx, actorId: agentPrincipalId(agent.frontmatter.name) },
        campaignId,
        agentName: agent.frontmatter.name,
        blackboard: deps.blackboard,
        applicablePlaybooks,
        principals: input.principals,
        members: memberIds,
        spawnAgent: options.spawnAgent,
        recordCellResult: (cellInput) => recordCellResult(agent.frontmatter.name, cellInput),
        registerHypothesis: (hypothesis) => registerHypothesis(agent.frontmatter.name, hypothesis),
        ...(deps.registerPrincipal
          ? { registerPrincipal: (recipeInput: RegisterPrincipalRecipeInput) => deps.registerPrincipal!(agent.frontmatter.name, campaignId, recipeInput) }
          : {}),
      }),
    };
    const tools: ToolSet = {};
    for (const name of agent.frontmatter.tools) {
      const implementation = available[name];
      if (!implementation) throw new ValidationError(`Agent '${agent.frontmatter.name}' requests unknown tool '${name}'`);
      tools[name] = implementation;
    }
    if (!tools[FINISH_TASK_TOOL]) tools[FINISH_TASK_TOOL] = available[FINISH_TASK_TOOL]!;
    const gate = steeringFor(agent.frontmatter.name);
    await gate();
    const steeringAbort = new AbortController();
    const gatedTools = gateTools(tools, gate, steeringAbort);

    const remaining = budgetLeft();
    if (remaining <= 0) {
      throw new ValidationError(
        `Campaign ${campaignId} has no step budget left for ${agent.frontmatter.name} (${campaign.budgetStepsUsed}/${campaign.budgetStepsMax} used, ${inFlightSteps} reserved by running parents)`,
      );
    }
    const entry = options.playbookId ? applicableById.get(options.playbookId) : undefined;
    const fullTask = [
      `Campaign ${campaignId}, ${multi ? systemLine() : `target ${input.targetId}`}.`,
      task,
      entry ? `\n${playbookBrief(entry, (await refresh()).playbookRuns.find((r) => r.playbookId === options.playbookId))}` : '',
      `\n${input.principals.describeForPrompt()}`,
    ].join('\n');

    const startedAt = deps.clock.now().toISOString();
    const runBase = {
      campaignId,
      agent: agent.frontmatter.name,
      team: agent.frontmatter.team,
      modelId: owner.modelId,
      effort: agent.frontmatter.effort,
      playbookId: options.playbookId ?? null,
      startedAt,
    };
    const runId = deps.agentRunLedger
      ? await deps.agentRunLedger.open({ ...runBase, parentRunId: options.parentRunId ?? null })
      : null;
    // Only red-lead is handed spawn_agent; its run is the parent of every agent it spawns.
    if (options.spawnAgent && runId) leadRunId = runId;
    const closeRun = async (result: CampaignAgentRunResult): Promise<void> => {
      if (runId) await deps.agentRunLedger!.close(runId, result);
    };
    // Per-step usage, so a run that fails or is stopped midway still records what it spent.
    const used = { steps: 0, inputTokens: 0, outputTokens: 0 };
    const result = await runAgent({
        model: owner.model,
        callSettings: owner.callSettings,
        agent,
        task: fullTask,
        tools: gatedTools,
        fsm: fsmFor(Object.keys(tools)),
        abortSignal: steeringAbort.signal,
        maxSteps: Math.min(agent.frontmatter.max_steps, remaining),
        onStepUsage: async (step) => {
          used.steps += 1;
          used.inputTokens += step.inputTokens;
          used.outputTokens += step.outputTokens;
          await chargeSteps(1);
        },
        ...(runId && deps.toolCallLedger
          ? {
              onStepToolCalls: async (step: StepToolCallsEvent) => {
                // A trace that cannot be stored must never stop the agent; the run digest still records the counts.
                await deps.toolCallLedger!
                  .record({ campaignId, runId, step: step.stepNumber + 1, calls: input.principals.mask(step.calls), recordedAt: deps.clock.now().toISOString() })
                  .catch(() => undefined);
              },
            }
          : {}),
        shouldStop: () => budgetLeft() <= 0,
        ...(deps.resolveSkillOverride ? { resolveSkillOverride: deps.resolveSkillOverride } : {}),
        extractOutput: ({ toolResults }) => toolResults,
      }).catch(async (raw: unknown) => {
      // An abort the steering gate caused surfaces as the provider's AbortError; report the stop.
      const reason: unknown = steeringAbort.signal.reason;
      const error = reason instanceof SteeringStop ? reason : raw;
      await closeRun({
        steps: used.steps,
        inputTokens: used.inputTokens,
        outputTokens: used.outputTokens,
        estimatedUsd: estimateLlmCostUsd(owner.modelId, used.inputTokens, used.outputTokens),
        stopReason: error instanceof SteeringStop ? 'stopped_by_human' : 'error',
        summary: input.principals.mask(error instanceof Error ? error.message : String(error)),
        finishedAt: deps.clock.now().toISOString(),
      });
      if (used.steps > 0) {
        await deps.onFailedRunUsage?.({ agent: agent.frontmatter.name, modelId: owner.modelId, inputTokens: used.inputTokens, outputTokens: used.outputTokens });
      }
      throw error;
    });
    // Design §4: an agent that declares `output:` and never produced it stops as `missing_output`.
    const outputMissing = !declaredOutputSatisfied(agent.frontmatter, result.output);
    const summary = outputMissing
      ? `Ended without its declared output (${agent.frontmatter.output}). ${finishSummary(result.trace, result.text, result.output)}`.slice(0, 2000)
      : finishSummary(result.trace, result.text, result.output);
    await closeRun({
      steps: result.trace.steps.length,
      inputTokens: result.trace.totalInputTokens,
      outputTokens: result.trace.totalOutputTokens,
      estimatedUsd: estimateLlmCostUsd(owner.modelId, result.trace.totalInputTokens, result.trace.totalOutputTokens),
      stopReason: outputMissing ? 'missing_output' : result.trace.haltedReason,
      summary: input.principals.mask(summary),
      finishedAt: deps.clock.now().toISOString(),
    });
    await note(
      'note',
      input.principals.mask(agentRunDigest(agent.frontmatter.name, owner.modelId, result.trace, result.output, summary)),
      options.playbookId,
    );
    await deps.onAgentTrace?.({
      agent: agent.frontmatter.name,
      team: agent.frontmatter.team,
      modelId: owner.modelId,
      ...(options.playbookId ? { playbookId: options.playbookId } : {}),
      trace: result.trace,
    });
    return { summary, trace: result.trace };
  }

  /**
   * spawn_agent runs inside one of the caller's model steps, which stays uncharged until the child
   * returns: reserve that step so the child only gets the budget left after it (review F3).
   */
  async function spawnFromAgentStep(request: SpawnAgentInput): Promise<SpawnAgentResult> {
    inFlightSteps += 1;
    try {
      return await spawn(request, leadRunId);
    } finally {
      inFlightSteps -= 1;
    }
  }

  /**
   * Spawns one sub-agent; a hunter spawned with a playbookId is what marks that playbook as run.
   * `parentRunId` is the red-lead run when red-lead called spawn_agent; null for orchestrator fallback runs.
   */
  async function spawn(request: SpawnAgentInput, parentRunId: string | null = null): Promise<SpawnAgentResult> {
    const agent = deps.agents.get(request.agent);
    if (!agent || !isSpawnable(agent)) {
      throw new ValidationError(`Cannot spawn '${request.agent}': not a red-team sub-agent`);
    }
    if (request.playbookId && !applicableById.has(request.playbookId)) {
      throw new ValidationError(`Playbook '${request.playbookId}' does not apply to this campaign`);
    }
    const hunterRun = request.playbookId !== undefined && isPlaybookHunter(agent, request.playbookId);
    if (hunterRun) {
      await updateRun(request.playbookId!, { status: 'running', startedAt: deps.clock.now().toISOString() });
    }
    try {
      const run = await runCampaignAgent(agent, request.task, {
        ...(request.playbookId ? { playbookId: request.playbookId } : {}),
        ...(parentRunId ? { parentRunId } : {}),
      });
      if (hunterRun) {
        // Done only once every cell carries an evidenced result; otherwise the run stays open.
        const entry = applicableById.get(request.playbookId!)!;
        const current = (await refresh()).playbookRuns.find((r) => r.playbookId === request.playbookId);
        if (missingCellIds(allCells(entry, current).length, current?.cellResults ?? []).length === 0) {
          await updateRun(request.playbookId!, { status: 'done', completedAt: deps.clock.now().toISOString() });
        }
      }
      const current = await refresh();
      return {
        agent: agent.frontmatter.name,
        haltedReason: run.trace.haltedReason,
        summary: run.summary,
        stepsUsed: run.trace.steps.length,
        budgetRemaining: Math.max(0, current.budgetStepsMax - current.budgetStepsUsed),
      };
    } catch (error) {
      if ((error instanceof SteeringStop && error.scope === 'agent') || error instanceof AgentDisabledError) {
        await note('note', `${error.message}; red-lead continues without it.`, request.playbookId);
        const current = await refresh();
        return {
          agent: agent.frontmatter.name,
          haltedReason: 'stopped_by_human',
          summary: error.message,
          stepsUsed: 0,
          budgetRemaining: Math.max(0, current.budgetStepsMax - current.budgetStepsUsed),
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      await note('escalation', `Agent ${agent.frontmatter.name} ${error instanceof SteeringStop ? 'stopped' : 'failed'}: ${message}`, request.playbookId);
      throw error;
    }
  }

  /** Hunter runs that threw (provider refusal, tool failure): a system failure, not an inconclusive run. */
  const hunterErrors: string[] = [];

  try {
    // No per-target config: with fewer than two identities (a BOLA cell needs an attacker and a
    // victim), the campaign first tries to acquire them itself from the code graph.
    const provisioner = deps.agents.get(IDENTITY_PROVISIONER);
    if (applicable.length > 0 && provisioner && deps.registerPrincipal && input.principals.size < 2) {
      try {
        await runCampaignAgent(
          provisioner,
          [
            input.brief,
            `This campaign has ${input.principals.size} test principal(s). Find how this app authenticates callers (query_code_graph, read_file_slice) and register at least two distinct principals that own different objects, so hunters can act as attacker and victim. If the app has no authentication at all, say so on the blackboard and finish.`,
          ].join('\n\n'),
          {},
        );
      } catch (error) {
        await note('escalation', `identity-provisioner stopped early: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // Open hunt (no fixed vulnerability class): the threat modeler turns the code graph into
    // hypotheses of any CWE, each one a cell a hunter must evidence before the campaign closes.
    const threatModeler = deps.agents.get(THREAT_MODELER);
    if (applicableById.has(OPEN_HUNT) && threatModeler) {
      try {
        await runCampaignAgent(
          threatModeler,
          [
            input.brief,
            `Build the threat model of this target from its code graph and register every attack hypothesis the code supports with register_hypothesis (at most ${MAX_DYNAMIC_CELLS}). Any weakness class counts; do not limit yourself to authorization or races, which have their own playbooks.`,
          ].join('\n\n'),
          {},
        );
      } catch (error) {
        await note('escalation', `threat-modeler stopped early: ${error instanceof Error ? error.message : String(error)}`, OPEN_HUNT);
      }
    }

    if (applicable.length > 0) {
      try {
        await runCampaignAgent(
          lead,
          [
            input.brief,
            `Applicable playbooks you must get run: ${applicable.map((e) => e.playbook.frontmatter.id).join(', ')}.`,
            `Spawnable agents: ${[...deps.agents.values()]
              .filter(isSpawnable)
              .map((a) => `${a.frontmatter.name} (playbooks: ${a.frontmatter.playbooks.join(', ') || 'none'})`)
              .join('; ')}.`,
            ...applicable.map((entry) => playbookBrief(entry, campaign.playbookRuns.find((r) => r.playbookId === entry.playbook.frontmatter.id))),
          ].join('\n\n'),
          { spawnAgent: spawnFromAgentStep },
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await note('escalation', `red-lead stopped early: ${message}`);
      }

      // §3.1: a playbook red-lead never got run, or whose cells are not all evidenced yet, is run
      // by the orchestrator itself — at most MAX_ORCHESTRATOR_HUNTER_RUNS times, on the missing cells.
      for (const entry of applicable) {
        const playbookId = entry.playbook.frontmatter.id;
        const hunter = [...deps.agents.values()].find((a) => isPlaybookHunter(a, playbookId));
        for (let attempt = 0; attempt < MAX_ORCHESTRATOR_HUNTER_RUNS; attempt += 1) {
          if (await campaignStopped()) break;
          const run = (await refresh()).playbookRuns.find((r) => r.playbookId === playbookId);
          if (run?.status === 'done') break;
          if (hunter && campaign.stoppedAgents.includes(hunter.frontmatter.name)) {
            await note('note', `${hunter.frontmatter.name} was stopped by a human; ${playbookId} stays incomplete.`, playbookId);
            break;
          }
          if (allCells(entry, run).length === 0) {
            // Nothing to cover (open-hunt with no hypothesis); the scope report says so.
            await updateRun(playbookId, { status: 'done', completedAt: deps.clock.now().toISOString() });
            break;
          }
          if (!hunter) {
            await note('escalation', `No hunter agent declares playbook ${playbookId}; it cannot run.`, playbookId);
            break;
          }
          if (campaign.budgetStepsUsed >= campaign.budgetStepsMax) {
            await note('escalation', `Step budget exhausted before ${playbookId} was fully covered.`, playbookId);
            break;
          }
          const cellCount = allCells(entry, run).length;
          const missing = missingCellIds(cellCount, run?.cellResults ?? []);
          await note(
            'escalation',
            `${playbookId} is not fully covered (${missing.length}/${cellCount} cell(s) without an evidenced result: ${missing.join(', ')}); the orchestrator is running ${hunter.frontmatter.name} on them.`,
            playbookId,
          );
          try {
            await spawn({
              agent: hunter.frontmatter.name,
              playbookId,
              task: [
                `Run playbook ${playbookId} on the cells that still have no recorded result: ${missing.join(', ')}.`,
                'Read the blackboard first. Probe each cell for real, then call record_cell_result for it; the orchestrator rejects a result your requests do not back up.',
              ].join(' '),
            });
          } catch (error) {
            if (!(error instanceof SteeringStop)) {
              hunterErrors.push(`${hunter.frontmatter.name} on ${playbookId}: ${error instanceof Error ? error.message : String(error)}`);
            }
            break;
          }
        }
      }
    }

    // The Arbiter, never Red, decides (design §7): one arbiter-judge session per candidate, on a
    // fresh system instance, seeing only the claim. Its verdict maps 1:1 to the candidate status.
    const confirmed: ConfirmedCampaignFinding[] = [];
    // A human stop ends the campaign here: nothing more is spent, not even on judging.
    if (await campaignStopped()) {
      const nowIso = deps.clock.now().toISOString();
      campaign = await deps.campaigns.update(ctx.orgId, campaignId, { status: 'cancelled', closedAt: nowIso }, nowIso);
      await note('note', 'Campaign stopped by a human; submitted candidates were not judged.');
      const scope = scopeReport(await refresh());
      return {
        campaign,
        candidates: await deps.blackboard.listCandidates(ctx.orgId, campaignId),
        confirmed,
        summary: `Stopped by a human. Scope: ${scope.short}`,
        scope: scope.full,
      };
    }
    const submitted = (await deps.blackboard.listCandidates(ctx.orgId, campaignId)).filter((c) => c.status === 'submitted');
    await deps.beforeJudging?.();
    const arbiterCtx = { ...ctx, actorId: 'arbiter' };
    for (const candidate of submitted.slice(0, MAX_CANDIDATES_JUDGED)) {
      const playbook = applicablePlaybooks.get(candidate.playbookId);
      if (!playbook) continue;
      const suppressed = deps.suppressionFor ? await deps.suppressionFor(candidate) : null;
      if (suppressed) {
        await deps.blackboard.resolveCandidate(arbiterCtx, {
          candidateId: candidate.id,
          campaignId,
          status: 'rejected',
          rejectionReason: `Suppressed by rule ${suppressed.ruleId}: ${suppressed.reason}`.slice(0, 1000),
        });
        await note('note', `${candidate.title} matches active suppression rule ${suppressed.ruleId}; not judged.`, candidate.playbookId);
        continue;
      }
      let ruling: { sessionId: string | null; verdict: JudgeVerdict; reasoning: string };
      try {
        ruling = await deps.judgeCandidate(candidate, playbook);
      } catch (error) {
        ruling = { sessionId: null, verdict: 'needs_more_evidence', reasoning: error instanceof Error ? error.message : String(error) };
      }
      const reasoning = input.principals.mask(ruling.reasoning);
      if (ruling.verdict === 'confirmed' && ruling.sessionId) {
        const resolved = await deps.blackboard.resolveCandidate(arbiterCtx, { candidateId: candidate.id, campaignId, status: 'confirmed' });
        confirmed.push({ candidate: resolved, judgeSessionId: ruling.sessionId });
        await note('note', `Arbiter judge CONFIRMED ${candidate.title} (${candidate.playbookId}), session ${ruling.sessionId}.`, candidate.playbookId);
      } else {
        const status = ruling.verdict === 'rejected' ? 'rejected' : 'needs_more_evidence';
        await deps.blackboard.resolveCandidate(arbiterCtx, {
          candidateId: candidate.id,
          campaignId,
          status,
          rejectionReason: reasoning.slice(0, 1000),
        });
        // Red learns the verdict, never the judge's evidence or chosen controls.
        await note('note', `Arbiter judge ruled ${status} on ${candidate.title}.`, candidate.playbookId);
      }
    }

    const nowIso = deps.clock.now().toISOString();
    let summary: string;
    if (confirmed.length > 0) {
      campaign = await deps.campaigns.update(ctx.orgId, campaignId, { status: 'closed_confirmed', closedAt: nowIso }, nowIso);
      summary = `${confirmed.length} finding(s) confirmed by the arbiter-judge`;
    } else {
      const final = await refresh();
      const coverage = applicable.map((entry) => {
        const run = final.playbookRuns.find((r) => r.playbookId === entry.playbook.frontmatter.id);
        const total = allCells(entry, run).length;
        return { entry, run, total, missing: missingCellIds(total, run?.cellResults ?? []) };
      });
      const tally = (outcome: string) =>
        coverage.reduce((n, c) => n + (c.run?.cellResults ?? []).filter((r) => r.outcome === outcome).length, 0);
      const outcomes = `cells: ${tally('probed_negative')} probed negative, ${tally('blocked')} blocked, ${tally('not_applicable')} not applicable, ${tally('candidate_submitted')} with a rejected candidate`;
      try {
        assertCoverageComplete(final, applicable.map((e) => e.playbook.frontmatter.id));
        // A candidate the judge could not settle (needs_more_evidence, judge failure) or never
        // reached (the MAX_CANDIDATES_JUDGED cap) is missing evidence, not a negative result.
        const unresolved = (await deps.blackboard.listCandidates(ctx.orgId, campaignId)).filter(
          (c) => c.status === 'submitted' || c.status === 'needs_more_evidence',
        );
        if (unresolved.length > 0) {
          throw new ValidationError(
            `${unresolved.length} candidate(s) are unresolved (${unresolved.map((c) => `${c.title}: ${c.status}`).join('; ').slice(0, 600)}); an unsettled candidate is not evidence the target is safe`,
          );
        }
        // A blocked cell means the attack never got past a guard (no identity, no signature): an
        // honest result, but not evidence the target is safe.
        const blocked = tally('blocked');
        if (blocked > 0) {
          throw new ValidationError(
            `${blocked} cell(s) were blocked before the attack could be tried (missing identity or credential); a blocked cell is not evidence the target is safe`,
          );
        }
        campaign = await deps.campaigns.update(ctx.orgId, campaignId, { status: 'closed_clean', closedAt: nowIso }, nowIso);
        summary =
          applicable.length > 0
            ? `Every applicable playbook ran on every cell (${applicable.map((e) => e.playbook.frontmatter.id).join(', ')}); no candidate was confirmed by the arbiter-judge. ${outcomes}`
            : 'No playbook applies to this target';
      } catch (error) {
        const gaps = coverage
          .filter((c) => c.run?.status !== 'done')
          .map((c) => `${c.entry.playbook.frontmatter.id} ${c.total - c.missing.length}/${c.total} (missing ${c.missing.join(', ') || 'none'})`)
          .join('; ');
        if (hunterErrors.length > 0) {
          campaign = await deps.campaigns.update(ctx.orgId, campaignId, { status: 'failed', closedAt: nowIso }, nowIso);
          summary = `Hunter failed: ${hunterErrors.join(' | ')}. Coverage: ${gaps}`;
        } else {
          campaign = await deps.campaigns.update(ctx.orgId, campaignId, { status: 'closed_inconclusive', closedAt: nowIso }, nowIso);
          summary = `Inconclusive: nothing confirmed, but not every cell has an evidenced result. Coverage: ${gaps || "every cell recorded"}. ${outcomes}. ${error instanceof Error ? error.message : ''}`.trim();
        }
      }
    }

    const scope = scopeReport(await refresh());
    await note('note', `Scope report\n${scope.full}`);

    return {
      campaign,
      candidates: await deps.blackboard.listCandidates(ctx.orgId, campaignId),
      confirmed,
      summary: `${summary} Scope: ${scope.short}`,
      scope: scope.full,
    };
  } catch (error) {
    const nowIso = deps.clock.now().toISOString();
    await deps.campaigns.update(ctx.orgId, campaignId, { status: 'failed', closedAt: nowIso }, nowIso).catch(() => undefined);
    throw error;
  }
}
