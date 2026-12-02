import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Save, Trash2 } from 'lucide-react';
import { ZodError } from 'zod';
import {
  campaignsApi,
  type AgentCatalogEntryDto,
  type AgentSettingDto,
  type UpdateAgentSettingInputDto,
} from '@/shared/api/campaignsApi';
import {
  integrationsApi,
  type AvailableLlmModelProviderDto,
} from '@/shared/api/integrationsApi';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useAppStore } from '@/store/useAppStore';
import { AgentTeamModelsSection } from './AgentTeamModelsSection';

const INPUT_CLASS = 'af-capsule-input w-full';

export function SettingsPage() {
  const authSession = useAppStore((s) => s.authSession);
  const organization = useAppStore((s) => s.organization);
  const principal = useAppStore((s) => s.principal);
  const updateWorkspaceProfile = useAppStore((s) => s.updateWorkspaceProfile);
  const clearWorkspaceData = useAppStore((s) => s.clearWorkspaceData);

  const [orgNameDraft, setOrgNameDraft] = useState<string | null>(null);
  const [principalNameDraft, setPrincipalNameDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [availableProviders, setAvailableProviders] = useState<AvailableLlmModelProviderDto[]>([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [agents, setAgents] = useState<AgentCatalogEntryDto[]>([]);
  const [agentSettings, setAgentSettings] = useState<AgentSettingDto[]>([]);
  const [agentSettingsLoaded, setAgentSettingsLoaded] = useState(false);
  const showToast = useAppStore((s) => s.showToast);

  const roles = authSession?.principal.roles ?? [];
  const isOrgAdmin = roles.includes('org_admin');

  const orgName = orgNameDraft ?? organization.name;
  const principalName = principalNameDraft ?? principal.displayName;
  const orgChanged = isOrgAdmin && orgName.trim() !== organization.name;
  const displayNameChanged = principalName.trim() !== principal.displayName;
  const hasChanges = orgChanged || displayNameChanged;

  const refreshAgentSettings = useCallback(async () => {
    const [agentRes, settingsRes] = await Promise.all([
      campaignsApi.listAgents(),
      campaignsApi.listAgentSettings(),
    ]);
    setAgents(agentRes.agents);
    setAgentSettings(settingsRes.settings);
    setAgentSettingsLoaded(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([
      integrationsApi.listAvailableModels(),
      campaignsApi.listAgents(),
      campaignsApi.listAgentSettings(),
    ]).then(([modelsRes, agentsRes, settingsRes]) => {
      if (cancelled) return;
      if (modelsRes.status === 'fulfilled') setAvailableProviders(modelsRes.value.providers);
      setModelsLoaded(true);
      if (agentsRes.status === 'fulfilled') setAgents(agentsRes.value.agents);
      if (settingsRes.status === 'fulfilled') setAgentSettings(settingsRes.value.settings);
      setAgentSettingsLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveAgentSetting = async (input: UpdateAgentSettingInputDto) => {
    await campaignsApi.updateAgentSetting(input);
    await refreshAgentSettings();
    showToast(`Saved settings for ${input.scopeKind} ${input.scopeId}.`);
  };

  const handleSaveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !hasChanges) return;

    setSaveError(null);
    setSaving(true);
    try {
      await updateWorkspaceProfile({ orgName, principalName });
      setOrgNameDraft(null);
      setPrincipalNameDraft(null);
    } catch (err) {
      if (err instanceof ZodError) {
        setSaveError(err.issues[0]?.message ?? 'Please check your profile inputs.');
      } else if (err instanceof Error) {
        setSaveError(err.message);
      } else {
        setSaveError('Failed to save workspace profile.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        subtitle="Workspace profile, assigned roles, and organization-approved AI models."
        actions={
          <Button variant="danger" onClick={clearWorkspaceData}>
            <Trash2 className="h-3.5 w-3.5" />
            Clear local data
          </Button>
        }
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        {/* Left Island: Account & Workspace */}
        <form
          onSubmit={(event) => void handleSaveProfile(event)}
          className="af-island space-y-4 p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-4">
            <div className="flex min-w-0 items-center gap-3">
              <Avatar initials={principal.initials} size="md" />
              <div className="min-w-0">
                <h2 className="text-xs font-semibold text-zinc-100">Account &amp; Workspace</h2>
                <p className="mt-0.5 truncate text-[0.75rem] text-zinc-400">
                  Identity and permissions within {organization.name}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {roles.map((role) => (
                <span
                  key={role}
                  className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
                >
                  {role}
                </span>
              ))}
            </div>
          </div>

          {saveError && (
            <InlineAlert tone="danger" title="Could not save profile">
              {saveError}
            </InlineAlert>
          )}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[0.75rem] font-medium text-zinc-400">Organization Name</span>
              <input
                value={orgName}
                onChange={(e) => {
                  setSaveError(null);
                  setOrgNameDraft(e.target.value);
                }}
                disabled={!isOrgAdmin || saving}
                className={INPUT_CLASS}
              />
              {!isOrgAdmin && (
                <span className="block text-[0.6875rem] text-zinc-400">
                  Only org_admin can rename the organization.
                </span>
              )}
            </label>
            <label className="block space-y-1.5">
              <span className="text-[0.75rem] font-medium text-zinc-400">Display Name</span>
              <input
                value={principalName}
                onChange={(e) => {
                  setSaveError(null);
                  setPrincipalNameDraft(e.target.value);
                }}
                disabled={saving}
                className={INPUT_CLASS}
              />
            </label>
          </div>

          <div className="flex justify-end border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
            <Button type="submit" variant="primary" disabled={saving || !hasChanges}>
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving…' : 'Save profile'}
            </Button>
          </div>
        </form>

        {/* Right Island: Available AI Models */}
        <section className="af-island space-y-4 p-5">
          <div className="border-b border-dashed border-[var(--border-subtle-strong)] pb-3.5">
            <h2 className="text-xs font-semibold text-zinc-100">Available AI Models</h2>
            <p className="mt-0.5 text-[0.75rem] text-zinc-400">
              Models enabled by your organization administrator for AI agents.
            </p>
          </div>

          {!modelsLoaded ? (
            <p className="text-xs text-zinc-400">Loading available models…</p>
          ) : availableProviders.length === 0 ? (
            <p className="af-subcard border-dashed px-4 py-4 text-xs text-zinc-400">
              No AI models are enabled for your organization yet. Contact your administrator to
              configure AI providers.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {availableProviders.map((provider) => (
                <div
                  key={provider.id}
                  className="af-subcard space-y-2 p-3.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <strong className="font-semibold text-zinc-100">{provider.displayName}</strong>
                    <span className="rounded-full border border-[var(--border-input)] bg-[#121217] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                      {provider.provider}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {provider.models.map((model) => (
                      <span
                        key={model}
                        className="rounded-full border border-[var(--border-input)] bg-[#121217] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
                      >
                        {model}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

        </section>
      </div>

      <AgentTeamModelsSection
        providers={availableProviders}
        agents={agents}
        settings={agentSettings}
        loaded={agentSettingsLoaded}
        isOrgAdmin={isOrgAdmin}
        onSaveSetting={handleSaveAgentSetting}
      />
    </div>
  );
}
