import { useEffect, useState, type FormEvent } from 'react';
import { RulesOfEngagementPanel } from './RulesOfEngagementPanel';
import { BusinessInvariantsPanel } from './BusinessInvariantsPanel';
import { CampaignBlackboardPanel } from './CampaignBlackboardPanel';
import { MissedBugsPanel } from './MissedBugsPanel';
import {
  Building2,
  CheckCircle2,
  Container,
  FileCode2,
  FolderGit2,
  GitBranch,
  KeyRound,
  Network,
  ShieldCheck,
} from 'lucide-react';
import {
  integrationsApi,
  type GitHubAuthorizedRepoDto,
} from '@/shared/api/integrationsApi';
import {
  securityApi,
  type OnboardTargetResponseDto,
  type PrepareTargetSandboxResponseDto,
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { Modal } from '@/shared/ui/Modal';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import {
  buildOnboardPayload,
  buildStarterPipelineYaml,
  buildUpdateConfigPayload,
  deriveDisplayNameFromSlug,
  deriveGithubRepoFromUrl,
  deriveSlugFromGitUrl,
  dispatchTargetsUpdated,
  flyToOfficeDepartment,
  formatTargetStackSummary,
} from './repositories.utils';

interface OnboardRepositoryModalProps {
  open: boolean;
  editTargetId?: string | null;
  onClose: () => void;
  onOnboarded?: (response: OnboardTargetResponseDto) => void;
}

const INPUT_CLASS = 'af-capsule-input w-full';
const SELECT_CLASS = 'af-capsule-select w-full';
const CODE_TEXTAREA_CLASS =
  'w-full rounded-2xl border border-[#282830] bg-[#14141a] p-3.5 font-mono text-[0.75rem] leading-relaxed text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-400 disabled:cursor-not-allowed disabled:opacity-60';

interface OnboardRepositoryContentProps {
  editTargetId: string | null;
  onClose: () => void;
  onOnboarded?: (response: OnboardTargetResponseDto) => void;
  onCompletedChange: (completed: boolean) => void;
}

function OnboardRepositoryContent({
  editTargetId,
  onClose,
  onOnboarded,
  onCompletedChange,
}: OnboardRepositoryContentProps) {
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const openKnowledgeGraph = useWorkforceStore((s) => s.openKnowledgeGraph);
  const setSecurityTargets = useWorkforceStore((s) => s.setSecurityTargets);
  const showToast = useWorkforceStore((s) => s.showToast);

  const isEditMode = Boolean(editTargetId);

  const [githubConnected, setGithubConnected] = useState(false);
  const [githubRepos, setGithubRepos] = useState<GitHubAuthorizedRepoDto[]>([]);

  const [repoUrl, setRepoUrl] = useState('');
  const [targetId, setTargetId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [baseBranch, setBaseBranch] = useState('main');
  const [githubRepo, setGithubRepo] = useState('');

  const [slugTouched, setSlugTouched] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [yamlTouched, setYamlTouched] = useState(false);

  const [pipelineYaml, setPipelineYaml] = useState(() =>
    buildStarterPipelineYaml('Payment Service'),
  );
  const [envText, setEnvText] = useState('');
  const [existingEnvKeys, setExistingEnvKeys] = useState<string[]>([]);
  const [clearEnv, setClearEnv] = useState(false);
  const [systemEnvText, setSystemEnvText] = useState('');
  const [clearSystemEnv, setClearSystemEnv] = useState(false);

  const [loadingConfig, setLoadingConfig] = useState(isEditMode);
  const [submitting, setSubmitting] = useState(false);
  const [preparingSandbox, setPreparingSandbox] = useState(false);
  const [sandboxPrepResult, setSandboxPrepResult] =
    useState<PrepareTargetSandboxResponseDto | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<OnboardTargetResponseDto | null>(null);

  useEffect(() => {
    let cancelled = false;

    if (editTargetId) {
      void securityApi
        .getTargetConfig(editTargetId)
        .then((cfg) => {
          if (cancelled) return;
          setRepoUrl(cfg.repoRef);
          setTargetId(cfg.targetId);
          setDisplayName(cfg.displayName);
          setBaseBranch(cfg.baseBranch || 'main');
          setGithubRepo(cfg.githubRepo ?? '');
          setPipelineYaml(cfg.pipelineYaml);
          setExistingEnvKeys(cfg.envKeys);
          setEnvText('');
          setClearEnv(false);
          setYamlTouched(true);
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setSubmitError(
              err instanceof Error ? err.message : 'Failed to load target CI/CD configuration.',
            );
          }
        })
        .finally(() => {
          if (!cancelled) setLoadingConfig(false);
        });

      return () => {
        cancelled = true;
      };
    }

    void Promise.allSettled([
      securityApi.listTargets(),
      integrationsApi.getGitHubStatus(),
    ]).then(async ([targetsRes, ghStatusRes]) => {
      if (cancelled) return;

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
    });

    return () => {
      cancelled = true;
    };
  }, [editTargetId, setSecurityTargets]);

  function handleRepoUrlChange(nextUrl: string) {
    setRepoUrl(nextUrl);
    setSubmitError(null);
    const derivedSlug = deriveSlugFromGitUrl(nextUrl);
    const derivedName = deriveDisplayNameFromSlug(derivedSlug);

    if (!slugTouched) {
      setTargetId(derivedSlug);
    }
    if (!nameTouched) {
      setDisplayName(derivedName);
      if (!yamlTouched && derivedName) {
        setPipelineYaml(buildStarterPipelineYaml(derivedName));
      }
    }
    setGithubRepo(deriveGithubRepoFromUrl(nextUrl) ?? '');
  }

  function handleSelectGithubRepo(fullName: string) {
    const repo = githubRepos.find((r) => r.fullName === fullName);
    if (!repo) return;
    const derivedSlug = deriveSlugFromGitUrl(repo.cloneUrl || repo.name);
    const derivedName = deriveDisplayNameFromSlug(derivedSlug || repo.name);
    setRepoUrl(repo.cloneUrl);
    setBaseBranch(repo.defaultBranch || 'main');
    setGithubRepo(repo.fullName);
    setTargetId(derivedSlug);
    setDisplayName(derivedName);
    setSlugTouched(false);
    setNameTouched(false);
    if (!yamlTouched) {
      setPipelineYaml(buildStarterPipelineYaml(derivedName));
    }
    setSubmitError(null);
  }

  function resetStarterTemplate() {
    const serviceLabel = displayName.trim() || 'Payment Service';
    setPipelineYaml(buildStarterPipelineYaml(serviceLabel));
    setYamlTouched(false);
    setSubmitError(null);
  }

  async function handlePrepareSandboxImage(forTargetId: string) {
    setPreparingSandbox(true);
    setSubmitError(null);
    try {
      const res = await securityApi.prepareTargetSandbox(forTargetId);
      setSandboxPrepResult(res);
      showToast(
        res.skippedReason
          ? `Sandbox image skipped (${res.skippedReason}); using base image ${res.imageTag}`
          : res.cacheHit
            ? `Sandbox image cache hit: ${res.imageTag}`
            : `Built sandbox image ${res.imageTag} in ${(res.durationMs / 1000).toFixed(1)}s`,
      );
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to prepare sandbox image.',
      );
    } finally {
      setPreparingSandbox(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitError(null);

    if (editTargetId) {
      const built = buildUpdateConfigPayload({
        displayName,
        baseBranch,
        githubRepo,
        pipelineYaml,
        envText,
        clearEnv,
        systemEnvText,
        clearSystemEnv,
      });
      if (!built.ok) {
        setSubmitError(built.error);
        return;
      }

      setSubmitting(true);
      try {
        const res = await securityApi.updateTargetConfig(editTargetId, built.payload);
        const refreshed = await securityApi.listTargets().catch(() => null);
        if (refreshed) {
          setSecurityTargets(refreshed.targets, refreshed.skillPacks);
        }
        dispatchTargetsUpdated('updated', res.target.targetId);
        showToast(`Updated pipeline & configuration for "${res.target.displayName}"`);
        onOnboarded?.(res);
        onClose();
      } catch (err) {
        setSubmitError(
          err instanceof Error ? err.message : 'Failed to update target configuration.',
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const built = buildOnboardPayload({
      repoUrl,
      targetId,
      displayName,
      baseBranch,
      githubRepo,
      pipelineYaml,
      envText,
    });
    if (!built.ok) {
      setSubmitError(built.error);
      return;
    }

    setSubmitting(true);
    try {
      const res = await securityApi.onboardTarget(built.payload);
      const refreshed = await securityApi.listTargets().catch(() => null);
      if (refreshed) {
        setSecurityTargets(refreshed.targets, refreshed.skillPacks);
      }
      setCompleted(res);
      onCompletedChange(true);
      dispatchTargetsUpdated('onboarded', res.target.targetId);
      showToast(`Onboarded "${res.target.displayName}" & provisioned 3D service pod`);
      onOnboarded?.(res);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Failed to onboard repository.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (completed) {
    const { target, onboarding } = completed;
    const stats = onboarding.graphStats;

    return (
      <div className="space-y-4" data-testid="onboard-complete-summary">
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.045] p-4">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-zinc-100">{target.displayName}</h3>
              <span className="rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300">
                {target.targetId}
              </span>
              <span className="rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                {formatTargetStackSummary(target.language, target.ecosystems)}
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-300">
              Cloned cleanly over HTTPS, compiled CI/CD pipeline, vaulted{' '}
              <span className="font-mono text-zinc-100">{target.envKeys?.length ?? 0}</span>{' '}
              environment variable(s), indexed 0-token Security Graphify, and provisioned 3D
              Service Pod <span className="font-mono text-zinc-100">{onboarding.departmentId}</span>{' '}
              linked to Security HQ&apos;s 8 shared specialists.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {[
            {
              label: 'Detected Stack',
              value: formatTargetStackSummary(target.language, target.ecosystems),
            },
            { label: 'Files Indexed', value: String(stats.files) },
            { label: 'AST Symbols', value: String(stats.symbols) },
            { label: 'Entrypoints', value: String(stats.entrypoints) },
            { label: 'Sensitive Sinks', value: String(stats.sinks) },
            { label: 'Attack Paths', value: String(stats.attackPaths) },
          ].map((item) => (
            <div key={item.label} className="af-subcard px-3.5 py-3">
              <div className="text-[0.6875rem] tracking-wider text-zinc-500 uppercase">
                {item.label}
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                {item.value}
              </div>
            </div>
          ))}
        </div>

        <div className="af-subcard space-y-1.5 p-3.5 text-xs text-zinc-300">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-zinc-400">Cross-Service Fleet Links</span>
            <span className="font-mono font-medium text-zinc-100 tabular-nums">
              {onboarding.crossServiceLinksCount} link(s)
            </span>
          </div>
          {target.gatewayUpstreamUrl && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-zinc-400">Shield Gateway Upstream</span>
              <span className="font-mono text-[0.6875rem] text-emerald-300">
                {target.gatewayUpstreamUrl}
              </span>
            </div>
          )}
          {sandboxPrepResult && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-zinc-400">Sandbox Runtime Image</span>
              <span className="font-mono text-[0.6875rem] text-zinc-200">
                {sandboxPrepResult.imageTag}{' '}
                {sandboxPrepResult.cacheHit ? '(cached)' : sandboxPrepResult.built ? '(built)' : ''}
              </span>
            </div>
          )}
        </div>

        {submitError && <InlineAlert tone="danger">{submitError}</InlineAlert>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[#26262f] pt-3">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                openKnowledgeGraph({ level: 'service', targetId: target.targetId });
                onClose();
              }}
            >
              <Network className="h-3.5 w-3.5" />
              Open Knowledge Graph
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                flyToOfficeDepartment(target.targetId, setRoute);
                onClose();
              }}
            >
              <Building2 className="h-3.5 w-3.5" />
              Fly to 3D Pod
            </Button>
            <Button
              variant="secondary"
              disabled={preparingSandbox}
              onClick={() => void handlePrepareSandboxImage(target.targetId)}
            >
              <Container className="h-3.5 w-3.5" />
              {preparingSandbox ? 'Building Image…' : 'Pre-Build Sandbox Image'}
            </Button>
          </div>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    );
  }

  if (loadingConfig) {
    return (
      <div className="py-12 text-center text-xs text-zinc-500">
        Loading CI/CD pipeline &amp; vaulted environment metadata…
      </div>
    );
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {submitError && <InlineAlert tone="danger">{submitError}</InlineAlert>}

      {/* Step 1: Repository & Branch */}
      <section className="af-subcard space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <FolderGit2 className="h-3.5 w-3.5 text-zinc-400" />
            <span>1. Git Repository &amp; Branch</span>
          </div>
          {isEditMode && (
            <span className="rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
              {targetId}
            </span>
          )}
        </div>

        {!isEditMode && githubConnected && githubRepos.length > 0 && (
          <div>
            <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
              Quick-Fill from Connected GitHub App
            </label>
            <select
              defaultValue=""
              onChange={(e) => handleSelectGithubRepo(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">— Select an authorized GitHub repository —</option>
              {githubRepos.map((repo) => (
                <option key={repo.id} value={repo.fullName}>
                  {repo.fullName} ({repo.private ? 'private' : 'public'} · {repo.defaultBranch})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label
              htmlFor="cicd-repo-url"
              className="mb-1 block text-[0.75rem] font-medium text-zinc-300"
            >
              Repository HTTPS URL
            </label>
            <input
              id="cicd-repo-url"
              value={repoUrl}
              disabled={isEditMode}
              onChange={(e) => handleRepoUrlChange(e.target.value)}
              placeholder="https://github.com/mopay-org/mopay-checkout.git"
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>

          <div>
            <label
              htmlFor="cicd-branch"
              className="mb-1 block text-[0.75rem] font-medium text-zinc-300"
            >
              Base Branch
            </label>
            <div className="relative">
              <GitBranch className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                id="cicd-branch"
                value={baseBranch}
                onChange={(e) => setBaseBranch(e.target.value)}
                placeholder="main"
                className={`${INPUT_CLASS} pl-9 font-mono`}
              />
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="cicd-target-id"
              className="mb-1 block text-[0.75rem] font-medium text-zinc-400"
            >
              Service Slug (`targetId`)
            </label>
            <input
              id="cicd-target-id"
              value={targetId}
              disabled={isEditMode}
              onChange={(e) => {
                setSlugTouched(true);
                setTargetId(e.target.value);
              }}
              placeholder="mopay-checkout"
              className={`${INPUT_CLASS} font-mono`}
            />
          </div>

          <div>
            <label
              htmlFor="cicd-display-name"
              className="mb-1 block text-[0.75rem] font-medium text-zinc-400"
            >
              Display Name
            </label>
            <input
              id="cicd-display-name"
              value={displayName}
              onChange={(e) => {
                setNameTouched(true);
                setDisplayName(e.target.value);
              }}
              placeholder="MoPay Checkout Gateway"
              className={INPUT_CLASS}
            />
          </div>
        </div>
      </section>

      {/* Step 2: Build & Run Pipeline YAML */}
      <section className="af-subcard space-y-2.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <FileCode2 className="h-3.5 w-3.5 text-zinc-400" />
            <span>2. Build &amp; Run Pipeline (`pipeline.yaml`)</span>
          </div>

          <div className="flex items-center gap-2">
            {!isEditMode && yamlTouched && (
              <button
                type="button"
                onClick={resetStarterTemplate}
                className="font-mono text-[0.6875rem] text-zinc-400 underline hover:text-zinc-200"
              >
                Reset template
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
              <Container className="h-3 w-3 text-zinc-400" />
              Auto-Detect Stack · Polyglot CI/CD
            </span>
          </div>
        </div>

        <p className="text-[0.6875rem] text-zinc-500">
          Stored in AntFlow Control Plane (zero config files required inside your Git repository).
          Supports single-stack or polyglot repos (<code className="text-zinc-300">language: auto</code>,
          multi-step <code className="text-zinc-300">build.install</code>, custom{' '}
          <code className="text-zinc-300">build.image</code>, and{' '}
          <code className="text-zinc-300">gateway.upstreamUrl</code>).
        </p>

        <textarea
          aria-label="Pipeline YAML configuration"
          rows={13}
          spellCheck={false}
          value={pipelineYaml}
          onChange={(e) => {
            setYamlTouched(true);
            setPipelineYaml(e.target.value);
          }}
          className={CODE_TEXTAREA_CLASS}
        />
      </section>

      {/* Step 3: Vaulted Sandbox Environment Variables (.env) */}
      <section className="af-subcard space-y-2.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
            <KeyRound className="h-3.5 w-3.5 text-zinc-400" />
            <span>3. Sandbox Environment Variables (`.env`)</span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
            <ShieldCheck className="h-3 w-3 text-emerald-400" />
            AES-256-GCM Vaulted · Secret-Blind
          </span>
        </div>

        {isEditMode && existingEnvKeys.length > 0 && !clearEnv && (
          <div className="space-y-2 rounded-xl border border-[#26262f] bg-[#121217] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[0.6875rem] text-zinc-400">
              <span>
                Currently vaulted keys ({existingEnvKeys.length}) — leave textarea blank to keep
                unchanged:
              </span>
              <button
                type="button"
                onClick={() => {
                  setClearEnv(true);
                  setEnvText('');
                }}
                className="text-rose-400 underline hover:text-rose-300"
              >
                Clear vaulted .env
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {existingEnvKeys.map((key) => (
                <span
                  key={key}
                  className="rounded-full border border-[#282830] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
                >
                  {key}=••••••••
                </span>
              ))}
            </div>
          </div>
        )}

        {isEditMode && clearEnv && (
          <div className="flex items-center justify-between rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[0.75rem] text-amber-200">
            <span>Vaulted .env variables will be cleared when you save.</span>
            <button
              type="button"
              onClick={() => setClearEnv(false)}
              className="underline hover:text-white"
            >
              Undo
            </button>
          </div>
        )}

        <textarea
          aria-label="Sandbox .env variables"
          rows={4}
          spellCheck={false}
          disabled={clearEnv}
          value={envText}
          onChange={(e) => setEnvText(e.target.value)}
          placeholder={
            'PORT=3001\nDATABASE_URL=sqlite:///tmp/sandbox.db\nLEDGER_SERVICE_URL=http://mopay-ledger:3002\nINTERNAL_SIGNING_SECRET=sandbox-test-secret'
          }
          className={CODE_TEXTAREA_CLASS}
        />

        {isEditMode && (
          <div className="space-y-1.5 pt-2" data-testid="system-env-overlay">
            <div className="flex items-center justify-between gap-2 text-[0.75rem]">
              <span className="text-zinc-300">System .env overlay</span>
              <label className="inline-flex items-center gap-1.5 text-zinc-500">
                <input type="checkbox" checked={clearSystemEnv} onChange={(e) => setClearSystemEnv(e.target.checked)} /> Clear stored overlay
              </label>
            </div>
            <p className="text-[0.6875rem] text-zinc-500">
              Applied on top of this repo's .env only when it runs inside its system (e.g. peer URLs like LEDGER_URL=http://ledger:3002). Vaulted;
              never shown again. Leave empty to keep the stored overlay.
            </p>
            <textarea
              aria-label="System .env overlay"
              rows={3}
              spellCheck={false}
              disabled={clearSystemEnv}
              value={systemEnvText}
              onChange={(e) => setSystemEnvText(e.target.value)}
              placeholder={'LEDGER_SERVICE_URL=http://ledger:3002'}
              className={CODE_TEXTAREA_CLASS}
            />
          </div>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[#26262f] pt-3">
        <div>
          {isEditMode && editTargetId && (
            <Button
              type="button"
              variant="secondary"
              disabled={preparingSandbox || submitting}
              onClick={() => void handlePrepareSandboxImage(editTargetId)}
            >
              <Container className="h-3.5 w-3.5" />
              {preparingSandbox ? 'Building Sandbox Image…' : 'Rebuild Sandbox Image'}
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting
              ? isEditMode
                ? 'Saving Pipeline…'
                : 'Cloning & Indexing…'
              : isEditMode
                ? 'Save Pipeline & Sync'
                : 'Clone & Onboard Service'}
          </Button>
        </div>
      </div>
    </form>
  );
}

export function OnboardRepositoryModal({
  open,
  editTargetId = null,
  onClose,
  onOnboarded,
}: OnboardRepositoryModalProps) {
  const [completedTitle, setCompletedTitle] = useState(false);

  const handleClose = () => {
    setCompletedTitle(false);
    onClose();
  };

  const title = completedTitle
    ? 'Onboarding Complete'
    : editTargetId
      ? `Configure CI/CD Pipeline · ${editTargetId}`
      : 'Add Repository (CI/CD Pipeline & .env)';

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      maxWidthClassName="max-w-[52rem]"
    >
      {open && (
        <>
          <OnboardRepositoryContent
            key={editTargetId ?? '__new__'}
            editTargetId={editTargetId}
            onClose={handleClose}
            onOnboarded={onOnboarded}
            onCompletedChange={setCompletedTitle}
          />
          {editTargetId && !completedTitle && (
            <>
              <RulesOfEngagementPanel targetId={editTargetId} />
              <BusinessInvariantsPanel targetId={editTargetId} />
              <CampaignBlackboardPanel targetId={editTargetId} />
              <MissedBugsPanel targetId={editTargetId} />
            </>
          )}
        </>
      )}
    </Modal>
  );
}
