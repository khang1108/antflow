import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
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
import {
  formatTargetStackSummary,
  openRepoOnboardingModal,
} from '@/features/repositories/repositories.utils';
import { useWorkforceStore } from '../../store/useWorkforceStore';
import { systemOf, useSystems } from '../repositories/useSystems';

interface NewSecurityAuditModalProps {
  open: boolean;
  onClose: () => void;
  onAuditCreated?: (auditRunId: string) => void;
}

const INPUT_CLASS = 'af-capsule-input w-full';

export function NewSecurityAuditModal({
  open,
  onClose,
  onAuditCreated,
}: NewSecurityAuditModalProps) {
  const { authSession, security, setSecurityTargets, showToast } = useWorkforceStore();
  const isOrgAdmin = (authSession?.principal.roles ?? []).includes('org_admin');

  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedTargetId, setSelectedTargetId] = useState('');
  const [auditScope, setAuditScope] = useState<AuditScope>('full_service');
  const [baseRef, setBaseRef] = useState('main');
  const [submittingAudit, setSubmittingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  const selectedTargetIdRef = useRef(selectedTargetId);
  useEffect(() => {
    selectedTargetIdRef.current = selectedTargetId;
  }, [selectedTargetId]);

  const targets = security.targets;

  const applyTargetsResponse = useCallback(
    (res: ListTargetsResponseDto) => {
      setLoadError(null);
      setSecurityTargets(res.targets, res.skillPacks);
      const first = res.targets[0];
      if (first && !res.targets.some((t) => t.targetId === selectedTargetIdRef.current)) {
        setSelectedTargetId(first.targetId);
        setBaseRef(first.baseBranch || 'main');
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
  // Design §14.6: an audit attacks the whole system the chosen repository belongs to; it is the entry.
  const systems = useSystems();
  const activeSystem = selectedTargetId ? systemOf(systems.data, selectedTargetId) : null;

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
          ? `${activeTarget?.displayName ?? selectedTargetId}: Graphify + Threat Model still run; sandbox PoC reports UNSUPPORTED_RUNTIME`
          : `Audit started for ${activeTarget?.displayName ?? selectedTargetId}`,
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
    <Modal
      open={open}
      onClose={onClose}
      title="Launch Security Audit"
      maxWidthClassName="max-w-[46rem]"
    >
      <div className="mb-4 flex items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <p className="text-xs text-zinc-400">
          Select an onboarded repository to start an isolated security investigation.
        </p>
        <Button
          type="button"
          variant="secondary"
          size="xs"
          disabled={!isOrgAdmin}
          title={isOrgAdmin ? undefined : 'org_admin required'}
          onClick={handleOpenOnboardWizard}
        >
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
            <div className="af-subcard border-dashed p-4 text-xs text-zinc-400">
              No repositories are onboarded yet. Click{' '}
              <button
                type="button"
                disabled={!isOrgAdmin}
                onClick={handleOpenOnboardWizard}
                className="font-medium text-zinc-200 underline underline-offset-2 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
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
                    className={`rounded-2xl border p-3 text-left transition-colors ${
                      selected
                        ? 'border-emerald-400/50 bg-emerald-400/[0.045] text-zinc-100'
                        : 'border-[var(--border-subtle-strong)] bg-[#16161c] text-zinc-300 hover:border-zinc-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-medium">{target.displayName}</span>
                      <span className="font-mono text-[0.6875rem] text-zinc-400">
                        {formatTargetStackSummary(target.language, target.ecosystems)}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[0.6875rem] text-zinc-400">
                      {target.repoRef}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
          {activeSystem && (
            <p className="mt-2 text-[0.6875rem] text-zinc-500" data-testid="audit-system-scope">
              {activeSystem.members.length > 1
                ? `Audits system ${activeSystem.systemId}: ${activeSystem.members.map((m) => m.displayName).join(', ')} (entry: ${activeTarget?.displayName ?? selectedTargetId}).`
                : 'This repository is a system of one.'}
              {activeSystem.error && <span className="text-amber-300/80"> {activeSystem.error}</span>}
            </p>
          )}
          {activeTarget?.language === 'other' && (
            <p className="mt-2 flex items-center gap-1.5 text-[0.75rem] text-amber-400">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              Dynamic Docker verification supports Node.js/TS and Python only; Graphify + Threat
              Model still run; sandbox PoC reports <code className="font-mono">UNSUPPORTED_RUNTIME</code>.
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
                className={`h-9 rounded-full border px-3 text-xs font-medium transition-colors ${
                  auditScope === 'full_service'
                    ? 'border-zinc-200 bg-zinc-100 font-semibold text-zinc-950'
                    : 'border-[var(--border-input)] bg-[#17171d] text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Full Service (TT-77)
              </button>
              <button
                type="button"
                onClick={() => setAuditScope('diff_scoped')}
                className={`h-9 rounded-full border px-3 text-xs font-medium transition-colors ${
                  auditScope === 'diff_scoped'
                    ? 'border-zinc-200 bg-zinc-100 font-semibold text-zinc-950'
                    : 'border-[var(--border-input)] bg-[#17171d] text-zinc-400 hover:text-zinc-200'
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

        <div className="flex justify-end gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!isOrgAdmin || submittingAudit || !selectedTargetId}
            title={isOrgAdmin ? undefined : 'org_admin required'}
          >
            {submittingAudit ? 'Starting Audit…' : 'Launch Security Audit'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
