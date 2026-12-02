import { RemoveRepositoryForm } from '@/features/repositories/components/RemoveRepositoryForm';
import {
  securityApi,
  type RegisteredTargetDto,
  type TargetDeboardCheckDto,
} from '@/shared/api/securityApi';
import { Modal } from '@/shared/ui/Modal';
import { useAppStore } from '@/store/useAppStore';
import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  dispatchTargetsUpdated,
  formatDeboardBlockers
} from './repositories.utils';

interface RemoveRepositoryModalProps {
  open: boolean;
  target: RegisteredTargetDto | null;
  onClose: () => void;
  onDeleted?: (targetId: string) => void;
}

interface RemoveRepositoryContentProps {
  target: RegisteredTargetDto;
  onClose: () => void;
  onDeleted?: (targetId: string) => void;
}

function RemoveRepositoryContent({
  target,
  onClose,
  onDeleted,
}: RemoveRepositoryContentProps) {
  const targets = useAppStore((s) => s.security.targets);
  const skillPacks = useAppStore((s) => s.security.skillPacks);
  const setSecurityTargets = useAppStore((s) => s.setSecurityTargets);
  const showToast = useAppStore((s) => s.showToast);

  const [check, setCheck] = useState<TargetDeboardCheckDto | null>(null);
  const [loadingCheck, setLoadingCheck] = useState(true);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void securityApi
      .checkTargetDeboard(target.targetId)
      .then((res) => {
        if(!cancelled) setCheck(res);
      })
      .catch((err: unknown) => {
        if(!cancelled) {
          setCheckError(
            err instanceof Error ? err.message : 'Failed to inspect target removal preconditions.',
          );
        }
      })
      .finally(() => {
        if(!cancelled) setLoadingCheck(false);
      });

    return () => {
      cancelled = true;
    };
  }, [target.targetId]);

  const blockers = check ? formatDeboardBlockers(check.blockers) : [];
  const canDelete = Boolean(
    check && check.removable && confirmText.trim() === target.targetId && !deleting,
  );

  async function handleConfirmDelete(e: FormEvent) {
    e.preventDefault();
    if(!canDelete) return;

    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await securityApi.deleteTarget(target.targetId);
      const nextTargets = targets.filter((t) => t.targetId !== res.deletedTargetId);
      setSecurityTargets(nextTargets, skillPacks);
      dispatchTargetsUpdated('deleted', res.deletedTargetId);
      showToast(
        `Removed "${target.displayName}" (${res.policiesRevoked} ${res.policiesRevoked === 1 ? 'policy' : 'policies'
        } revoked).`,
      );
      onDeleted?.(res.deletedTargetId);
      onClose();
    } catch(err) {
      setDeleteError(
        err instanceof Error ? err.message : `Failed to remove '${target.targetId}'.`,
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <RemoveRepositoryForm
      handleConfirmDelete={handleConfirmDelete}
      loadingCheck={loadingCheck}
      checkError={checkError}
      check={check}
      target={target}
      blockers={blockers}
      confirmText={confirmText}
      setConfirmText={setConfirmText}
      deleteError={deleteError}
      onClose={onClose}
      canDelete={canDelete}
      deleting={deleting}
    />
  );
}

export function RemoveRepositoryModal({
  open,
  target,
  onClose,
  onDeleted,
}: RemoveRepositoryModalProps) {
  if(!target) return null;

  const modal = (
    <Modal
      open={open}
      onClose={onClose}
      title={`Remove Repository · ${target.displayName}`}
      maxWidthClassName="max-w-[36rem]"
    >
      {open && (
        <RemoveRepositoryContent
          key={target.targetId}
          target={target}
          onClose={onClose}
          onDeleted={onDeleted}
        />
      )}
    </Modal>
  );

  if(typeof document === 'undefined') {
    return modal;
  }

  return createPortal(modal, document.body);
}
