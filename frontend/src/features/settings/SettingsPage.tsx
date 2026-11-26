import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, Save, Trash2 } from 'lucide-react';
import { ZodError } from 'zod';
import {
  integrationsApi,
  type AvailableLlmModelProviderDto,
} from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useWorkforceStore } from '@/store/useWorkforceStore';

const INPUT_CLASS =
  'h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 outline-none focus:border-zinc-600 disabled:cursor-not-allowed disabled:opacity-50';

export function SettingsPage() {
  const authSession = useWorkforceStore((s) => s.authSession);
  const organization = useWorkforceStore((s) => s.organization);
  const principal = useWorkforceStore((s) => s.principal);
  const updateWorkspaceProfile = useWorkforceStore((s) => s.updateWorkspaceProfile);
  const clearWorkspaceData = useWorkforceStore((s) => s.clearWorkspaceData);
  const signOut = useWorkforceStore((s) => s.signOut);

  const [orgNameDraft, setOrgNameDraft] = useState<string | null>(null);
  const [principalNameDraft, setPrincipalNameDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [availableProviders, setAvailableProviders] = useState<AvailableLlmModelProviderDto[]>([]);
  const [modelsLoaded, setModelsLoaded] = useState(false);

  const roles = authSession?.principal.roles ?? [];
  const isOrgAdmin = roles.includes('org_admin');

  const orgName = orgNameDraft ?? organization.name;
  const principalName = principalNameDraft ?? principal.displayName;
  const orgChanged = isOrgAdmin && orgName.trim() !== organization.name;
  const displayNameChanged = principalName.trim() !== principal.displayName;
  const hasChanges = orgChanged || displayNameChanged;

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
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        subtitle="Workspace profile, assigned roles, and organization-approved AI models."
        actions={
          <>
            <Button variant="secondary" onClick={() => void signOut()}>
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </Button>
            <Button variant="danger" onClick={clearWorkspaceData}>
              <Trash2 className="h-3.5 w-3.5" />
              Clear local data
            </Button>
          </>
        }
      />

      <form
        onSubmit={(event) => void handleSaveProfile(event)}
        className="space-y-4 rounded-lg border border-zinc-800 bg-[#111114] p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div>
            <h2 className="text-xs font-semibold text-zinc-100">Account &amp; Workspace</h2>
            <p className="mt-0.5 text-[0.75rem] text-zinc-500">
              Identity and permissions within {organization.name}.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {roles.map((role) => (
              <span
                key={role}
                className="rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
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

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          <label className="block space-y-1">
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
              <span className="block text-[0.6875rem] text-zinc-500">
                Only org_admin can rename the organization.
              </span>
            )}
          </label>
          <label className="block space-y-1">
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

        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={saving || !hasChanges}>
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving…' : 'Save profile'}
          </Button>
        </div>
      </form>

      <section className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4">
        <div className="border-b border-zinc-800/80 pb-3">
          <h2 className="text-xs font-semibold text-zinc-100">Available AI Models</h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-500">
            Models enabled by your organization administrator for Digital Workers.
          </p>
        </div>

        {!modelsLoaded ? (
          <p className="text-xs text-zinc-500">Loading available models…</p>
        ) : availableProviders.length === 0 ? (
          <p className="rounded-md border border-dashed border-zinc-800 bg-[#09090b] px-4 py-3 text-xs text-zinc-500">
            No AI models are enabled for your organization yet. Contact your administrator to
            configure AI providers.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {availableProviders.map((provider) => (
              <div
                key={provider.id}
                className="space-y-2 rounded-md border border-zinc-800 bg-[#09090b] p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="font-medium text-zinc-100">{provider.displayName}</strong>
                  <span className="font-mono text-[0.6875rem] text-zinc-500">{provider.provider}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {provider.models.map((model) => (
                    <span
                      key={model}
                      className="rounded border border-zinc-800 bg-[#111114] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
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
