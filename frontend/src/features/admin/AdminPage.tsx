import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Star,
  Trash2,
  Unplug,
} from 'lucide-react';
import logoUrl from '../../assets/Logo.png';
import {
  integrationsApi,
  type BedrockInferenceProfileDto,
  type GitHubAuthorizedRepoDto,
  type GitHubIntegrationStatusDto,
  type LlmProviderTypeDto,
  type PublicLlmProviderDto,
  type TestLlmConnectionResponseDto,
} from '@/shared/api/integrationsApi';
import { securityApi, type RuntimeStatusDto } from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';
import { Toast } from '@/shared/ui/Toast';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { LlmAllowedModelsEditor } from './LlmAllowedModelsEditor';

interface AdminPageProps {
  onExitAdmin: () => void;
}

const INPUT_CLASS = 'af-capsule-input w-full';

type AdminSection = 'all' | 'runtime' | 'providers' | 'github';

export function AdminPage({ onExitAdmin }: AdminPageProps) {
  const authSession = useWorkforceStore((s) => s.authSession);
  const signOut = useWorkforceStore((s) => s.signOut);
  const showToast = useWorkforceStore((s) => s.showToast);
  const isOrgAdmin = (authSession?.principal.roles ?? []).includes('org_admin');
  const [adminTab, setAdminTab] = useState<'runtime' | 'llm' | 'github'>('runtime');

  const [llmProviders, setLlmProviders] = useState<PublicLlmProviderDto[]>([]);
  const [curatedModels, setCuratedModels] = useState<Record<LlmProviderTypeDto, string[]> | null>(null);
  const [bedrockProfiles, setBedrockProfiles] = useState<Record<string, BedrockInferenceProfileDto[]>>({});
  const [llmError, setLlmError] = useState<string | null>(null);
  const [showLlmForm, setShowLlmForm] = useState(false);
  const [llmDisplayName, setLlmDisplayName] = useState('');
  const [llmProviderType, setLlmProviderType] = useState<LlmProviderTypeDto>('openai_compatible');
  const [llmBaseUrl, setLlmBaseUrl] = useState('');
  const [llmAwsRegion, setLlmAwsRegion] = useState('ap-southeast-1');
  const [llmApiKey, setLlmApiKey] = useState('');
  const [llmModelsText, setLlmModelsText] = useState('');
  const [llmIsDefault, setLlmIsDefault] = useState(true);
  const [llmSaving, setLlmSaving] = useState(false);
  const [llmTestResults, setLlmTestResults] = useState<Record<string, TestLlmConnectionResponseDto>>({});
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const [editingModelsFor, setEditingModelsFor] = useState<string | null>(null);
  const [testModelFor, setTestModelFor] = useState<Record<string, string>>({});
  const [rotatingKeyFor, setRotatingKeyFor] = useState<string | null>(null);
  const [rotatedKeyValue, setRotatedKeyValue] = useState('');
  const [rotatingKeySaving, setRotatingKeySaving] = useState(false);

  const [githubStatus, setGithubStatus] = useState<GitHubIntegrationStatusDto | null>(null);
  const [githubRepos, setGithubRepos] = useState<GitHubAuthorizedRepoDto[] | null>(null);
  const [githubBusy, setGithubBusy] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusDto | null>(null);
  const [activeSection, setActiveSection] = useState<AdminSection>('all');

  useEffect(() => {
    if (!isOrgAdmin) return;
    let cancelled = false;

    void integrationsApi
      .listLlmProviders()
      .then((res) => {
        if (!cancelled) {
          setLlmProviders(res.providers);
          setCuratedModels(res.curatedModels);
          setBedrockProfiles(res.bedrockInferenceProfiles);
        }
      })
      .catch(() => {
        // Offline or insufficient permission
      });

    void integrationsApi
      .getGitHubStatus()
      .then((status) => {
        if (!cancelled) {
          setGithubStatus(status);
        }
      })
      .catch(() => {
        // Offline or insufficient permission
      });

    void securityApi
      .getRuntimeStatus()
      .then((status) => {
        if (!cancelled) {
          setRuntimeStatus(status);
        }
      })
      .catch(() => {
        // Offline or insufficient permission
      });

    return () => {
      cancelled = true;
    };
  }, [isOrgAdmin]);

  const topBar = (
    <header className="sticky top-0 z-20 px-4 pt-3 pb-2 lg:px-6">
      <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3">
        <div className="inline-flex h-10 min-w-0 items-center gap-2.5 rounded-full border border-[#26262e] bg-[#121217]/92 px-4 text-xs shadow-[0_10px_26px_rgba(0,0,0,0.42)] backdrop-blur-md">
          <img src={logoUrl} alt="AntFlow" className="h-5 w-5 shrink-0 object-contain" />
          <span className="font-semibold text-zinc-100">AntFlow</span>
          <span className="text-zinc-400">·</span>
          <span className="truncate text-zinc-400">Admin Portal</span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onExitAdmin}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Workspace
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </div>
    </header>
  );

  if (!isOrgAdmin) {
    return (
      <div className="af-spatial-canvas min-h-screen text-zinc-100">
        {topBar}
        <main className="mx-auto max-w-2xl px-6 py-10">
          <PageHeader
            title="Admin Portal"
            subtitle="Organization-wide credentials, AI model providers, and GitHub integration."
          />
          <InlineAlert tone="danger" title="403 — Admin Access Denied">
            Signed in as <strong className="text-zinc-200">{authSession?.principal.email}</strong>,
            which does not have <code className="font-mono text-zinc-200">org_admin</code>{' '}
            privileges. Sign in with an organization administrator account to access this portal.
          </InlineAlert>
        </main>
      </div>
    );
  }

  const regionProfiles = bedrockProfiles[llmAwsRegion.trim()] ?? [];
  const curatedModelsForType = curatedModels?.[llmProviderType] ?? [];

  const parsedLlmModels = Array.from(
    new Set(
      llmModelsText
        .split(/\s+/)
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0),
    ),
  );

  const handleAddLlmProvider = async (event: FormEvent) => {
    event.preventDefault();
    setLlmError(null);
    setLlmSaving(true);
    try {
      const allowedModels =
        parsedLlmModels.length > 0
          ? parsedLlmModels
          : llmProviderType === 'bedrock'
            ? regionProfiles.map((profile) => profile.id)
            : [];
      const res = await integrationsApi.createLlmProvider({
        displayName: llmDisplayName.trim(),
        provider: llmProviderType,
        baseUrl: llmBaseUrl.trim() || undefined,
        awsRegion: llmProviderType === 'bedrock' ? llmAwsRegion.trim() || undefined : undefined,
        apiKey: llmApiKey.trim() || undefined,
        defaultModel: allowedModels[0],
        allowedModels,
        isDefault: llmIsDefault,
      });
      setLlmApiKey('');
      setLlmDisplayName('');
      setLlmBaseUrl('');
      setLlmModelsText('');
      setShowLlmForm(false);
      const listRes = await integrationsApi.listLlmProviders();
      setLlmProviders(listRes.providers);
      setCuratedModels(listRes.curatedModels);
      setBedrockProfiles(listRes.bedrockInferenceProfiles);
      showToast(`Saved encrypted provider "${res.provider.displayName}"`);
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to save AI provider.');
    } finally {
      setLlmSaving(false);
    }
  };

  const handleTestLlmProvider = async (id: string) => {
    setLlmError(null);
    setTestingProviderId(id);
    try {
      const result = await integrationsApi.testLlmProvider(id, testModelFor[id]);
      setLlmTestResults((prev) => ({ ...prev, [id]: result }));
    } catch (err) {
      setLlmTestResults((prev) => ({
        ...prev,
        [id]: {
          ok: false,
          latencyMs: 0,
          message: err instanceof Error ? err.message : 'Connection test failed.',
        },
      }));
    } finally {
      setTestingProviderId(null);
    }
  };

  const handleRotateLlmKey = async (event: FormEvent, id: string) => {
    event.preventDefault();
    const nextKey = rotatedKeyValue.trim();
    if (!nextKey) return;
    setLlmError(null);
    setRotatingKeySaving(true);
    try {
      const res = await integrationsApi.updateLlmProvider(id, { apiKey: nextKey });
      setLlmProviders((prev) => prev.map((entry) => (entry.id === id ? res.provider : entry)));
      setLlmTestResults((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setRotatedKeyValue('');
      setRotatingKeyFor(null);
      showToast(`Updated key for "${res.provider.displayName}"`);
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to update the API key.');
    } finally {
      setRotatingKeySaving(false);
    }
  };

  const handleSetDefaultLlmProvider = async (id: string) => {
    try {
      await integrationsApi.updateLlmProvider(id, { isDefault: true });
      const listRes = await integrationsApi.listLlmProviders();
      setLlmProviders(listRes.providers);
      showToast('Updated default AI provider.');
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to update default provider.');
    }
  };

  const handleDeleteLlmProvider = async (id: string) => {
    try {
      await integrationsApi.deleteLlmProvider(id);
      setLlmProviders((prev) => prev.filter((p) => p.id !== id));
      showToast('Removed AI provider configuration.');
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to remove AI provider.');
    }
  };

  const handleAuthorizeGitHub = async () => {
    setGithubError(null);
    setGithubBusy(true);
    try {
      const { installUrl } = await integrationsApi.startGitHubInstall();
      window.location.assign(installUrl);
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Failed to start GitHub App installation.');
      setGithubBusy(false);
    }
  };

  const handleLoadGitHubRepos = async () => {
    setGithubError(null);
    setGithubBusy(true);
    try {
      const { repositories } = await integrationsApi.listGitHubRepos();
      setGithubRepos(repositories);
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Failed to load GitHub repositories.');
    } finally {
      setGithubBusy(false);
    }
  };

  const handleDisconnectGitHub = async () => {
    setGithubError(null);
    setGithubBusy(true);
    try {
      await integrationsApi.disconnectGitHub();
      setGithubRepos(null);
      const next = await integrationsApi.getGitHubStatus();
      setGithubStatus(next);
      showToast('Disconnected GitHub App installation.');
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Failed to disconnect GitHub App.');
    } finally {
      setGithubBusy(false);
    }
  };

  const totalAllowedModels = llmProviders.reduce(
    (sum, p) => sum + p.allowedModels.length,
    0,
  );
  const showRuntime = activeSection === 'all' || activeSection === 'runtime';
  const showProviders = activeSection === 'all' || activeSection === 'providers';
  const showGithub = activeSection === 'all' || activeSection === 'github';

  return (
    <div className="af-spatial-canvas min-h-screen text-zinc-100">
      {topBar}

      <main className="mx-auto max-w-[1240px] space-y-5 px-4 pt-3 pb-10 lg:px-6">
        <PageHeader
          title="Organization Administration"
          subtitle={`Manage encrypted AI model providers and GitHub repository authorization (${authSession?.principal.email ?? 'admin'}).`}
          actions={
            <div className="af-pill-tabs" role="tablist" aria-label="Admin sections">
              {(
                [
                  { id: 'all', label: 'All Sections' },
                  { id: 'runtime', label: 'Runtime' },
                  { id: 'providers', label: 'AI Providers' },
                  { id: 'github', label: 'GitHub' },
                ] as const
              ).map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={activeSection === sec.id}
                  onClick={() => setActiveSection(sec.id)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    activeSection === sec.id
                      ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                      : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100'
                  }`}
                >
                  {sec.label}
                </button>
              ))}
            </div>
          }
        />

        {/* Admin Summary Strip Island */}
        <section className="af-island overflow-hidden">
          <div className="grid grid-cols-2 divide-y divide-dashed divide-[var(--border-subtle-strong)] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            <div className="p-4">
              <div className="af-kpi-label">Encrypted AI Providers</div>
              <div className="mt-1.5 af-kpi-value text-zinc-100">
                {llmProviders.length}
              </div>
            </div>
            <div className="p-4">
              <div className="af-kpi-label">Allow-Listed Models</div>
              <div className="mt-1.5 af-kpi-value text-emerald-400">
                {totalAllowedModels}
              </div>
            </div>
            <div className="p-4">
              <div className="af-kpi-label">GitHub Integration</div>
              <div className="mt-2 font-mono text-[0.92rem] font-semibold text-zinc-100">
                {githubStatus?.mode ?? 'loading…'}
              </div>
            </div>
            <div className="p-4">
              <div className="af-kpi-label">Gateway Port</div>
              <div className="mt-2 font-mono text-[0.92rem] font-semibold text-zinc-100 tabular-nums">
                {runtimeStatus ? `127.0.0.1:${runtimeStatus.gateway.port}` : '—'}
              </div>
            </div>
          </div>
        </section>

        <div className="af-island flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          <div role="tablist" aria-label="Admin portal sections" className="af-pill-tabs">
            {(
              [
                { id: 'runtime', label: 'Runtime & Channels' },
                { id: 'llm', label: 'AI Model Providers' },
                { id: 'github', label: 'GitHub Connection' },
              ] as const
            ).map((tab) => {
              const selected = adminTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setAdminTab(tab.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    selected
                      ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                      : 'text-zinc-400 hover:bg-[var(--bg-surface)] hover:text-zinc-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Secret-blind Runtime Subsystems & Notification Channels */}
        {showRuntime && adminTab === 'runtime' && (
        <section
          data-testid="admin-runtime-status"
          className="af-island space-y-4 p-5"
        >
          <div className="border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
            <h2 className="text-sm font-semibold text-zinc-100">Runtime Subsystems &amp; Notification Channels</h2>
            <p className="mt-0.5 text-[0.75rem] text-zinc-400">
              Live control-plane readiness across P4 signal sources, Shield Gateway, Docker sandbox, and outbox channels.
            </p>
          </div>
          {runtimeStatus ? (
            <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div className="af-subcard p-3.5">
                <dt className="text-[0.75rem] text-zinc-400">OSV Watchdog (Flow A)</dt>
                <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
                  <span>Every {Math.round(runtimeStatus.watchdog.intervalMs / 60_000)}m</span>
                  <StatusPill status={runtimeStatus.watchdog.enabled ? 'active' : 'off'} subtle />
                </dd>
              </div>
              <div className="af-subcard p-3.5">
                <dt className="text-[0.75rem] text-zinc-400">Flow C Anomaly Monitor</dt>
                <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
                  <span>{runtimeStatus.anomaly.windowSeconds}s window</span>
                  <StatusPill status={runtimeStatus.anomaly.enabled ? 'active' : 'off'} subtle />
                </dd>
              </div>
              <div className="af-subcard p-3.5">
                <dt className="text-[0.75rem] text-zinc-400">Audit Scheduler (Flow B)</dt>
                <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
                  <span>0{runtimeStatus.auditScheduler.scheduledHour}:00 server time</span>
                  <StatusPill status={runtimeStatus.auditScheduler.enabled ? 'active' : 'off'} subtle />
                </dd>
              </div>
              <div className="af-subcard p-3.5">
                <dt className="text-[0.75rem] text-zinc-400">Shield Gateway</dt>
                <dd className="mt-1 flex items-center justify-between gap-2 font-mono text-zinc-200">
                  <span className="truncate">
                    127.0.0.1:{runtimeStatus.gateway.port}
                    {typeof runtimeStatus.gateway.servingTargetsCount === 'number' && (
                      <span className="text-zinc-400">
                        {' '}
                        · {runtimeStatus.gateway.servingTargetsCount}{' '}
                        {runtimeStatus.gateway.servingTargetsCount === 1 ? 'target' : 'targets'}
                      </span>
                    )}
                  </span>
                  <StatusPill
                    status={
                      runtimeStatus.gateway.listening
                        ? runtimeStatus.gateway.servingTargetsCount
                          ? 'active'
                          : 'connected'
                        : 'off'
                    }
                    subtle
                  />
                </dd>
              </div>
              <div className="af-subcard p-3.5">
                <dt className="text-[0.75rem] text-zinc-400">Docker Sandbox</dt>
                <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
                  <span>--network=none</span>
                  <StatusPill status={runtimeStatus.sandbox.enabled ? 'active' : 'off'} subtle />
                </dd>
              </div>
              <div className="af-subcard p-3.5">
                <dt className="text-[0.75rem] text-zinc-400">Notification Channels</dt>
                <dd className="mt-1 flex items-center justify-between font-mono text-zinc-200">
                  <span>In-App active</span>
                  <span className={runtimeStatus.notifications.slackConfigured ? 'text-emerald-400' : 'text-zinc-400'}>
                    {runtimeStatus.notifications.slackConfigured ? 'Slack configured' : 'Slack not configured'}
                  </span>
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-zinc-400">Loading runtime subsystem status…</p>
          )}
        </section>
        )}

        {/* Organization AI Model Providers */}
        {showProviders && adminTab === 'llm' && (
        <section className="af-island space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-3.5">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">AI Model Providers</h2>
              <p className="mt-0.5 text-[0.75rem] text-zinc-400">
                Credentials are encrypted at rest and never exposed to Digital Workers or browser state.
              </p>
            </div>
            <Button
              variant={showLlmForm ? 'secondary' : 'primary'}
              size="sm"
              onClick={() => setShowLlmForm((prev) => !prev)}
            >
              <Plus className="h-3.5 w-3.5" />
              {showLlmForm ? 'Close' : 'Add Provider'}
            </Button>
          </div>

          {llmError && <InlineAlert tone="danger">{llmError}</InlineAlert>}

          {showLlmForm && (
            <form
              onSubmit={handleAddLlmProvider}
              className="disclosure-enter af-subcard space-y-3.5 p-4"
            >
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[0.75rem] font-medium text-zinc-400">Display Name</span>
                  <input
                    required
                    value={llmDisplayName}
                    onChange={(e) => setLlmDisplayName(e.target.value)}
                    placeholder="e.g. AWS Bedrock Prod"
                    className={INPUT_CLASS}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[0.75rem] font-medium text-zinc-400">Provider Type</span>
                  <select
                    value={llmProviderType}
                    onChange={(e) => setLlmProviderType(e.target.value as LlmProviderTypeDto)}
                    className={INPUT_CLASS}
                  >
                    <option value="openai_compatible">OpenAI-Compatible (LiteLLM / OpenRouter / Ollama / vLLM)</option>
                    <option value="bedrock">AWS Bedrock (Bearer Token / IAM)</option>
                    <option value="openai">OpenAI Direct</option>
                    <option value="anthropic">Anthropic Direct</option>
                    <option value="google">Google Gemini</option>
                  </select>
                </label>

                {llmProviderType === 'openai_compatible' && (
                  <label className="block space-y-1">
                    <span className="text-[0.75rem] font-medium text-zinc-400">Base URL</span>
                    <input
                      required
                      type="url"
                      value={llmBaseUrl}
                      onChange={(e) => setLlmBaseUrl(e.target.value)}
                      placeholder="https://openrouter.ai/api/v1"
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </label>
                )}

                {llmProviderType === 'bedrock' && (
                  <label className="block space-y-1">
                    <span className="text-[0.75rem] font-medium text-zinc-400">AWS Region</span>
                    <input
                      value={llmAwsRegion}
                      onChange={(e) => setLlmAwsRegion(e.target.value)}
                      placeholder="ap-southeast-1"
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  </label>
                )}

                <label className="block space-y-1.5 md:col-span-2">
                  <span className="flex flex-wrap items-center justify-between gap-2 text-[0.75rem] font-medium text-zinc-400">
                    <span>Models (one per line or space-separated; first becomes default)</span>
                    {llmProviderType === 'bedrock' && regionProfiles.length > 0 && (
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() =>
                          setLlmModelsText(regionProfiles.map((profile) => profile.id).join('\n'))
                        }
                      >
                        Use all {llmAwsRegion.trim() || 'region'} profiles
                      </Button>
                    )}
                  </span>
                  <textarea
                    rows={4}
                    value={llmModelsText}
                    onChange={(e) => setLlmModelsText(e.target.value)}
                    placeholder={
                      llmProviderType === 'bedrock'
                        ? (regionProfiles[0]?.id ?? 'global.anthropic.claude-haiku-4-5-20251001-v1:0')
                        : (curatedModelsForType[0] ?? 'gpt-4o')
                    }
                    className="w-full resize-y rounded-2xl border border-[var(--border-input)] bg-[#121217] px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/45 focus-visible:border-zinc-400"
                  />
                  {llmProviderType !== 'bedrock' && curatedModelsForType.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {curatedModelsForType.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() =>
                            setLlmModelsText((prev) =>
                              parsedLlmModels.includes(m) ? prev : `${prev.trim()}\n${m}`.trim(),
                            )
                          }
                          className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100"
                        >
                          + {m}
                        </button>
                      ))}
                    </div>
                  )}
                  {parsedLlmModels.length > 0 && (
                    <p className="text-[0.6875rem] text-zinc-400">
                      {parsedLlmModels.length} model{parsedLlmModels.length > 1 ? 's' : ''} — default:{' '}
                      <span className="font-mono text-zinc-300">{parsedLlmModels[0]}</span>
                    </p>
                  )}
                </label>
              </div>

              <label className="block space-y-1">
                <span className="flex items-center gap-1.5 text-[0.75rem] font-medium text-zinc-400">
                  <Lock className="h-3 w-3 text-emerald-400" />
                  API Key / Bearer Token <span className="text-rose-400">*</span>
                </span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={llmApiKey}
                  onChange={(e) => setLlmApiKey(e.target.value)}
                  placeholder="sk-... / ABSK..."
                  className={`${INPUT_CLASS} font-mono`}
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={llmIsDefault}
                    onChange={(e) => setLlmIsDefault(e.target.checked)}
                    className="h-3.5 w-3.5 accent-zinc-200"
                  />
                  Set as default provider for organization Digital Workers
                </label>
                <Button type="submit" variant="primary" disabled={llmSaving}>
                  <KeyRound className="h-3.5 w-3.5" />
                  {llmSaving ? 'Encrypting…' : 'Save encrypted config'}
                </Button>
              </div>
            </form>
          )}

          {llmProviders.length === 0 ? (
            <p className="af-subcard border-dashed px-4 py-6 text-center text-xs text-zinc-400">
              No AI providers configured yet. Click <strong className="text-zinc-300">Add Provider</strong> to store organization API keys and allow-listed models.
            </p>
          ) : (
            <div className="space-y-3">
              {llmProviders.map((cfg) => {
                const testRes = llmTestResults[cfg.id];
                const isTesting = testingProviderId === cfg.id;
                return (
                  <article
                    key={cfg.id}
                    className="af-subcard space-y-3 p-4 text-xs"
                  >
                    {/* Header row */}
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <strong className="text-sm font-semibold text-zinc-100">
                            {cfg.displayName}
                          </strong>
                          <span className="rounded-full border border-[var(--border-input)] bg-[#121217] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                            {cfg.provider}
                          </span>
                          {cfg.isDefault && (
                            <span className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-emerald-400">
                              <Star className="h-3 w-3" /> Default
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.75rem] text-zinc-400">
                          {cfg.apiKeyHint && <span>Key {cfg.apiKeyHint}</span>}
                          {cfg.baseUrl && <span>{cfg.baseUrl}</span>}
                          {cfg.awsRegion && <span>Region {cfg.awsRegion}</span>}
                          {cfg.defaultModel && <span>Default {cfg.defaultModel}</span>}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => {
                            setRotatedKeyValue('');
                            setRotatingKeyFor((prev) => (prev === cfg.id ? null : cfg.id));
                          }}
                        >
                          <KeyRound className="h-3 w-3" />
                          {rotatingKeyFor === cfg.id ? 'Cancel' : 'Rotate key'}
                        </Button>
                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() =>
                            setEditingModelsFor((prev) => (prev === cfg.id ? null : cfg.id))
                          }
                        >
                          {editingModelsFor === cfg.id ? 'Close models' : 'Allowed models'}
                        </Button>
                        {!cfg.isDefault && (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => void handleSetDefaultLlmProvider(cfg.id)}
                          >
                            Set default
                          </Button>
                        )}
                        <Button
                          variant="danger"
                          size="xs"
                          onClick={() => void handleDeleteLlmProvider(cfg.id)}
                        >
                          <Trash2 className="h-3 w-3" />
                          Remove
                        </Button>
                      </div>
                    </div>

                    {/* Allowed models chips */}
                    {cfg.allowedModels.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {cfg.allowedModels.map((modelId) => (
                          <span
                            key={modelId}
                            className="rounded-full border border-[var(--border-input)] bg-[#121217] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
                          >
                            {modelId}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[0.75rem] text-amber-400">
                        No models allowed yet — members cannot select this provider for their workers.
                      </p>
                    )}

                    {/* Inline key rotation */}
                    {rotatingKeyFor === cfg.id && (
                      <form
                        onSubmit={(event) => void handleRotateLlmKey(event, cfg.id)}
                        className="disclosure-enter flex flex-wrap gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3"
                      >
                        <input
                          type="password"
                          autoComplete="new-password"
                          required
                          autoFocus
                          value={rotatedKeyValue}
                          onChange={(e) => setRotatedKeyValue(e.target.value)}
                          placeholder="Paste new API key / bearer token"
                          className={`${INPUT_CLASS} min-w-56 flex-1 font-mono`}
                        />
                        <Button type="submit" variant="primary" size="sm" disabled={rotatingKeySaving}>
                          <Lock className="h-3 w-3" />
                          {rotatingKeySaving ? 'Encrypting…' : 'Save key'}
                        </Button>
                      </form>
                    )}

                    {/* Inline allowed models editor */}
                    {editingModelsFor === cfg.id && (
                      <div className="disclosure-enter border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
                        <LlmAllowedModelsEditor
                          config={cfg}
                          onCancel={() => setEditingModelsFor(null)}
                          onSaved={(updated) => {
                            setLlmProviders((prev) =>
                              prev.map((entry) => (entry.id === updated.id ? updated : entry)),
                            );
                            setEditingModelsFor(null);
                          }}
                        />
                      </div>
                    )}

                    {/* Connection probe footer */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {cfg.allowedModels.length > 0 && (
                          <select
                            aria-label={`Test model for ${cfg.displayName}`}
                            value={testModelFor[cfg.id] ?? cfg.defaultModel ?? cfg.allowedModels[0]}
                            onChange={(e) =>
                              setTestModelFor((prev) => ({ ...prev, [cfg.id]: e.target.value }))
                            }
                            className="af-capsule-select h-7.5 max-w-[280px] font-mono text-[0.75rem] text-zinc-300"
                          >
                            {cfg.allowedModels.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                        )}
                        <Button
                          variant="secondary"
                          size="xs"
                          disabled={isTesting}
                          onClick={() => void handleTestLlmProvider(cfg.id)}
                        >
                          {isTesting ? 'Testing…' : 'Test Connection'}
                        </Button>
                      </div>

                      {testRes && (
                        <span
                          className={`font-mono text-[0.75rem] tabular-nums ${
                            testRes.ok ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {testRes.message} ({testRes.latencyMs}ms)
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
        )}

        {/* Organization GitHub Connection */}
        {showGithub && adminTab === 'github' && (
        <section className="af-island space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-3.5">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">GitHub Connection</h2>
              <p className="mt-0.5 text-[0.75rem] text-zinc-400">
                Connect repositories for Draft PR publishing. Human approval or a signed policy is always enforced.
              </p>
            </div>

            {githubStatus && (
              <StatusPill
                status={
                  githubStatus.mode === 'not_connected' ? 'not_connected' : 'connected'
                }
              />
            )}
          </div>

          {githubError && <InlineAlert tone="danger">{githubError}</InlineAlert>}

          {githubStatus?.mode === 'github_app' && githubStatus.installation ? (
            <div className="af-subcard space-y-3.5 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-zinc-200">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <strong className="font-medium text-zinc-100">
                    @{githubStatus.installation.accountLogin}
                  </strong>
                  <span className="font-mono text-[0.75rem] text-zinc-400">
                    {githubStatus.installation.accountType} · {githubStatus.installation.repositorySelection} repos · #{githubStatus.installation.installationId}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={githubBusy}
                    onClick={() => void handleLoadGitHubRepos()}
                  >
                    View Authorized Repos
                  </Button>
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={githubBusy}
                    onClick={() => void handleAuthorizeGitHub()}
                  >
                    Manage Repos
                    <ExternalLink className="h-3 w-3" />
                  </Button>
                  <Button
                    variant="danger"
                    size="xs"
                    disabled={githubBusy}
                    onClick={() => void handleDisconnectGitHub()}
                  >
                    <Unplug className="h-3 w-3" />
                    Disconnect
                  </Button>
                </div>
              </div>

              {githubRepos && (
                <div className="space-y-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
                  <div className="text-[0.75rem] font-medium text-zinc-400">
                    Authorized Repositories ({githubRepos.length})
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {githubRepos.map((repo) => (
                      <a
                        key={repo.id}
                        href={repo.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-2 rounded-full border border-[var(--border-input)] bg-[#121217] px-3.5 py-2 font-mono text-[0.75rem] text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100"
                      >
                        <span className="truncate">{repo.fullName}</span>
                        <span className="shrink-0 text-[0.6875rem] text-zinc-400">
                          {repo.private ? 'private' : 'public'} · {repo.defaultBranch}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="af-subcard flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
              <div className="text-zinc-400">
                {githubStatus?.mode === 'pat_fallback' ? (
                  <span>
                    Using static PAT fallback from <code className="font-mono text-zinc-200">backend/.env</code>. Authorize a GitHub App for installation-scoped access.
                  </span>
                ) : githubStatus?.configured ? (
                  <span>
                    GitHub App <code className="font-mono text-zinc-200">{githubStatus.appSlug}</code> is ready to authorize.
                  </span>
                ) : (
                  <span>
                    Configure <code className="font-mono text-zinc-200">ANTFLOW_GITHUB_APP_ID</code>,{' '}
                    <code className="font-mono text-zinc-200">ANTFLOW_GITHUB_APP_SLUG</code>, and{' '}
                    <code className="font-mono text-zinc-200">ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH</code> in{' '}
                    <code className="font-mono text-zinc-200">backend/.env</code> to enable GitHub App authorization.
                  </span>
                )}
              </div>
              <Button
                variant="primary"
                size="sm"
                disabled={githubBusy || !githubStatus?.configured}
                onClick={() => void handleAuthorizeGitHub()}
              >
                <GitBranch className="h-3.5 w-3.5" />
                Authorize GitHub App
              </Button>
            </div>
          )}
        </section>
        )}
      </main>

      <Toast />
    </div>
  );
}
