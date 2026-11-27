import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { GitBranch, PlusCircle, ShieldAlert } from 'lucide-react';
import { Modal } from '@/shared/ui/Modal';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  securityApi,
  type AuditScope,
  type ListTargetsResponseDto,
  type RegisteredTargetDto,
} from '@/shared/api/securityApi';
import { openRepoOnboardingModal } from '@/features/repositories/repositories.utils';
import { useWorkforceStore } from '../../store/useWorkforceStore';

interface NewSecurityAuditModalProps {
  open: boolean;
  onClose: () => void;
  onAuditCreated?: (auditRunId: string) => void;
}

const INPUT_CLASS =
  'h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600 disabled:cursor-not-allowed disabled:opacity-60';

export function NewSecurityAuditModal({
  open,
  onClose,
  onAuditCreated,
}: NewSecurityAuditModalProps) {
  const { security, setSecurityTargets, showToast } = useWorkforceStore();

  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [auditScope, setAuditScope] = useState<AuditScope>('full_service');
  const [baseRef, setBaseRef] = useState('main');
  const [submittingAudit, setSubmittingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const targets = security.targets;

  const applyTargetsResponse = useCallback(
    (res: ListTargetsResponseDto) => {
      setLoadError(null);
      setSecurityTargets(res.targets, res.skillPacks);
      if (res.targets.length > 0) {
        setSelectedTargetId((prev) => {
          const existing = res.targets.find((t) => t.targetId === prev);
          if (existing) return prev;
          return res.targets[0]!.targetId;
        });
      }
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

  function handleSelectTarget(target: RegisteredTargetDto) {
    setSelectedTargetId(target.targetId);
    setBaseRef(target.baseBranch || 'main');
  }

  function handleOpenOnboardWizard() {
    onClose();
    openRepoOnboardingModal();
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

  return (
    <Modal open={open} onClose={onClose} title="Launch Security Audit" maxWidthClassName="max-w-2xl">
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <p className="text-xs text-zinc-400">
          Select an onboarded repository to launch Recon threat modeling and hypothesis generation.
        </p>
        <Button type="button" variant="secondary" size="xs" onClick={handleOpenOnboardWizard}>
          <PlusCircle className="h-3.5 w-3.5" />
          Add Repository
        </Button>
      </div>

      {loadError && (
        <div className="mb-4">
          <InlineAlert tone="danger">Could not load targets: {loadError}</InlineAlert>
        </div>
      )}

      <form onSubmit={(e) => void handleStartAudit(e)} className="space-y-4">
        <div>
          <label className="mb-2 block text-[0.75rem] font-medium text-zinc-400">
            Target Repository
          </label>
          {targets.length === 0 ? (
            <div className="rounded-md border border-dashed border-zinc-800 bg-[#09090b] p-4 text-xs text-zinc-400">
              No repositories are onboarded yet. Click{' '}
              <button
                type="button"
                onClick={handleOpenOnboardWizard}
                className="font-medium text-zinc-200 underline underline-offset-2 hover:text-white"
              >
                Add Repository
              </button>{' '}
              to connect a Git HTTPS repository with a CI/CD pipeline YAML.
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
                  </button>
                );
              })}
            </div>
          )}
          {activeTarget?.language === 'other' && (
            <p className="mt-2 flex items-center gap-1.5 text-[0.75rem] text-amber-400">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              Dynamic Docker verification supports Node.js/TS and Python only. This target is
              reported as <code className="font-mono">UNSUPPORTED_RUNTIME</code> without running
              Recon.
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
    </Modal>
  );
}
