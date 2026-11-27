import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FolderGit2,
  GitBranch,
  Layers,
  Network,
  PackageCheck,
} from 'lucide-react';
import {
  integrationsApi,
  type GitHubAuthorizedRepoDto,
} from '@/shared/api/integrationsApi';
import {
  securityApi,
  type OnboardTargetResponseDto,
  type TargetCatalogEntryDto,
  type TargetLanguage,
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { Modal } from '@/shared/ui/Modal';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import {
  buildOnboardPayload,
  deriveDisplayNameFromSlug,
  deriveGithubRepoFromUrl,
  deriveSlugFromGitUrl,
  dispatchTargetsUpdated,
  flyToOfficeDepartment,
  formatLanguageLabel,
  formatTargetSourceLabel,
} from './repositories.utils';

export type OnboardTab = 'catalog' | 'git_clone' | 'manifest_init';

interface OnboardRepositoryModalProps {
  open: boolean;
  onClose: () => void;
  initialTab?: OnboardTab;
  onOnboarded?: (response: OnboardTargetResponseDto) => void;
}

const INPUT_CLASS =
  'h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600';

interface OnboardRepositoryContentProps {
  initialTab: OnboardTab;
  onClose: () => void;
  onOnboarded?: (response: OnboardTargetResponseDto) => void;
  onCompletedChange: (completed: boolean) => void;
}

function OnboardRepositoryContent({
  initialTab,
  onClose,
  onOnboarded,
  onCompletedChange,
}: OnboardRepositoryContentProps) {
  const targets = useWorkforceStore((s) => s.security.targets);
  const skillPacks = useWorkforceStore((s) => s.security.skillPacks);
  const setSecurityTargets = useWorkforceStore((s) => s.setSecurityTargets);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const openKnowledgeGraph = useWorkforceStore((s) => s.openKnowledgeGraph);
  const showToast = useWorkforceStore((s) => s.showToast);

  const [tab, setTab] = useState<OnboardTab>(initialTab);
  const [catalog, setCatalog] = useState<TargetCatalogEntryDto[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogBusyId, setCatalogBusyId] = useState<string | null>(null);

  const [githubRepos, setGithubRepos] = useState<GitHubAuthorizedRepoDto[]>([]);
  const [githubConnected, setGithubConnected] = useState(false);

  // Git Repository (git_clone) state
  const [gitUrl, setGitUrl] = useState('');
  const [gitTargetId, setGitTargetId] = useState('');
  const [gitDisplayName, setGitDisplayName] = useState('');
  const [gitBaseBranch, setGitBaseBranch] = useState('');
  const [gitGithubRepo, setGitGithubRepo] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [githubRepoTouched, setGithubRepoTouched] = useState(false);
  const [showRuntimeOverrides, setShowRuntimeOverrides] = useState(false);
  const [gitLanguage, setGitLanguage] = useState<TargetLanguage | 'auto'>('auto');
  const [gitStartCmd, setGitStartCmd] = useState('');
  const [gitHealthUrl, setGitHealthUrl] = useState('');
  const [gitTestCmd, setGitTestCmd] = useState('');
  const [gitEnvFile, setGitEnvFile] = useState('');
  const [gitSkillPacks, setGitSkillPacks] = useState<string[]>([]);

  // Custom Manifest (manifest_init) state
  const [manTargetId, setManTargetId] = useState('');
  const [manDisplayName, setManDisplayName] = useState('');
  const [manRepoRef, setManRepoRef] = useState('');
  const [manGithubRepo, setManGithubRepo] = useState('');
  const [manBaseBranch, setManBaseBranch] = useState('main');
  const [manLanguage, setManLanguage] = useState<TargetLanguage>('node_ts');
  const [manStartCmd, setManStartCmd] = useState('npm start');
  const [manHealthUrl, setManHealthUrl] = useState('http://127.0.0.1:4000/health');
  const [manTestCmd, setManTestCmd] = useState('npm test');
  const [manEnvFile, setManEnvFile] = useState('.env.sandbox');
  const [manSkillPacks, setManSkillPacks] = useState<string[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<OnboardTargetResponseDto | null>(null);

  useEffect(() => {
    let cancelled = false;

    void Promise.allSettled([
      securityApi.listTargetCatalog(),
      securityApi.listTargets(),
      integrationsApi.getGitHubStatus(),
    ]).then(async ([catalogRes, targetsRes, ghStatusRes]) => {
      if (cancelled) return;

      if (catalogRes.status === 'fulfilled') {
        setCatalog(catalogRes.value.catalog);
      } else {
        setCatalogError(
          catalogRes.reason instanceof Error
            ? catalogRes.reason.message
            : 'Failed to load repository catalog.',
        );
      }

      if (targetsRes.status === 'fulfilled') {
        setSecurityTargets(targetsRes.value.targets, targetsRes.value.skillPacks);
      }

      if (
        ghStatusRes.status === 'fulfilled' &&
        ghStatusRes.value.configured &&
        ghStatusRes.value.mode === 'github_app'
      ) {
        setGithubConnected(true);
        try {
          const reposRes = await integrationsApi.listGitHubRepos();
          if (!cancelled) {
            setGithubRepos(reposRes.repositories);
          }
        } catch {
          if (!cancelled) setGithubRepos([]);
        }
      } else {
        setGithubConnected(false);
        setGithubRepos([]);
      }

      if (!cancelled) {
        setCatalogLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [setSecurityTargets]);

  function handleGitUrlChange(nextUrl: string) {
    setGitUrl(nextUrl);
    const derivedSlug = deriveSlugFromGitUrl(nextUrl);
    if (!slugTouched) {
      setGitTargetId(derivedSlug);
    }
    if (!nameTouched) {
      setGitDisplayName(deriveDisplayNameFromSlug(derivedSlug));
    }
    if (!githubRepoTouched) {
      setGitGithubRepo(deriveGithubRepoFromUrl(nextUrl) ?? '');
    }
  }

  function handleSelectGithubRepo(fullName: string) {
    const repo = githubRepos.find((r) => r.fullName === fullName);
    if (!repo) return;
    const derivedSlug = deriveSlugFromGitUrl(repo.cloneUrl || repo.name);
    setGitUrl(repo.cloneUrl);
    setGitBaseBranch(repo.defaultBranch || '');
    setGitGithubRepo(repo.fullName);
    setGitTargetId(derivedSlug);
    setGitDisplayName(deriveDisplayNameFromSlug(derivedSlug || repo.name));
    setSlugTouched(false);
    setNameTouched(false);
    setGithubRepoTouched(true);
    setSubmitError(null);
  }

  function togglePack(packId: string, list: string[], setter: (next: string[]) => void) {
    if (list.includes(packId)) {
      setter(list.filter((id) => id !== packId));
    } else {
      setter([...list, packId]);
    }
  }

  function finalizeSuccess(res: OnboardTargetResponseDto) {
    const nextTargets = [
      ...targets.filter((t) => t.targetId !== res.target.targetId),
      res.target,
    ];
    setSecurityTargets(nextTargets, skillPacks);
    dispatchTargetsUpdated('onboarded', res.target.targetId);
    showToast(`Onboarded "${res.target.displayName}"`);
    setCompleted(res);
    onCompletedChange(true);
    onOnboarded?.(res);
  }

  async function handleCatalogOnboard(entry: TargetCatalogEntryDto) {
    setSubmitError(null);
    setCatalogBusyId(entry.targetId);
    try {
      const res = await securityApi.onboardTarget({
        mode: 'catalog',
        targetId: entry.targetId,
      });
      setCatalog((prev) =>
        prev.map((item) =>
          item.targetId === entry.targetId ? { ...item, registered: true } : item,
        ),
      );
      finalizeSuccess(res);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : `Failed to onboard '${entry.targetId}'.`,
      );
    } finally {
      setCatalogBusyId(null);
    }
  }

  async function handleGitSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    const built = buildOnboardPayload({
      mode: 'git_clone',
      repoUrl: gitUrl,
      targetId: gitTargetId,
      displayName: gitDisplayName,
      baseBranch: gitBaseBranch,
      githubRepo: gitGithubRepo,
      language: gitLanguage,
      startCommand: gitStartCmd,
      healthUrl: gitHealthUrl,
      testCommand: gitTestCmd,
      envFile: gitEnvFile,
      defaultSkillPacks: gitSkillPacks,
    });
    if (!built.ok) {
      setSubmitError(built.error);
      return;
    }

    setSubmitting(true);
    try {
      const res = await securityApi.onboardTarget(built.payload);
      finalizeSuccess(res);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to clone and onboard repository.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleManifestSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    const built = buildOnboardPayload({
      mode: 'manifest_init',
      targetId: manTargetId,
      displayName: manDisplayName,
      repoRef: manRepoRef,
      baseBranch: manBaseBranch,
      githubRepo: manGithubRepo,
      language: manLanguage,
      startCommand: manStartCmd,
      healthUrl: manHealthUrl,
      testCommand: manTestCmd,
      envFile: manEnvFile,
      defaultSkillPacks: manSkillPacks,
    });
    if (!built.ok) {
      setSubmitError(built.error);
      return;
    }

    setSubmitting(true);
    try {
      const res = await securityApi.onboardTarget(built.payload);
      finalizeSuccess(res);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to initialize target manifest.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (completed) {
    return (
      <div className="space-y-4" data-testid="onboard-complete-summary">
        <div className="flex items-start gap-3 rounded-lg border border-emerald-500/30 bg-[#09090b] p-4">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">
                {completed.target.displayName}
              </h3>
              <span className="rounded border border-zinc-800 bg-[#111114] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300">
                {completed.onboarding.targetId}
              </span>
              <span className="rounded border border-zinc-800 bg-[#111114] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                {formatLanguageLabel(completed.target.language)}
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              Security Graphify indexed the codebase and provisioned an isolated 3D department with
              an 8-worker security response team.
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-[#09090b] p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <Network className="h-3.5 w-3.5 text-zinc-400" />
              Security Graphify (0 LLM Tokens)
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
              <div className="rounded border border-zinc-800/80 bg-[#111114] px-2.5 py-2">
                <div className="text-[0.6875rem] text-zinc-500">Files</div>
                <div className="mt-0.5 text-sm font-semibold text-zinc-100">
                  {completed.onboarding.graphStats.files}
                </div>
              </div>
              <div className="rounded border border-zinc-800/80 bg-[#111114] px-2.5 py-2">
                <div className="text-[0.6875rem] text-zinc-500">Entrypoints</div>
                <div className="mt-0.5 text-sm font-semibold text-zinc-100">
                  {completed.onboarding.graphStats.entrypoints}
                </div>
              </div>
              <div className="rounded border border-zinc-800/80 bg-[#111114] px-2.5 py-2">
                <div className="text-[0.6875rem] text-zinc-500">Sinks</div>
                <div className="mt-0.5 text-sm font-semibold text-zinc-100">
                  {completed.onboarding.graphStats.sinks}
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between text-[0.75rem] text-zinc-400">
              <span>Cross-Service Links</span>
              <span className="font-mono font-medium text-zinc-100 tabular-nums">
                {completed.onboarding.crossServiceLinksCount}
              </span>
            </div>
            <div>
              <div className="mb-1 text-[0.6875rem] font-medium text-zinc-500 uppercase">
                Connected Services
              </div>
              {completed.onboarding.connectedServices.length === 0 ? (
                <p className="text-[0.75rem] text-zinc-500">
                  Standalone service (no cross-service edges yet).
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {completed.onboarding.connectedServices.map((svc) => (
                    <span
                      key={svc}
                      className="rounded border border-zinc-700 bg-[#111114] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-200"
                    >
                      {svc}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col justify-between space-y-3 rounded-lg border border-zinc-800 bg-[#09090b] p-3.5">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <Building2 className="h-3.5 w-3.5 text-zinc-400" />
                3D Department Provisioned
              </div>
              <div className="rounded border border-zinc-800/80 bg-[#111114] p-3">
                <div className="font-mono text-xs font-medium text-zinc-100">
                  {completed.onboarding.departmentId}
                </div>
                <div className="mt-0.5 text-[0.75rem] text-zinc-400">
                  {completed.onboarding.departmentName}
                </div>
                <div className="mt-2 inline-flex items-center gap-1.5 rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300 tabular-nums">
                  {completed.onboarding.workerCount} Digital Workers
                </div>
              </div>
            </div>
            <p className="text-[0.75rem] leading-relaxed text-zinc-500">
              Inspect intra-service attack paths in the L2 Knowledge Graph or fly straight to this
              department&apos;s room in the 3D Virtual Office.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800/80 pt-3">
          <Button variant="ghost" onClick={onClose}>
            Done
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              flyToOfficeDepartment(completed.onboarding.targetId, setRoute);
              onClose();
            }}
          >
            <Building2 className="h-3.5 w-3.5" />
            Fly to 3D Department
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              openKnowledgeGraph({
                level: 'service',
                targetId: completed.onboarding.targetId,
              });
              onClose();
            }}
          >
            <Network className="h-3.5 w-3.5" />
            Open Knowledge Graph
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1 border-b border-zinc-800/80 pb-3">
        <button
          type="button"
          onClick={() => {
            setTab('catalog');
            setSubmitError(null);
          }}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            tab === 'catalog'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Available Catalog
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('git_clone');
            setSubmitError(null);
          }}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            tab === 'git_clone'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
          }`}
        >
          <FolderGit2 className="h-3.5 w-3.5" />
          Git Repository
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('manifest_init');
            setSubmitError(null);
          }}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            tab === 'manifest_init'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
          }`}
        >
          <FileCode2 className="h-3.5 w-3.5" />
          Custom Manifest
        </button>
      </div>

      {submitError && <InlineAlert tone="danger">{submitError}</InlineAlert>}

      {tab === 'catalog' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">
            1-click onboard pre-configured product target fixtures into your organization with
            automatic Security Graphify indexing and 3D department provisioning.
          </p>

          {catalogError && <InlineAlert tone="danger">{catalogError}</InlineAlert>}

          {catalogLoading ? (
            <div className="rounded-lg border border-zinc-800 bg-[#09090b] px-4 py-8 text-center text-xs text-zinc-500">
              Loading available target catalog…
            </div>
          ) : catalog.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-800 bg-[#09090b] px-4 py-8 text-center text-xs text-zinc-500">
              No catalog target fixtures found on disk. Use Git Repository or Custom Manifest to
              onboard a service.
            </div>
          ) : (
            <div className="space-y-2">
              {catalog.map((entry) => (
                <div
                  key={entry.targetId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-[#09090b] p-3.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-zinc-100">
                        {entry.displayName}
                      </span>
                      <span className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                        {entry.targetId}
                      </span>
                      <span className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                        {formatLanguageLabel(entry.language)}
                      </span>
                      <span className="rounded border border-zinc-800 bg-[#111114] px-1.5 py-0.5 font-mono text-[0.6875rem] text-zinc-500">
                        {formatTargetSourceLabel(entry.source)}
                      </span>
                      {entry.registered && (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[0.6875rem] font-medium text-emerald-300">
                          <PackageCheck className="h-3 w-3" />
                          Already registered
                        </span>
                      )}
                    </div>
                    <div className="truncate font-mono text-[0.6875rem] text-zinc-500">
                      {entry.repoRef} · branch {entry.baseBranch}
                      {entry.githubRepo ? ` · ${entry.githubRepo}` : ''}
                    </div>
                  </div>

                  <Button
                    variant={entry.registered ? 'secondary' : 'primary'}
                    size="xs"
                    disabled={entry.registered || catalogBusyId !== null}
                    onClick={() => void handleCatalogOnboard(entry)}
                  >
                    {entry.registered
                      ? 'Registered'
                      : catalogBusyId === entry.targetId
                        ? 'Onboarding…'
                        : 'Onboard'}
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end border-t border-zinc-800/80 pt-3">
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      )}

      {tab === 'git_clone' && (
        <form onSubmit={(e) => void handleGitSubmit(e)} className="space-y-3.5">
          {githubConnected && githubRepos.length > 0 && (
            <div className="rounded-lg border border-zinc-800 bg-[#09090b] p-3">
              <label className="mb-1.5 block text-[0.75rem] font-medium text-zinc-300">
                GitHub App Quick-Pick ({githubRepos.length} authorized)
              </label>
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) handleSelectGithubRepo(e.target.value);
                }}
                className={INPUT_CLASS}
              >
                <option value="">Select an authorized GitHub repository…</option>
                {githubRepos.map((repo) => (
                  <option key={repo.id} value={repo.fullName}>
                    {repo.fullName} ({repo.private ? 'private' : 'public'} · {repo.defaultBranch})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
              Git HTTPS URL *
            </label>
            <input
              required
              value={gitUrl}
              onChange={(e) => handleGitUrlChange(e.target.value)}
              placeholder="https://github.com/org/wallet-ledger-svc.git"
              className={INPUT_CLASS}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Target ID (slug)
              </label>
              <input
                value={gitTargetId}
                onChange={(e) => {
                  setSlugTouched(true);
                  setGitTargetId(e.target.value);
                }}
                placeholder="wallet-ledger-svc"
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Display Name
              </label>
              <input
                value={gitDisplayName}
                onChange={(e) => {
                  setNameTouched(true);
                  setGitDisplayName(e.target.value);
                }}
                placeholder="Wallet Ledger Svc"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 flex items-center gap-1 text-[0.75rem] font-medium text-zinc-400">
                <GitBranch className="h-3 w-3" /> Base Branch (optional)
              </label>
              <input
                value={gitBaseBranch}
                onChange={(e) => setGitBaseBranch(e.target.value)}
                placeholder="Auto-detect default branch (e.g. main)"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                GitHub Sandbox Repo (optional)
              </label>
              <input
                value={gitGithubRepo}
                onChange={(e) => {
                  setGithubRepoTouched(true);
                  setGitGithubRepo(e.target.value);
                }}
                placeholder="owner/repo"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800/80 bg-[#09090b] p-3">
            <button
              type="button"
              onClick={() => setShowRuntimeOverrides((prev) => !prev)}
              className="flex w-full items-center justify-between text-left text-xs font-medium text-zinc-300 hover:text-zinc-100"
            >
              <span>Runtime &amp; Skill Pack Overrides (Optional)</span>
              {showRuntimeOverrides ? (
                <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
              )}
            </button>

            {showRuntimeOverrides && (
              <div className="mt-3 space-y-3 border-t border-zinc-800/80 pt-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                      Language Override
                    </label>
                    <select
                      value={gitLanguage}
                      onChange={(e) => setGitLanguage(e.target.value as TargetLanguage | 'auto')}
                      className={INPUT_CLASS}
                    >
                      <option value="auto">Auto-detect from repository</option>
                      <option value="node_ts">Node.js / TypeScript</option>
                      <option value="python">Python</option>
                      <option value="other">Other (Recon Only)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                      Sandbox Env File
                    </label>
                    <input
                      value={gitEnvFile}
                      onChange={(e) => setGitEnvFile(e.target.value)}
                      placeholder=".env.sandbox"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                      Start Command
                    </label>
                    <input
                      value={gitStartCmd}
                      onChange={(e) => setGitStartCmd(e.target.value)}
                      placeholder="npm start"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                      Health URL
                    </label>
                    <input
                      value={gitHealthUrl}
                      onChange={(e) => setGitHealthUrl(e.target.value)}
                      placeholder="http://127.0.0.1:4000/health"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                      Test Command
                    </label>
                    <input
                      value={gitTestCmd}
                      onChange={(e) => setGitTestCmd(e.target.value)}
                      placeholder="npm test"
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                {skillPacks.length > 0 && (
                  <div>
                    <label className="mb-1.5 block text-[0.75rem] font-medium text-zinc-400">
                      Default Skill Packs
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {skillPacks.map((pack) => {
                        const active = gitSkillPacks.includes(pack.id);
                        return (
                          <button
                            key={pack.id}
                            type="button"
                            onClick={() => togglePack(pack.id, gitSkillPacks, setGitSkillPacks)}
                            className={`rounded-md border px-2.5 py-1 text-[0.75rem] font-medium transition-colors ${
                              active
                                ? 'border-zinc-400 bg-zinc-800 text-zinc-100'
                                : 'border-zinc-800 bg-[#111114] text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {pack.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Cloning & Indexing…' : 'Clone & Onboard Repository'}
            </Button>
          </div>
        </form>
      )}

      {tab === 'manifest_init' && (
        <form onSubmit={(e) => void handleManifestSubmit(e)} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Target ID (slug) *
              </label>
              <input
                required
                value={manTargetId}
                onChange={(e) => setManTargetId(e.target.value)}
                placeholder="wallet-ledger-svc"
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Display Name *
              </label>
              <input
                required
                value={manDisplayName}
                onChange={(e) => setManDisplayName(e.target.value)}
                placeholder="Wallet Ledger Service"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Repo Ref (Local path or Git HTTPS) *
              </label>
              <input
                required
                value={manRepoRef}
                onChange={(e) => setManRepoRef(e.target.value)}
                placeholder="/repos/wallet-ledger-svc"
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                GitHub Sandbox Repo (optional)
              </label>
              <input
                value={manGithubRepo}
                onChange={(e) => setManGithubRepo(e.target.value)}
                placeholder="owner/antflow-sandbox"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Runtime Language *
              </label>
              <select
                value={manLanguage}
                onChange={(e) => setManLanguage(e.target.value as TargetLanguage)}
                className={INPUT_CLASS}
              >
                <option value="node_ts">Node.js / TypeScript</option>
                <option value="python">Python</option>
                <option value="other">Other (Recon Only)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Base Branch *
              </label>
              <input
                required
                value={manBaseBranch}
                onChange={(e) => setManBaseBranch(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Sandbox Env File
              </label>
              <input
                value={manEnvFile}
                onChange={(e) => setManEnvFile(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Start Command *
              </label>
              <input
                required
                value={manStartCmd}
                onChange={(e) => setManStartCmd(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Health URL
              </label>
              <input
                value={manHealthUrl}
                onChange={(e) => setManHealthUrl(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Test Command *
              </label>
              <input
                required
                value={manTestCmd}
                onChange={(e) => setManTestCmd(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {skillPacks.length > 0 && (
            <div>
              <label className="mb-1.5 block text-[0.75rem] font-medium text-zinc-400">
                Default Skill Packs
              </label>
              <div className="flex flex-wrap gap-1.5">
                {skillPacks.map((pack) => {
                  const active = manSkillPacks.includes(pack.id);
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => togglePack(pack.id, manSkillPacks, setManSkillPacks)}
                      className={`rounded-md border px-2.5 py-1 text-[0.75rem] font-medium transition-colors ${
                        active
                          ? 'border-zinc-400 bg-zinc-800 text-zinc-100'
                          : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {pack.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Initializing & Indexing…' : 'Initialize & Onboard'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export function OnboardRepositoryModal({
  open,
  onClose,
  initialTab = 'catalog',
  onOnboarded,
}: OnboardRepositoryModalProps) {
  const [completedTitle, setCompletedTitle] = useState(false);

  const handleClose = () => {
    setCompletedTitle(false);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={completedTitle ? 'Onboarding Complete' : 'Add Repository & Department'}
      maxWidthClassName="max-w-[48rem]"
    >
      {open && (
        <OnboardRepositoryContent
          initialTab={initialTab}
          onClose={handleClose}
          onOnboarded={onOnboarded}
          onCompletedChange={setCompletedTitle}
        />
      )}
    </Modal>
  );
}
