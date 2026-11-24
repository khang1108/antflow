import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  ExternalLink,
  GitBranch,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  ShieldAlert,
  Star,
  Trash2,
  Unplug,
} from 'lucide-react';
import {
  integrationsApi,
  type BedrockInferenceProfileDto,
  type GitHubAuthorizedRepoDto,
  type GitHubIntegrationStatusDto,
  type LlmProviderTypeDto,
  type PublicLlmProviderDto,
  type TestLlmConnectionResponseDto,
} from '@/shared/api/integrationsApi';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { LlmAllowedModelsEditor } from './LlmAllowedModelsEditor';

interface AdminPageProps {
  onExitAdmin: () => void;
}

export function AdminPage({ onExitAdmin }: AdminPageProps) {
  const authSession = useWorkforceStore((s) => s.authSession);
  const signOut = useWorkforceStore((s) => s.signOut);
  const showToast = useWorkforceStore((s) => s.showToast);
  const isOrgAdmin = (authSession?.principal.roles ?? []).includes('org_admin');

  // Organization AI Model Providers (Encrypted Vault)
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
  const [editingModelsFor, setEditingModelsFor] = useState<string | null>(null);
  const [testModelFor, setTestModelFor] = useState<Record<string, string>>({});
  const [rotatingKeyFor, setRotatingKeyFor] = useState<string | null>(null);
  const [rotatedKeyValue, setRotatedKeyValue] = useState('');
  const [rotatingKeySaving, setRotatingKeySaving] = useState(false);

  // Organization GitHub App Connection
  const [githubStatus, setGithubStatus] = useState<GitHubIntegrationStatusDto | null>(null);
  const [githubRepos, setGithubRepos] = useState<GitHubAuthorizedRepoDto[] | null>(null);
  const [githubBusy, setGithubBusy] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);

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

    return () => {
      cancelled = true;
    };
  }, [isOrgAdmin]);

  if (!isOrgAdmin) {
    return (
      <div className="min-h-screen bg-[#0a1020] px-6 py-12 text-[#edf3ff]">
        <div className="mx-auto max-w-2xl space-y-5">
          <PageHeader
            title="Admin Portal"
            subtitle="Organization-wide credentials, AI model providers, and GitHub integration."
            actions={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onExitAdmin}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#26344c] bg-[#121e34] px-3.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#1c2a43]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Workspace
                </button>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#dc2626] bg-[#dc2626] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#ef4444]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            }
          />
          <section className="flex items-start gap-3 rounded-[13px] border border-rose-500/30 bg-rose-500/10 p-5 text-xs text-rose-100">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <div>
              <h2 className="text-sm font-semibold text-white">403 — Admin Access Denied</h2>
              <p className="mt-1 text-[#cfdcf0]">
                Signed in as <strong>{authSession?.principal.email}</strong>, which does not have{' '}
                <code>org_admin</code> privileges. Sign in with an organization administrator account to access the Admin Portal.
              </p>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const regionProfiles = bedrockProfiles[llmAwsRegion.trim()] ?? [];
  const curatedModelsForType = curatedModels?.[llmProviderType] ?? [];

  /** Model IDs typed in the textarea, one per line or space-separated; order kept, deduplicated. */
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

  return (
    <div className="min-h-screen bg-[#0a1020] px-6 py-8 text-[#edf3ff]">
      <div className="mx-auto max-w-5xl space-y-5">
        <PageHeader
          title="Admin Portal"
          subtitle={`Manage organization credentials, AI model providers, and GitHub access (${authSession?.principal.email ?? 'admin'}).`}
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onExitAdmin}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#26344c] bg-[#121e34] px-3.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#1c2a43]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Workspace
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#dc2626] bg-[#dc2626] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#ef4444]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </button>
            </div>
          }
        />

      {/* Organization AI Model Providers */}
      <section className="space-y-4 rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#9f8cff]" />
            <div>
              <h2 className="text-sm font-semibold text-[#edf3ff]">
                AI Model Providers
              </h2>
              <p className="text-[11px] text-[#7f92ad]">
                Connect your preferred AI providers and API keys. Your credentials are securely encrypted.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowLlmForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#4d84ff] bg-[#4d84ff] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#6094ff]"
          >
            <Plus className="h-3.5 w-3.5" />
            {showLlmForm ? 'Close' : 'Add Provider'}
          </button>
        </div>

        {llmError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {llmError}
          </div>
        )}

        {showLlmForm && (
          <form
            onSubmit={handleAddLlmProvider}
            className="space-y-3 rounded-xl border border-[#283958] bg-[#0b1322] p-4"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#8898b3]">Display Name</span>
                <input
                  required
                  value={llmDisplayName}
                  onChange={(e) => setLlmDisplayName(e.target.value)}
                  placeholder="e.g. Company OpenAI / Bedrock Prod"
                  className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#8898b3]">Provider Type</span>
                <select
                  value={llmProviderType}
                  onChange={(e) => setLlmProviderType(e.target.value as LlmProviderTypeDto)}
                  className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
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
                  <span className="text-[11px] font-medium text-[#8898b3]">Base URL</span>
                  <input
                    required
                    type="url"
                    value={llmBaseUrl}
                    onChange={(e) => setLlmBaseUrl(e.target.value)}
                    placeholder="https://openrouter.ai/api/v1 or http://127.0.0.1:4000/v1"
                    className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 font-mono text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
                  />
                </label>
              )}

              {llmProviderType === 'bedrock' && (
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-[#8898b3]">AWS Region</span>
                  <input
                    value={llmAwsRegion}
                    onChange={(e) => setLlmAwsRegion(e.target.value)}
                    placeholder="us-east-1"
                    className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 font-mono text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
                  />
                </label>
              )}

              <label className="block space-y-1 md:col-span-2">
                <span className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#8898b3]">
                  <span>
                    Models (one per line or space-separated; the first becomes the default)
                  </span>
                  {llmProviderType === 'bedrock' && regionProfiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setLlmModelsText(regionProfiles.map((profile) => profile.id).join('\n'))
                      }
                      className="shrink-0 rounded-md border border-[#2c3f61] bg-[#13223b] px-2 py-0.5 text-[10px] font-medium text-[#b4c6e0] hover:bg-[#1b2e4f]"
                    >
                      Use all {llmAwsRegion.trim() || 'region'} profiles
                    </button>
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
                  className="w-full resize-y rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 font-mono text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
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
                        className="rounded-md border border-[#2c3f61] bg-[#13223b] px-2 py-0.5 font-mono text-[10px] text-[#8898b3] hover:bg-[#1b2e4f] hover:text-[#c5d3e8]"
                      >
                        + {m}
                      </button>
                    ))}
                  </div>
                )}
                {parsedLlmModels.length > 0 && (
                  <p className="text-[10px] text-[#7f92ad]">
                    {parsedLlmModels.length} model{parsedLlmModels.length > 1 ? 's' : ''} — default:{' '}
                    <span className="font-mono text-[#c5d3e8]">{parsedLlmModels[0]}</span>
                  </p>
                )}
              </label>
            </div>

            <label className="block space-y-1">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#8898b3]">
                <Lock className="h-3 w-3 text-emerald-400" />
                API Key / Bearer Token <span className="text-[#f87171]">*</span>
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={llmApiKey}
                onChange={(e) => setLlmApiKey(e.target.value)}
                placeholder="sk-... / ABSK..."
                className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 font-mono text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#c5d3e8]">
                <input
                  type="checkbox"
                  checked={llmIsDefault}
                  onChange={(e) => setLlmIsDefault(e.target.checked)}
                  className="h-4 w-4 accent-[#9f8cff]"
                />
                Set as default provider for organization Digital Workers
              </label>
              <button
                type="submit"
                disabled={llmSaving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#8e74f6] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#7c61ea] disabled:opacity-50"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {llmSaving ? 'Encrypting…' : 'Save encrypted config'}
              </button>
            </div>
          </form>
        )}

        {llmProviders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#26344c] bg-[#0b1322] px-4 py-3 text-xs text-[#7f92ad]">
            No AI providers configured yet. Click <strong>Add Provider</strong> to configure organization API keys and models.
          </p>
        ) : (
          <div className="space-y-2.5">
            {llmProviders.map((cfg) => {
              const testRes = llmTestResults[cfg.id];
              return (
                <div
                  key={cfg.id}
                  className="space-y-2 rounded-xl border border-[#23324d] bg-[#0b1322] p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-[#edf3ff]">{cfg.displayName}</strong>
                      <span className="rounded bg-[#182845] px-2 py-0.5 font-mono text-[10px] text-[#9cc2ff]">
                        {cfg.provider}
                      </span>
                      {cfg.isDefault && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                          <Star className="h-3 w-3" /> Default
                        </span>
                      )}
                      {cfg.apiKeyHint && (
                        <span className="font-mono text-[10px] text-[#7f92ad]">
                          Key: {cfg.apiKeyHint}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setRotatedKeyValue('');
                          setRotatingKeyFor((prev) => (prev === cfg.id ? null : cfg.id));
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-[#2c3f61] bg-[#13223b] px-2.5 py-1 text-[11px] font-medium text-[#b4c6e0] hover:bg-[#1b2e4f]"
                      >
                        <KeyRound className="h-3 w-3" />
                        {rotatingKeyFor === cfg.id ? 'Cancel' : 'Update key'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingModelsFor((prev) => (prev === cfg.id ? null : cfg.id))
                        }
                        className="rounded-md border border-[#2c3f61] bg-[#13223b] px-2.5 py-1 text-[11px] font-medium text-[#b4c6e0] hover:bg-[#1b2e4f]"
                      >
                        {editingModelsFor === cfg.id ? 'Close models' : 'Allowed models'}
                      </button>
                      {cfg.allowedModels.length > 0 && (
                        <select
                          value={testModelFor[cfg.id] ?? cfg.defaultModel ?? cfg.allowedModels[0]}
                          onChange={(e) =>
                            setTestModelFor((prev) => ({ ...prev, [cfg.id]: e.target.value }))
                          }
                          className="max-w-[220px] rounded-md border border-[#2c3f61] bg-[#13223b] px-2 py-1 font-mono text-[11px] text-[#b4c6e0]"
                        >
                          {cfg.allowedModels.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTestLlmProvider(cfg.id)}
                        className="rounded-md border border-[#2c3f61] bg-[#13223b] px-2.5 py-1 text-[11px] font-medium text-[#b4c6e0] hover:bg-[#1b2e4f]"
                      >
                        Test Connection
                      </button>
                      {!cfg.isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleSetDefaultLlmProvider(cfg.id)}
                          className="rounded-md border border-[#2c3f61] bg-[#13223b] px-2.5 py-1 text-[11px] font-medium text-[#b4c6e0] hover:bg-[#1b2e4f]"
                        >
                          Set Default
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDeleteLlmProvider(cfg.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#dc2626] bg-[#dc2626] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#ef4444]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Remove
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-3 font-mono text-[11px] text-[#8ca0bd]">
                    {cfg.baseUrl && <span>URL: {cfg.baseUrl}</span>}
                    {cfg.awsRegion && <span>Region: {cfg.awsRegion}</span>}
                    {cfg.defaultModel && <span>Default: {cfg.defaultModel}</span>}
                  </div>
                  {cfg.allowedModels.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {cfg.allowedModels.map((modelId) => (
                        <span
                          key={modelId}
                          className="rounded border border-[#2c3f61] bg-[#13223b] px-2 py-0.5 font-mono text-[10px] text-[#c4cafa]"
                        >
                          {modelId}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-amber-300">
                      No models allowed yet — members cannot pick this provider for their workers.
                    </p>
                  )}
                  {rotatingKeyFor === cfg.id && (
                    <form
                      onSubmit={(event) => void handleRotateLlmKey(event, cfg.id)}
                      className="flex gap-2"
                    >
                      <input
                        type="password"
                        autoComplete="new-password"
                        required
                        autoFocus
                        value={rotatedKeyValue}
                        onChange={(e) => setRotatedKeyValue(e.target.value)}
                        placeholder="Paste the new API key / bearer token"
                        className="w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 font-mono text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]"
                      />
                      <button
                        type="submit"
                        disabled={rotatingKeySaving}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#8e74f6] px-3 text-[11px] font-semibold text-white hover:bg-[#7c61ea] disabled:opacity-50"
                      >
                        <Lock className="h-3 w-3" />
                        {rotatingKeySaving ? 'Encrypting…' : 'Save key'}
                      </button>
                    </form>
                  )}
                  {editingModelsFor === cfg.id && (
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
                  )}
                  {testRes && (
                    <div
                      className={`rounded-md px-2.5 py-1.5 text-[11px] ${
                        testRes.ok
                          ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                          : 'border border-rose-500/30 bg-rose-500/10 text-rose-200'
                      }`}
                    >
                      {testRes.message} ({testRes.latencyMs}ms)
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Organization GitHub Connection */}
      <section className="space-y-3 rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-[#5a8dee]" />
            <div>
              <h2 className="text-sm font-semibold text-[#edf3ff]">
                GitHub Connection
              </h2>
              <p className="text-[11px] text-[#7f92ad]">
                Connect your GitHub repositories so AntFlow can propose fixes. Your approval is always required before any pull request is opened.
              </p>
            </div>
          </div>

          {githubStatus && githubStatus.mode !== 'not_connected' && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                githubStatus.mode === 'github_app'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-sky-500/15 text-sky-300'
              }`}
            >
              {githubStatus.mode === 'github_app'
                ? 'Authorized via GitHub App'
                : 'Static PAT Fallback'}
            </span>
          )}
        </div>

        {githubError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {githubError}
          </div>
        )}

        {githubStatus?.mode === 'github_app' && githubStatus.installation ? (
          <div className="space-y-3 rounded-xl border border-[#23324d] bg-[#0b1322] p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-[#edf3ff]">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <strong>@{githubStatus.installation.accountLogin}</strong>
                  <span className="font-mono text-[10px] text-[#7f92ad]">
                    ({githubStatus.installation.accountType} · {githubStatus.installation.repositorySelection} repos · #{githubStatus.installation.installationId})
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={githubBusy}
                  onClick={() => void handleLoadGitHubRepos()}
                  className="rounded-lg border border-[#2c3f61] bg-[#13223b] px-3 py-1.5 text-[11px] font-semibold text-[#c5d6ee] hover:bg-[#1b2e4f] disabled:opacity-50"
                >
                  View Authorized Repos
                </button>
                <button
                  type="button"
                  disabled={githubBusy}
                  onClick={() => void handleAuthorizeGitHub()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#4d84ff] bg-[#4d84ff] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#6094ff] disabled:opacity-50"
                >
                  Manage Repos
                  <ExternalLink className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  disabled={githubBusy}
                  onClick={() => void handleDisconnectGitHub()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#dc2626] bg-[#dc2626] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#ef4444] disabled:opacity-50"
                >
                  <Unplug className="h-3 w-3" />
                  Disconnect
                </button>
              </div>
            </div>

            {githubRepos && (
              <div className="space-y-1.5 border-t border-[#1e2d47] pt-3">
                <div className="text-[11px] font-semibold text-[#9cc2ff]">
                  Authorized Repositories ({githubRepos.length})
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {githubRepos.map((repo) => (
                    <a
                      key={repo.id}
                      href={repo.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-between rounded-lg border border-[#22324d] bg-[#0e1729] px-3 py-1.5 font-mono text-[11px] text-[#c5d6ee] hover:border-[#4d84ff]"
                    >
                      <span className="truncate">{repo.fullName}</span>
                      <span className="ml-2 shrink-0 rounded bg-[#16243d] px-1.5 py-0.5 text-[10px] text-[#8ca0bd]">
                        {repo.private ? 'private' : 'public'} · {repo.defaultBranch}
                      </span>
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#23324d] bg-[#0b1322] p-4 text-xs">
            <div className="text-[#8ca0bd]">
              {githubStatus?.configured ? (
                <span>
                  GitHub App <code className="font-mono text-[#c5d6ee]">{githubStatus.appSlug}</code> is ready to authorize.
                </span>
              ) : (
                <span>
                  Configure <code className="font-mono text-[#c5d6ee]">ANTFLOW_GITHUB_APP_ID</code>,{' '}
                  <code className="font-mono text-[#c5d6ee]">ANTFLOW_GITHUB_APP_SLUG</code>, and{' '}
                  <code className="font-mono text-[#c5d6ee]">ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH</code> in{' '}
                  <code className="font-mono text-[#c5d6ee]">backend/.env</code> to enable GitHub App authorization.
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={githubBusy || !githubStatus?.configured}
              onClick={() => void handleAuthorizeGitHub()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#4d84ff] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3c73f0] disabled:opacity-50"
            >
              <GitBranch className="h-3.5 w-3.5" />
              Authorize GitHub App
            </button>
          </div>
        )}
      </section>
      </div>
    </div>
  );
}
