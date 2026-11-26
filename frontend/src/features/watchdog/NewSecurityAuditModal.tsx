import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { GitBranch, PlusCircle, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  securityApi,
  type AuditScope,
  type AvailableTargetManifestDto,
  type ListTargetsResponseDto,
  type RegisteredTargetDto,
} from '@/shared/api/securityApi';
import { dispatchTargetsUpdated } from '@/features/repositories/repositories.utils';
import { useWorkforceStore } from '../../store/useWorkforceStore';

interface NewSecurityAuditModalProps {
  open: boolean;
  onClose: () => void;
  onAuditCreated?: (auditRunId: string) => void;
}

type ModalTab = 'audit' | 'register';

const INPUT_CLASS =
  'h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600 disabled:cursor-not-allowed disabled:opacity-60';

export function NewSecurityAuditModal({
  open,
  onClose,
  onAuditCreated,
}: NewSecurityAuditModalProps) {
  const { security, setSecurityTargets, showToast } = useWorkforceStore();

  const [tab, setTab] = useState<ModalTab>('audit');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [auditScope, setAuditScope] = useState<AuditScope>('full_service');
  const [baseRef, setBaseRef] = useState('main');
  const [submittingAudit, setSubmittingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const [availableManifests, setAvailableManifests] = useState<AvailableTargetManifestDto[]>([]);
  const [regTargetId, setRegTargetId] = useState('');
  const [regGithubRepo, setRegGithubRepo] = useState('');
  const [submittingTarget, setSubmittingTarget] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  const targets = security.targets;

  const applyTargetsResponse = useCallback(
    (res: ListTargetsResponseDto) => {
      setLoadError(null);
      setSecurityTargets(res.targets, res.skillPacks);
      const manifests = res.availableManifests ?? [];
      setAvailableManifests(manifests);
      if (res.targets.length > 0) {
        setSelectedTargetId((prev) => {
          const existing = res.targets.find((t) => t.targetId === prev);
          if (existing) return prev;
          return res.targets[0]!.targetId;
        });
      }
      setRegTargetId((prev) => {
        const stillUnregistered = manifests.find(
          (m) => m.targetId === prev && !m.alreadyRegistered,
        );
        if (stillUnregistered) return prev;
        const firstUnregistered = manifests.find((m) => !m.alreadyRegistered);
        return firstUnregistered ? firstUnregistered.targetId : '';
      });
    },
    [setSecurityTargets],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    securityApi
      .listTargets()
      .then((res) => {
        if (cancelled) return;
        applyTargetsResponse(res);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : 'Failed to load targets from the backend.',
        );
      });

    return () => {
      cancelled = true;
    };
  }, [open, applyTargetsResponse]);

  const activeTarget = targets.find((t) => t.targetId === selectedTargetId);
  const trimmedRegTargetId = regTargetId.trim();
  const selectedManifest = availableManifests.find(
    (m) => m.targetId === trimmedRegTargetId,
  );
  const isTargetAlreadyRegistered =
    Boolean(selectedManifest?.alreadyRegistered) ||
    targets.some((t) => t.targetId === trimmedRegTargetId);
  const manifestDeclaresGithubRepo = Boolean(selectedManifest?.githubRepo);

  function handleSelectTarget(target: RegisteredTargetDto) {
    setSelectedTargetId(target.targetId);
    setBaseRef(target.baseBranch || 'main');
  }

  function handleSelectManifest(manifest: AvailableTargetManifestDto) {
    if (manifest.alreadyRegistered) return;
    setRegisterError(null);
    setRegTargetId(manifest.targetId);
    setRegGithubRepo(manifest.githubRepo ?? '');
  }

  function handleTargetIdInputChange(nextValue: string) {
    setRegTargetId(nextValue);
    setRegisterError(null);
    const matched = availableManifests.find((m) => m.targetId === nextValue.trim());
    if (matched) {
      setRegGithubRepo(matched.githubRepo ?? '');
    }
  }

  async function handleStartAudit(e: FormEvent) {
    e.preventDefault();
    setAuditError(null);
    setSubmittingAudit(true);

    try {
      const response = await securityApi.createAudit({
        targetId: selectedTargetId,
        auditScope,
        baseRef: auditScope === 'diff_scoped' ? baseRef.trim() || 'main' : undefined,
      });

      showToast(
        response.status === 'unsupported_runtime'
          ? `${activeTarget?.displayName ?? selectedTargetId}: unsupported runtime, no audit run`
          : `Recon started for ${activeTarget?.displayName ?? selectedTargetId}`,
      );
      onAuditCreated?.(response.auditRunId);
      onClose();
    } catch (err) {
      setAuditError(
        err instanceof Error
          ? err.message
          : 'Failed to start security audit. Ensure backend /api/v1/security/audits is running.',
      );
    } finally {
      setSubmittingAudit(false);
    }
  }

  async function handleRegisterTarget(e: FormEvent) {
    e.preventDefault();
    setRegisterError(null);

    if (!/^[a-z0-9-]+$/.test(trimmedRegTargetId)) {
      setRegisterError(
        'targetId must use lowercase letters, digits, and hyphens only (e.g. finledger-pay).',
      );
      return;
    }

    if (isTargetAlreadyRegistered) {
      setRegisterError(`Target "${trimmedRegTargetId}" is already registered in this organization.`);
      return;
    }

    setSubmittingTarget(true);
    try {
      const githubRepoOverride = manifestDeclaresGithubRepo
        ? selectedManifest?.githubRepo
        : regGithubRepo.trim() || undefined;
      const res = await securityApi.registerTarget({
        targetId: trimmedRegTargetId,
        githubRepo: githubRepoOverride,
      });

      setRegGithubRepo('');
      const refreshed = await securityApi.listTargets();
      applyTargetsResponse(refreshed);
      dispatchTargetsUpdated('onboarded', res.target.targetId);
      handleSelectTarget(res.target);
      showToast(`Registered target "${res.target.displayName}"`);
      setTab('audit');
    } catch (err) {
      setRegisterError(
        err instanceof Error ? err.message : 'Failed to register target manifest.',
      );
    } finally {
      setSubmittingTarget(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New Security Audit"
      maxWidthClassName="max-w-[46rem]"
    >
      <div className="mb-4 flex gap-1 border-b border-zinc-800/80 pb-3">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            tab === 'audit'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Registered Targets
        </button>
        <button
          type="button"
          onClick={() => setTab('register')}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            tab === 'register'
              ? 'bg-zinc-800 text-zinc-100'
              : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
          }`}
        >
          <PlusCircle className="h-3.5 w-3.5" />
          Register Product Target
        </button>
      </div>

      {loadError && (
        <div className="mb-4">
          <InlineAlert tone="danger">Could not load targets: {loadError}</InlineAlert>
        </div>
      )}

      {tab === 'audit' ? (
        <form onSubmit={handleStartAudit} className="space-y-4">
          <div>
            <label className="mb-2 block text-[0.75rem] font-medium text-zinc-400">
              Product Target (antflow.target.json)
            </label>
            {targets.length === 0 ? (
              <div className="rounded-md border border-dashed border-zinc-800 bg-[#09090b] p-4 text-xs text-zinc-400">
                No product targets are registered yet. Switch to{' '}
                <button
                  type="button"
                  onClick={() => setTab('register')}
                  className="font-medium text-zinc-200 underline underline-offset-2 hover:text-white"
                >
                  Register Product Target
                </button>{' '}
                to onboard a vetted target manifest.
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-3">
                {targets.map((target) => {
                  const selected = target.targetId === selectedTargetId;
                  return (
                    <button
                      key={target.targetId}
                      type="button"
                      onClick={() => handleSelectTarget(target)}
                      className={`rounded-md border p-2.5 text-left transition-colors ${
                        selected
                          ? 'border-zinc-400 bg-zinc-900 text-zinc-100'
                          : 'border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-medium">{target.displayName}</span>
                        <span className="font-mono text-[0.6875rem] uppercase text-zinc-500">
                          {target.language}
                        </span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[0.6875rem] text-zinc-500">
                        {target.repoRef}
                      </p>
                      {(target.bugCount !== undefined || target.decoyCount !== undefined) && (
                        <p className="mt-1 text-[0.6875rem] text-zinc-400 tabular-nums">
                          {target.bugCount ?? 0} vulns · {target.decoyCount ?? 0} decoys
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            {activeTarget?.language === 'other' && (
              <p className="mt-2 flex items-center gap-1.5 text-[0.75rem] text-amber-400">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                Dynamic Docker verification supports Node.js/TS and Python only. This target is
                reported as <code className="font-mono">UNSUPPORTED_RUNTIME</code> without running Recon.
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-[0.75rem] font-medium text-zinc-400">
                Audit Scope
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setAuditScope('full_service')}
                  className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    auditScope === 'full_service'
                      ? 'border-zinc-400 bg-zinc-900 text-zinc-100'
                      : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Full Service (TT-77)
                </button>
                <button
                  type="button"
                  onClick={() => setAuditScope('diff_scoped')}
                  className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                    auditScope === 'diff_scoped'
                      ? 'border-zinc-400 bg-zinc-900 text-zinc-100'
                      : 'border-zinc-800 bg-[#09090b] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  PR / Diff Scope
                </button>
              </div>
            </div>

            {auditScope === 'diff_scoped' && (
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-[0.75rem] font-medium text-zinc-400">
                  <GitBranch className="h-3 w-3" /> Base Ref
                </label>
                <input
                  type="text"
                  value={baseRef}
                  onChange={(e) => setBaseRef(e.target.value)}
                  placeholder="main"
                  className={INPUT_CLASS}
                />
              </div>
            )}
          </div>

          {auditError && <InlineAlert tone="danger">{auditError}</InlineAlert>}

          <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submittingAudit || !selectedTargetId}>
              {submittingAudit ? 'Starting Audit…' : 'Launch Security Audit'}
            </Button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleRegisterTarget} className="space-y-4">
          <InlineAlert tone="info" title="On-Disk Manifest Trust Boundary">
            For sandbox security, AntFlow loads runtime commands (<code className="font-mono text-zinc-200">startCommand</code>,{' '}
            <code className="font-mono text-zinc-200">testCommand</code>,{' '}
            <code className="font-mono text-zinc-200">.env.sandbox</code>) strictly from the vetted on-disk{' '}
            <code className="font-mono text-zinc-200">antflow.target.json</code> manifest rather than arbitrary form input.
          </InlineAlert>

          {availableManifests.length > 0 && (
            <div>
              <label className="mb-2 block text-[0.75rem] font-medium text-zinc-400">
                Available Target Manifests
              </label>
              <div className="grid gap-2 sm:grid-cols-2">
                {availableManifests.map((manifest) => {
                  const selected =
                    !manifest.alreadyRegistered && manifest.targetId === trimmedRegTargetId;
                  return (
                    <button
                      key={manifest.targetId}
                      type="button"
                      disabled={manifest.alreadyRegistered}
                      onClick={() => handleSelectManifest(manifest)}
                      className={`rounded-md border p-2.5 text-left transition-colors ${
                        manifest.alreadyRegistered
                          ? 'cursor-not-allowed border-zinc-800/70 bg-[#09090b]/60 text-zinc-500 opacity-70'
                          : selected
                            ? 'border-zinc-400 bg-zinc-900 text-zinc-100'
                            : 'border-zinc-800 bg-[#09090b] text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium">{manifest.displayName}</span>
                        {manifest.alreadyRegistered ? (
                          <span className="shrink-0 rounded border border-zinc-700 bg-[#17171b] px-1.5 py-0.5 font-mono text-[0.625rem] uppercase text-zinc-400">
                            Registered
                          </span>
                        ) : (
                          <span className="shrink-0 font-mono text-[0.6875rem] uppercase text-zinc-500">
                            {manifest.language}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate font-mono text-[0.6875rem] text-zinc-500">
                        {manifest.targetId} · {manifest.baseBranch}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                Target ID (on-disk manifest slug) *
              </label>
              <input
                required
                value={regTargetId}
                onChange={(e) => handleTargetIdInputChange(e.target.value)}
                placeholder="finledger-pay"
                className={`${INPUT_CLASS} font-mono`}
              />
            </div>
            <div>
              <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
                GitHub Repository (owner/repo, optional override)
              </label>
              <input
                value={selectedManifest?.githubRepo ?? regGithubRepo}
                onChange={(e) => setRegGithubRepo(e.target.value)}
                disabled={manifestDeclaresGithubRepo}
                placeholder="owner/repo"
                className={`${INPUT_CLASS} font-mono`}
              />
              {manifestDeclaresGithubRepo && (
                <p className="mt-1 text-[0.6875rem] text-zinc-500">
                  Declared by <code className="font-mono">antflow.target.json</code>; cannot be overridden.
                </p>
              )}
            </div>
          </div>

          {selectedManifest && (
            <div className="space-y-2.5 rounded-md border border-zinc-800 bg-[#09090b] p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-2">
                <span className="font-medium text-zinc-200">
                  Manifest Preview — {selectedManifest.displayName}
                </span>
                <span className="rounded border border-zinc-800 bg-[#17171b] px-1.5 py-0.5 font-mono text-[0.6875rem] uppercase text-zinc-400">
                  {selectedManifest.language}
                </span>
              </div>
              <dl className="grid gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-[0.6875rem] text-zinc-500">Repo Ref</dt>
                  <dd className="truncate font-mono text-[0.75rem] text-zinc-300" title={selectedManifest.repoRef}>
                    {selectedManifest.repoRef}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[0.6875rem] text-zinc-500">Base Branch</dt>
                  <dd className="truncate font-mono text-[0.75rem] text-zinc-300">
                    {selectedManifest.baseBranch}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[0.6875rem] text-zinc-500">Start Command</dt>
                  <dd className="truncate font-mono text-[0.75rem] text-zinc-300" title={selectedManifest.startCommand}>
                    {selectedManifest.startCommand}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-[0.6875rem] text-zinc-500">Test Command</dt>
                  <dd className="truncate font-mono text-[0.75rem] text-zinc-300" title={selectedManifest.testCommand}>
                    {selectedManifest.testCommand}
                  </dd>
                </div>
              </dl>
              {selectedManifest.defaultSkillPacks.length > 0 && (
                <div>
                  <div className="mb-1 text-[0.6875rem] text-zinc-500">Default Skill Packs</div>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedManifest.defaultSkillPacks.map((pack) => (
                      <span
                        key={pack}
                        className="rounded border border-zinc-800 bg-[#17171b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
                      >
                        {pack}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {registerError && <InlineAlert tone="danger">{registerError}</InlineAlert>}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                window.dispatchEvent(new CustomEvent('antflow:open-repo-onboarding'));
              }}
              className="text-xs text-zinc-400 underline underline-offset-2 transition-colors hover:text-zinc-200"
            >
              Clone Git repo or init new manifest…
            </button>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submittingTarget || !trimmedRegTargetId || isTargetAlreadyRegistered}
              >
                {submittingTarget
                  ? 'Registering…'
                  : isTargetAlreadyRegistered
                    ? 'Already Registered'
                    : 'Register Target'}
              </Button>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}
