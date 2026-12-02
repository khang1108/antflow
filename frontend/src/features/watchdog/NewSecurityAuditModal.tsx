import {
  openRepoOnboardingModal
} from '@/features/repositories/repositories.utils';
import { NewAuditForm } from '@/features/watchdog/audits/NewAuditForm';
import {
  securityApi,
  type AuditScope,
  type ListTargetsResponseDto,
  type RegisteredTargetDto,
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { Modal } from '@/shared/ui/Modal';
import { PlusCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAppStore } from '../../store/useAppStore';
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
  const { authSession, security, setSecurityTargets, showToast } = useAppStore();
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
      if(first && !res.targets.some((t) => t.targetId === selectedTargetIdRef.current)) {
        setSelectedTargetId(first.targetId);
        setBaseRef(first.baseBranch || 'main');
      }
    },
    [setSecurityTargets],
  );

  useEffect(() => {
    if(!open) return;
    let cancelled = false;

    securityApi
      .listTargets()
      .then((res) => {
        if(cancelled) return;
        applyTargetsResponse(res);
      })
      .catch((err: unknown) => {
        if(cancelled) return;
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
    } catch(err) {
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

      <NewAuditForm
        handleStartAudit={handleStartAudit}
        targets={targets}
        isOrgAdmin={isOrgAdmin}
        handleOpenOnboardWizard={handleOpenOnboardWizard}
        selectedTargetId={selectedTargetId}
        handleSelectTarget={handleSelectTarget}
        activeSystem={activeSystem}
        activeTarget={activeTarget}
        setAuditScope={setAuditScope}
        auditScope={auditScope}
        baseRef={baseRef}
        setBaseRef={setBaseRef}
        INPUT_CLASS={INPUT_CLASS}
        auditError={auditError}
        onClose={onClose}
        submittingAudit={submittingAudit}
      />
    </Modal>
  );
}
