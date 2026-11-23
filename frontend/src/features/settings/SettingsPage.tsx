import { useEffect, useState, type FormEvent } from 'react';
import { Cpu, LogOut, Save, ShieldCheck, Trash2 } from 'lucide-react';
import {
  integrationsApi,
  type AvailableLlmModelProviderDto,
} from '@/shared/api/integrationsApi';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useWorkforceStore } from '@/store/useWorkforceStore';

export function SettingsPage() {
  const authSession = useWorkforceStore((s) => s.authSession);
  const organization = useWorkforceStore((s) => s.organization);
  const principal = useWorkforceStore((s) => s.principal);
  const updateWorkspaceProfile = useWorkforceStore((s) => s.updateWorkspaceProfile);
  const clearWorkspaceData = useWorkforceStore((s) => s.clearWorkspaceData);
  const signOut = useWorkforceStore((s) => s.signOut);

  const [orgName, setOrgName] = useState(organization.name);
  const [principalName, setPrincipalName] = useState(principal.displayName);
  const [availableProviders, setAvailableProviders] = useState<AvailableLlmModelProviderDto[]>([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);

  const roles = authSession?.principal.roles ?? [];

  useEffect(() => {
    let cancelled = false;
    void integrationsApi
      .listAvailableModels()
      .then((res) => {
        if (!cancelled) {
          setAvailableProviders(res.providers);
          setModelsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setModelsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveProfile = (event: FormEvent) => {
    event.preventDefault();
    updateWorkspaceProfile({ orgName, principalName });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        subtitle="Workspace profile, assigned roles, and available AI models."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#26344c] bg-[#121e34] px-3.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#1c2a43]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
            <button
              type="button"
              onClick={clearWorkspaceData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dc2626] bg-[#dc2626] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#ef4444]"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear local data
            </button>
          </div>
        }
      />

      {/* Profile & Role Summary */}
      <form
        onSubmit={handleSaveProfile}
        className="space-y-4 rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#9f8cff]" />
            <div>
              <h2 className="text-sm font-semibold text-[#edf3ff]">Account &amp; Workspace</h2>
              <p className="text-[11px] text-[#7f92ad]">
                Your identity and permissions within {organization.name}.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((role) => (
              <span
                key={role}
                className="rounded-md bg-[#182845] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#9cc2ff]"
              >
                {role}
              </span>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#8898b3]">Organization Name</span>
            <input
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#8898b3]">Display Name</span>
            <input
              value={principalName}
              onChange={(e) => setPrincipalName(e.target.value)}
              className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
            />
          </label>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#a28cff] bg-[#a28cff] px-3.5 py-2 text-xs font-semibold text-[#141329] hover:bg-[#b4a4ff]"
          >
            <Save className="h-3.5 w-3.5" />
            Save profile
          </button>
        </div>
      </form>

      {/* Available AI Models (Secret-Blind Read-Only) */}
      <section className="space-y-3 rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#5a8dee]" />
            <div>
              <h2 className="text-sm font-semibold text-[#edf3ff]">Available AI Models</h2>
              <p className="text-[11px] text-[#7f92ad]">
                Models enabled by your organization administrator for customizing Digital Workers.
              </p>
            </div>
          </div>
        </div>

        {!modelsLoaded ? (
          <p className="text-xs text-[#7f92ad]">Loading available models…</p>
        ) : availableProviders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#26344c] bg-[#0b1322] px-4 py-3 text-xs text-[#7f92ad]">
            No AI models are enabled for your organization yet. Contact your organization administrator to enable AI providers.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {availableProviders.map((provider) => (
              <div
                key={provider.id}
                className="space-y-2 rounded-xl border border-[#23324d] bg-[#0b1322] p-3.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-[#edf3ff]">{provider.displayName}</strong>
                  <span className="rounded bg-[#182845] px-2 py-0.5 font-mono text-[10px] text-[#9cc2ff]">
                    {provider.provider}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {provider.models.map((model) => (
                    <span
                      key={model}
                      className="rounded-md border border-[#26344c] bg-[#121e34] px-2 py-0.5 font-mono text-[10px] text-[#cfdcf0]"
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
  );
}
