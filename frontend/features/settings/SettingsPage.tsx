import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, RefreshCw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import type { RuntimeDiagnostics } from '@contracts/index';
import { securityApi } from '@/shared/api/securityApi';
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
  const securityHealth = useWorkforceStore((s) => s.security.health);
  const setSecurityHealth = useWorkforceStore((s) => s.setSecurityHealth);

  const [orgName, setOrgName] = useState(organization.name);
  const [principalName, setPrincipalName] = useState(principal.displayName);
  const [diagnostics, setDiagnostics] = useState<RuntimeDiagnostics | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthUnavailable, setHealthUnavailable] = useState(false);

  const fetchSecurityHealth = async () => {
    setHealthLoading(true);
    setHealthUnavailable(false);
    try {
      const health = await securityApi.getHealth();
      setSecurityHealth(health);
    } catch {
      setHealthUnavailable(true);
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void getRuntimeDiagnostics().then((res) => {
      if (!cancelled) {
        setDiagnostics(res);
      }
    });
    void securityApi
      .getHealth()
      .then((health) => {
        if (!cancelled) {
          setSecurityHealth(health);
          setHealthUnavailable(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHealthUnavailable(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [setSecurityHealth]);

  const handleSaveProfile = (event: FormEvent) => {
    event.preventDefault();
    updateWorkspaceProfile({ orgName, principalName });
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings & integrations"
        subtitle="Workspace identity, runtime diagnostics, and honest AntFlow integration health."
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

      {/* AntFlow Live Integration Health (U09 — Read-Only, Secret-Blind) */}
      <section className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#5a8dee]" />
            <h2 className="text-sm font-semibold text-[#edf3ff]">
              AntFlow Integration Health (Read-Only)
            </h2>
          </div>
          <button
            type="button"
            disabled={healthLoading}
            onClick={() => void fetchSecurityHealth()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c3f61] bg-[#13223b] px-2.5 py-1 text-[11px] font-medium text-[#b4c6e0] hover:bg-[#1b2e4f] disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${healthLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {healthUnavailable ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            Backend <code>/api/v1/security/health</code> is not reachable — status:{' '}
            <strong>not_connected</strong>.
          </div>
        ) : securityHealth ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-[#23324d] bg-[#0b1322] p-3.5 text-xs">
              <div className="mb-1.5 font-semibold text-[#edf3ff]">LLM Providers</div>
              <div className="space-y-1 font-mono text-[11px] text-[#9ab0cf]">
                <div>Fast: {securityHealth.llm.fast || 'not_connected'}</div>
                <div>Strong: {securityHealth.llm.strong || 'not_connected'}</div>
              </div>
            </div>

            <div className="rounded-xl border border-[#23324d] bg-[#0b1322] p-3.5 text-xs">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold text-[#edf3ff]">Docker Sandbox</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    securityHealth.docker.available
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {securityHealth.docker.available ? 'connected' : 'docker_unavailable'}
                </span>
              </div>
              <div className="font-mono text-[11px] text-[#9ab0cf]">
                Image: {securityHealth.docker.image}
              </div>
              {securityHealth.docker.message && (
                <p className="mt-1 text-[11px] text-[#7f92ad]">
                  {securityHealth.docker.message}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[#23324d] bg-[#0b1322] p-3.5 text-xs">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="font-semibold text-[#edf3ff]">GitHub Sandbox</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    securityHealth.github.status === 'connected'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {securityHealth.github.status}
                </span>
              </div>
              <div className="font-mono text-[11px] text-[#9ab0cf]">
                Repo: {securityHealth.github.repo ?? 'Not configured'}
              </div>
              <p className="mt-1 text-[11px] text-[#7f92ad]">
                PAT is backend-only and never exposed to the browser.
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[#7f92ad]">Checking backend health…</p>
        )}
      </section>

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
