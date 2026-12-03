import { ForbiddenError, ValidationError } from '../../core/errors';
import type { AuditRepository } from '../../core/auditRepository';
import type { AgentDefinition, AgentTeam } from '../../contracts/playbook';

/**
 * Agent permissions (docs/plans/2026-12-02-agents-not-workers.md §3.3). An agent may only use the
 * tools its markdown lists; on top of that, two rules live in code so no markdown edit can lift them:
 *
 * - `HUMAN_GATED_SCOPES` are never callable by any agent. Push, PR, patch apply and containment
 *   apply run only after a human approves an `ApprovalRequest`.
 * - `TEAM_FORBIDDEN_SCOPES` is each team's ceiling: Red, Arbiter and Intel never write a worktree,
 *   and Intel never executes in a sandbox.
 *
 * Both are checked when definitions load (boot fails) and again on every scoped tool call.
 */
export const HUMAN_GATED_SCOPES: ReadonlySet<string> = new Set([
  'scm:branch:push',
  'scm:pr:create',
  'governance:patch:apply',
  'containment:action:apply',
]);

const TEAM_FORBIDDEN_SCOPES: Readonly<Record<AgentTeam, ReadonlySet<string>>> = {
  red: new Set(['workspace:worktree:write']),
  arbiter: new Set(['workspace:worktree:write']),
  intel: new Set(['workspace:worktree:write', 'sandbox:exec:run', 'sandbox:environment:try']),
  blue: new Set(),
};

/**
 * Action scope of every tool that has one. Tools outside this map (submit_* result tools,
 * finish_task, emit_*) only record the agent's own output and are limited by the allowlist alone.
 */
export const TOOL_ACTION_SCOPES: Readonly<Record<string, string>> = {
  get_context_pack: 'workspace:files:read',
  query_code_graph: 'workspace:files:read',
  list_repo_tree: 'workspace:files:read',
  search_code: 'workspace:files:read',
  read_file_slice: 'workspace:files:read',
  load_skill: 'workspace:files:read',
  run_in_sandbox: 'sandbox:exec:run',
  sandbox_http_probe: 'sandbox:exec:run',
  try_environment: 'sandbox:environment:try',
  submit_variants: 'sandbox:exec:run',
  apply_worktree_patch: 'workspace:worktree:write',
  edit_file_block: 'workspace:worktree:write',
  write_new_file: 'workspace:worktree:write',
  query_traffic: 'monitoring:traffic:read',
  propose_containment: 'containment:action:propose',
  submit_approval_gate: 'governance:approval:request',
  blackboard_read: 'redteam:blackboard:read',
  blackboard_write: 'redteam:blackboard:write',
  record_cell_result: 'redteam:blackboard:write',
  register_principal_recipe: 'redteam:blackboard:write',
  register_hypothesis: 'redteam:blackboard:write',
  submit_trigger_assessment: 'redteam:blackboard:write',
  spawn_agent: 'redteam:agent:spawn',
  submit_candidate: 'redteam:candidate:submit',
  submit_verdict: 'redteam:verdict:submit',
  propose_skill_edit: 'redteam:skill:propose',
  record_target_note: 'redteam:skill:propose',
};

/** Tools that only record the agent's own output and are bounded by its frontmatter allowlist alone. */
export const UNSCOPED_AGENT_TOOLS: ReadonlySet<string> = new Set([
  'emit_digest',
  'emit_review',
  'emit_verdict',
  'finish_task',
  'report_unpatchable',
  'submit_regression_test',
  'submit_remediation_plan',
  'submit_root_cause',
]);

export interface AgentActor {
  name: string;
  team: AgentTeam;
}

/** Audit principal of an agent. Agents are not humans and never hold a human's id. */
export function agentPrincipalId(agentName: string): string {
  return `agent:${agentName}`;
}

export function actorOf(definition: AgentDefinition): AgentActor {
  return { name: definition.frontmatter.name, team: definition.frontmatter.team };
}

/** Why `team` may not act under `actionScope`, or null when it may. */
export function scopeRefusal(team: AgentTeam, actionScope: string): string | null {
  if (HUMAN_GATED_SCOPES.has(actionScope)) return `'${actionScope}' only runs after a human approval`;
  if (TEAM_FORBIDDEN_SCOPES[team].has(actionScope)) return `team '${team}' may never act under '${actionScope}'`;
  return null;
}

/** Load-time check: every listed tool must be known, never human-gated, and within its team's ceiling. */
export function assertWithinTeamCeiling(definition: AgentDefinition): void {
  const { name, team, tools } = definition.frontmatter;
  for (const tool of tools) {
    if (HUMAN_GATED_SCOPES.has(tool)) {
      throw new ValidationError(
        `${definition.sourcePath}: agent '${name}' lists human-gated tool '${tool}', which only runs after a human approval`,
      );
    }
    const scope = TOOL_ACTION_SCOPES[tool];
    if (scope !== undefined) {
      const refusal = scopeRefusal(team, scope);
      if (refusal) {
        throw new ValidationError(`${definition.sourcePath}: agent '${name}' lists tool '${tool}', but ${refusal}`);
      }
      continue;
    }
    if (!UNSCOPED_AGENT_TOOLS.has(tool)) {
      throw new ValidationError(`${definition.sourcePath}: agent '${name}' lists unknown tool '${tool}'`);
    }
  }
}

/** Run-time check that a run only receives tools its definition lists (plus the harness's own `finish_task`). */
export function assertToolsAllowlisted(definition: AgentDefinition, toolNames: readonly string[], harnessTools: readonly string[] = []): void {
  const allowed = new Set([...definition.frontmatter.tools, ...harnessTools]);
  const extra = toolNames.filter((name) => !allowed.has(name));
  if (extra.length > 0) {
    throw new ForbiddenError(`Agent '${definition.frontmatter.name}' was handed tool(s) it does not list: ${extra.join(', ')}`);
  }
}

export interface AgentScopeCheck {
  orgId: string;
  correlationId: string;
  auditRepository: AuditRepository;
}

export interface AgentScopeParams {
  actionScope: string;
  targetType: string;
  targetId: string;
}

/**
 * Call-time check for one scoped action. Audits the allow as well as the refusal, so the trail
 * shows what every agent did, not only what it was refused.
 */
export async function enforceAgentScope(check: AgentScopeCheck, actor: AgentActor, params: AgentScopeParams): Promise<void> {
  const ctx = { orgId: check.orgId, actorId: agentPrincipalId(actor.name), correlationId: check.correlationId };
  const refusal = scopeRefusal(actor.team, params.actionScope);
  await check.auditRepository.append(ctx, {
    action: params.actionScope,
    targetType: params.targetType,
    targetId: params.targetId,
    outcome: refusal ? 'denied' : 'success',
    ...(refusal ? { evidence: { reason: refusal, team: actor.team } } : {}),
  });
  if (refusal) throw new ForbiddenError(`Agent '${actor.name}': ${refusal}`);
}
