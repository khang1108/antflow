import { execFile } from 'node:child_process';
import { skillOverrideResolver, type SkillVersionsRepository } from '../../skills/skillVersions.repository';
import { promisify } from 'node:util';
import type { AuditRepository } from '../../../core/auditRepository';
import type { RequestContext } from '../../../core/context';
import type { Clock } from '../../../core/security/ports';
import type { SecurityCodeGraph, FleetKnowledgeGraph } from '../../../engine/code-graph';
import type { FleetGraphService } from '../../../platform/fleet/fleetGraph.service';
import { buildSafeChildEnv, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import type { IncidentBlackboard } from './incidentBlackboard';
import type { BestEffortCostTelemetry } from '../../../integrations/llm/costRecorder';
import { GIT_SAFE_ARGS } from '../../../platform/targets/targetRegistry';
import type { AgentModelResolver } from '../../../platform/agents/agentSettings.service';
import type { AgentActor } from '../agentPermissions';
import { probeSandboxHttp, type ScenarioRuntime } from '../../roles/arbiter/arbiter';
import type { ContextPack, ContextPackRoundInput } from './contextPack';
import type { ExploitSubject } from '../exploitSubject';
import { createSecurityTools } from '../tools';
import { substitutePrincipalsInRequests, type TestPrincipalMap } from '../principals';

const run = promisify(execFile);

export async function gitExec(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', [...GIT_SAFE_ARGS, ...args], {
    cwd,
    env: buildSafeChildEnv(),
    timeout: 15_000,
    maxBuffer: 16 * 1024 * 1024,
    encoding: 'utf8',
  });
  return stdout;
}

export interface StepLike {
  toolCalls: readonly unknown[];
  toolResults: readonly unknown[];
}

interface CallLike {
  toolCallId: string;
  toolName: string;
  input: unknown;
}

interface ResultLike {
  toolCallId: string;
  toolName: string;
  output: unknown;
  isError?: boolean;
}

export function successfulCalls(
  steps: readonly StepLike[],
  toolName: string,
): Array<{ input: unknown; output: unknown }> {
  const calls = steps.flatMap((step) => step.toolCalls as readonly CallLike[]);
  const results = steps.flatMap((step) => step.toolResults as readonly ResultLike[]);
  return calls
    .filter((call) => call.toolName === toolName)
    .flatMap((call) => {
      const result = results.find((candidate) => candidate.toolCallId === call.toolCallId);
      return result && !result.isError ? [{ input: call.input, output: result.output }] : [];
    });
}

export function isBudgetError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

export interface EngagementAgentDeps {
  auditRepository: AuditRepository;
  clock: Clock;
  resolveAgentModel: AgentModelResolver;
  fleetGraphService?: Pick<FleetGraphService, 'getFleetGraph'>;
  fleetGraphProvider?: (orgId: string) => Promise<FleetKnowledgeGraph> | FleetKnowledgeGraph;
  /** Org-approved skill versions served by `load_skill` (design §10.2). */
  skillVersions?: Pick<SkillVersionsRepository, 'latestApproved'>;
}

export interface EngagementAgentRuntime {
  ctx: RequestContext;
  incidentId: string;
  sessionId: string;
  targetId: string;
  appRoot: string;
  baseBranch: string;
  findingId: string;
  findingKey: string;
  subject: ExploitSubject;
  codeGraph: SecurityCodeGraph;
  sourceRoots?: readonly string[];
  envFile?: string;
  envOverrides?: Readonly<Record<string, string>>;
  scenarioRuntime: ScenarioRuntime;
  blackboard: IncidentBlackboard;
  getRounds: () => readonly ContextPackRoundInput[];
  /** Sandbox for the agent's own tool runs, cost-recorded under the agent's name. */
  sandboxFor: (agentName: string) => SandboxExecutor;
  costRecorder?: BestEffortCostTelemetry;
  envFilePath?: string;
  /** The target's own `runtime.testCommand`; the Blue team runs it to keep or drop a regression test. */
  testCommand?: string;
  /**
   * Declared test principals. Agents only ever see `{{principal:<name>}}` placeholders
   * (`maskPrincipalValues`); probes substitute the real headers at send time.
   */
  principals?: TestPrincipalMap;
  redactor: SecretRedactor;
  abortSignal?: AbortSignal;
}

export async function buildEngagementAgentTools(
  deps: EngagementAgentDeps,
  runtime: EngagementAgentRuntime,
  agent: AgentActor,
  contextPack?: ContextPack,
) {
  const sandbox = runtime.sandboxFor(agent.name);
  const fleetGraphProvider = deps.fleetGraphProvider
    ? () => deps.fleetGraphProvider!(runtime.ctx.orgId)
    : deps.fleetGraphService
      ? async () => (await deps.fleetGraphService!.getFleetGraph(runtime.ctx.orgId)).fleet
      : undefined;
  return createSecurityTools({
    orgId: runtime.ctx.orgId,
    agent,
    sessionId: runtime.sessionId,
    workspaceRoot: runtime.appRoot,
    codeGraph: runtime.codeGraph,
    auditRepository: deps.auditRepository,
    clock: deps.clock,
    sandboxExecutor: sandbox,
    secretRedactor: runtime.redactor,
    sandboxEnvFilePath: runtime.envFilePath,
    findingWorktrees: new Map([[runtime.findingKey, runtime.appRoot]]),
    contextPack,
    ...(fleetGraphProvider ? { fleetGraphProvider } : {}),
    ...(deps.skillVersions ? { resolveSkillOverride: skillOverrideResolver(deps.skillVersions, runtime.ctx.orgId) } : {}),
    httpProber: ({ requests }) =>
      probeSandboxHttp(
        sandbox,
        runtime.appRoot,
        {
          requests: runtime.principals ? substitutePrincipalsInRequests(requests, runtime.principals) : requests,
          runtime: runtime.scenarioRuntime,
        },
        { redactor: runtime.redactor },
      ),
  });
}
