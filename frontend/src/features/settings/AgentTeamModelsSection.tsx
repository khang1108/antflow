import {
  AGENT_TEAM_LABELS,
  AGENT_TEAMS,
  type AgentCatalogEntryDto,
  type AgentSettingDto,
  type AgentTeamDto,
  type UpdateAgentSettingInputDto,
} from '@/shared/api/campaignsApi';
import {
  type AvailableLlmModelProviderDto
} from '@/shared/api/integrationsApi';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { SettingRowControls } from "./team-models/SettingRowControls";
import { decodeModelKey } from "./team-models/settingDraft";

interface AgentTeamModelsSectionProps {
  providers: AvailableLlmModelProviderDto[];
  agents: AgentCatalogEntryDto[];
  settings: AgentSettingDto[];
  loaded: boolean;
  isOrgAdmin: boolean;
  onSaveSetting: (input: UpdateAgentSettingInputDto) => Promise<void>;
}

/**
 * Configures per-team defaults and expandable per-agent model overrides, effort ceilings,
 * and kill switches via `/security/agent-settings`. Writes are restricted to `org_admin`.
 */
export function AgentTeamModelsSection({
  providers,
  agents,
  settings,
  loaded,
  isOrgAdmin,
  onSaveSetting,
}: AgentTeamModelsSectionProps) {
  const [expanded, setExpanded] = useState<Partial<Record<AgentTeamDto, boolean>>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const byKey = new Map(settings.map((s) => [`${s.scopeKind}:${s.scopeId}`, s]));

  const handleSave = async (input: UpdateAgentSettingInputDto) => {
    const key = `${input.scopeKind}:${input.scopeId}`;
    setSavingKey(key);
    setError(null);
    try {
      await onSaveSetting(input);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update agent setting.');
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <section className="af-island space-y-4 p-5" data-testid="agent-team-models-section">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3.5">
        <div>
          <h2 className="text-xs font-semibold text-zinc-100">Agent Team Models &amp; Kill Switch</h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-400">Precedence: agent override &gt; team default &gt; org default. Disabling a team halts its agents.</p>
        </div>
        {!isOrgAdmin && (
          <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-[0.6875rem] text-zinc-400">
            View only (org_admin required)
          </span>
        )}
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {!loaded ? (
        <p className="text-xs text-zinc-400">Loading agent team configuration…</p>
      ) : null}

      <div className="space-y-3">
        {AGENT_TEAMS.map((team) => {
          const teamSetting = byKey.get(`team:${team}`);
          const teamAgents = agents.filter((a) => a.team === team);
          const isOpen = Boolean(expanded[team]);
          const teamDisabled = teamSetting?.enabled === false;

          return (
            <div key={team} className="af-subcard space-y-3 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <strong className="font-semibold text-zinc-100">{AGENT_TEAM_LABELS[team]}</strong>
                    <span className="font-mono text-[0.6875rem] text-zinc-500">{team}</span>
                  </div>
                  <p className="mt-0.5 text-[0.7rem] text-zinc-400">
                    {teamAgents.length} agent{teamAgents.length === 1 ? '' : 's'}
                    {teamDisabled && ' · Team disabled (overrides agent switches)'}
                  </p>
                </div>

                <SettingRowControls
                  scopeKey={`Team ${AGENT_TEAM_LABELS[team]}`}
                  saved={teamSetting}
                  inheritLabel="Org default"
                  providers={providers}
                  isOrgAdmin={isOrgAdmin}
                  busy={savingKey === `team:${team}`}
                  onSave={(draft) =>
                    handleSave({
                      scopeKind: 'team',
                      scopeId: team,
                      model: decodeModelKey(draft.modelKey),
                      effort: draft.effort || null,
                      enabled: draft.enabled,
                    })
                  }
                />
              </div>

              {teamAgents.length > 0 && (
                <div className="border-t border-dashed border-[var(--border-subtle)] pt-2">
                  <button
                    type="button"
                    onClick={() => setExpanded((prev) => ({ ...prev, [team]: !prev[team] }))}
                    className="inline-flex items-center gap-1.5 text-[0.72rem] font-medium text-zinc-300 hover:text-zinc-100"
                  >
                    {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    Per-agent overrides ({teamAgents.length})
                  </button>

                  {isOpen && (
                    <ul className="mt-2.5 space-y-2">
                      {teamAgents.map((agent) => {
                        const agentSetting = byKey.get(`agent:${agent.name}`);
                        return (
                          <li
                            key={agent.name}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#24242c] bg-[#121217] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-[0.72rem] text-zinc-100">{agent.name}</span>
                                <span className="text-[0.6875rem] text-zinc-500">base effort: {agent.effort}</span>
                              </div>
                              <div className="text-[0.6875rem] text-zinc-400">
                                Effective: {agent.setting.modelId ?? 'Org default'} ·{' '}
                                {agent.setting.enabled ? 'active' : `disabled by ${agent.setting.disabledBy ?? 'agent'}`}
                              </div>
                            </div>

                            <SettingRowControls
                              scopeKey={`Agent ${agent.name}`}
                              saved={agentSetting}
                              inheritLabel="Team default"
                              providers={providers}
                              isOrgAdmin={isOrgAdmin}
                              busy={savingKey === `agent:${agent.name}`}
                              onSave={(draft) =>
                                handleSave({
                                  scopeKind: 'agent',
                                  scopeId: agent.name,
                                  model: decodeModelKey(draft.modelKey),
                                  effort: draft.effort || null,
                                  enabled: draft.enabled,
                                })
                              }
                            />
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
