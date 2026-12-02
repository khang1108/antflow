import type { AuditRepository } from '../../core/auditRepository';
import type { RequestContext } from '../../core/context';
import { ConflictError, ForbiddenError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security/ports';
import { AGENT_TEAMS, type AgentDefinition, type AgentTeam } from '../../contracts/playbook';
import type { LlmReasoningEffort, ModelResolver, ModelSelection, ResolvedModel } from '../../integrations/llm/modelRegistry';
import type { OrganizationRepository } from '../auth/organization.repository';
import type { AgentSetting, AgentSettingsRepository } from './agentSettings.repository';
import { updateAgentSettingSchema } from './agentSettings.schemas';

/** The agent, or its whole team, is switched off by an org admin. Steps turn this into `needs_human`. */
export class AgentDisabledError extends ConflictError {
  constructor(readonly agentName: string, readonly team: AgentTeam, readonly scope: 'team' | 'agent') {
    super(scope === 'team' ? `Team '${team}' is disabled, so agent '${agentName}' cannot run` : `Agent '${agentName}' is disabled`);
  }
}

/** What an agent needs to resolve its model: its name, team and requested effort. */
export interface AgentRef {
  name: string;
  team: AgentTeam;
  effort?: LlmReasoningEffort;
}

export function agentRefOf(definition: AgentDefinition): AgentRef {
  return { name: definition.frontmatter.name, team: definition.frontmatter.team, effort: definition.frontmatter.effort };
}

/** Resolves an agent's model (agent override -> team -> org default); throws `AgentDisabledError` when switched off. */
export type AgentModelResolver = (orgId: string, agent: AgentRef) => Promise<ResolvedModel>;

export interface EffectiveAgentSetting {
  model: ModelSelection | null;
  effortCeiling: LlmReasoningEffort | null;
  enabled: boolean;
  disabledBy: 'team' | 'agent' | null;
}

/** Pure resolution order (spec §3.4): agent override, then team default; disabled at either level wins. */
export function effectiveAgentSetting(settings: readonly AgentSetting[], agent: Pick<AgentRef, 'name' | 'team'>): EffectiveAgentSetting {
  const team = settings.find((s) => s.scopeKind === 'team' && s.scopeId === agent.team);
  const own = settings.find((s) => s.scopeKind === 'agent' && s.scopeId === agent.name);
  const disabledBy = team && !team.enabled ? 'team' : own && !own.enabled ? 'agent' : null;
  return {
    model: own?.model ?? team?.model ?? null,
    effortCeiling: own?.effort ?? team?.effort ?? null,
    enabled: disabledBy === null,
    disabledBy,
  };
}

export interface AgentSettingsServiceDeps {
  repo: AgentSettingsRepository;
  organizations: Pick<OrganizationRepository, 'getPrincipalById'>;
  audits: AuditRepository;
  clock: Clock;
  resolveModel: ModelResolver;
  assertSelectableModel(orgId: string, selection: ModelSelection): Promise<void>;
  /** Shipped agent names, to reject an override for an agent that does not exist. */
  agentNames: () => ReadonlySet<string>;
}

export function createAgentSettingsService(deps: AgentSettingsServiceDeps) {
  async function requireAdmin(ctx: RequestContext): Promise<void> {
    const principal = await deps.organizations.getPrincipalById(ctx.orgId, ctx.actorId);
    if (!principal || principal.isActive === false || !principal.roles.includes('org_admin')) {
      throw new ForbiddenError('Only an organization admin (org_admin) may change agent models or switch agents off');
    }
  }

  const resolveAgentModel: AgentModelResolver = async (orgId, agent) => {
    const effective = effectiveAgentSetting(await deps.repo.listByOrg(orgId), agent);
    if (!effective.enabled) throw new AgentDisabledError(agent.name, agent.team, effective.disabledBy!);
    return deps.resolveModel(orgId, effective.model, agent.effort, effective.effortCeiling ?? undefined);
  };

  return {
    resolveAgentModel,

    async isEnabled(orgId: string, agent: Pick<AgentRef, 'name' | 'team'>): Promise<boolean> {
      return effectiveAgentSetting(await deps.repo.listByOrg(orgId), agent).enabled;
    },

    async list(ctx: RequestContext): Promise<AgentSetting[]> {
      return deps.repo.listByOrg(ctx.orgId);
    },

    async update(ctx: RequestContext, raw: unknown): Promise<AgentSetting> {
      const input = updateAgentSettingSchema.parse(raw);
      await requireAdmin(ctx);
      if (input.scopeKind === 'team' && !(AGENT_TEAMS as readonly string[]).includes(input.scopeId)) {
        throw new ValidationError(`Unknown team '${input.scopeId}'`);
      }
      if (input.scopeKind === 'agent' && !deps.agentNames().has(input.scopeId)) {
        throw new ValidationError(`Unknown agent '${input.scopeId}'`);
      }
      if (input.model) await deps.assertSelectableModel(ctx.orgId, input.model);
      const setting: AgentSetting = {
        scopeKind: input.scopeKind,
        scopeId: input.scopeId,
        model: input.model,
        effort: input.effort,
        enabled: input.enabled,
        updatedBy: ctx.actorId,
        updatedAt: deps.clock.now().toISOString(),
      };
      await deps.repo.upsert(ctx.orgId, setting);
      await deps.audits.append(ctx, {
        action: 'agent.settings.updated',
        targetType: `agent_${input.scopeKind}`,
        targetId: input.scopeId,
        outcome: 'success',
        evidence: { modelId: input.model?.modelId ?? null, effort: input.effort, enabled: input.enabled },
      });
      return setting;
    },
  };
}

export type AgentSettingsService = ReturnType<typeof createAgentSettingsService>;
