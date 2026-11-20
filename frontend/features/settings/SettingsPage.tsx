import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, Save, Trash2 } from 'lucide-react';
import type { RuntimeDiagnostics } from '@contracts/index';
import { getRuntimeDiagnostics } from '@/shared/bridge/desktopClient';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useWorkforceStore } from '@/store/useWorkforceStore';

export function SettingsPage() {
  const organization = useWorkforceStore((s) => s.organization);
  const principal = useWorkforceStore((s) => s.principal);
  const updateWorkspaceProfile = useWorkforceStore((s) => s.updateWorkspaceProfile);
  const clearWorkspaceData = useWorkforceStore((s) => s.clearWorkspaceData);
  const signOut = useWorkforceStore((s) => s.signOut);

  const [orgName, setOrgName] = useState(organization.name);
  const [principalName, setPrincipalName] = useState(principal.displayName);
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics | null>(null);

  useEffect(() => {
    void getRuntimeDiagnostics().then(setDiagnostics);
  }, []);

  const handleSaveProfile = (event: FormEvent) => {
    event.preventDefault();
    updateWorkspaceProfile({ orgName, principalName });
  };

  return (
    <div>
      <PageHeader
        title="Settings & integrations"
        subtitle="Workspace identity, runtime diagnostics, persistence mode, and security boundaries."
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear local data
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
          <h2 className="mb-4 text-sm font-semibold text-[#edf3ff]">
            Workspace & Accountable Owner
          </h2>
          <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#8898b3]">Organization name</span>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#8898b3]">Accountable human</span>
              <input
                type="text"
                value={principalName}
                onChange={(e) => setPrincipalName(e.target.value)}
                className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
              />
            </label>
            <div className="flex items-center justify-between rounded-lg border border-[#1c2a42] bg-[#121e34]/60 px-3 py-2 text-[11px]">
              <span className="text-[#8898b3]">Auth source</span>
              <span className="font-mono text-[#d9e4f4]">{principal.authSource}</span>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3.5 py-2 text-xs font-semibold text-[#0a1020] hover:bg-[#fb923c]"
            >
              <Save className="h-3.5 w-3.5" />
              Save workspace
            </button>
          </form>
        </section>

        <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
          <h2 className="mb-4 text-sm font-semibold text-[#edf3ff]">
            Runtime & Control Plane
          </h2>
          <div className="divide-y divide-[#1c2a42] text-xs">
            <div className="flex items-center justify-between py-3">
              <span className="text-[#8192aa]">Host shell</span>
              <strong className="font-mono text-[#d9e4f4]">
                {diagnostics?.mode ?? 'loading...'} ({diagnostics?.platform ?? 'linux'})
              </strong>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-[#8192aa]">App version</span>
              <strong className="font-mono text-[#d9e4f4]">
                {diagnostics?.appVersion ?? '—'}
              </strong>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-[#8192aa]">Persistence</span>
              <strong className="font-mono text-[#d9e4f4]">
                {diagnostics?.persistenceMode ?? 'demo_local_storage'}
              </strong>
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-[#8192aa]">Codex runtime adapter</span>
              <StatusPill status={diagnostics?.codexStatus ?? 'not_connected'} />
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-[#8192aa]">GitHub integration</span>
              <StatusPill status={diagnostics?.githubStatus ?? 'not_connected'} />
            </div>
          </div>
        </section>

        <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5 text-xs leading-relaxed text-[#aabbd0]">
          <h2 className="mb-3 text-sm font-semibold text-[#edf3ff]">
            Security & isolation boundaries
          </h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              Electron renderer runs with <code className="font-mono">contextIsolation: true</code>,{' '}
              <code className="font-mono">sandbox: true</code>, and{' '}
              <code className="font-mono">nodeIntegration: false</code>.
            </li>
            <li>
              IPC payloads are validated with Zod schemas at the trust boundary before any
              control-plane execution.
            </li>
            <li>
              SQLite storage (Milestone 1), Codex adapter (Milestone 2), Git worktree isolation
              (Milestone 3), and policy-bound approvals (Milestone 4) are cleanly separated from
              the renderer.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
