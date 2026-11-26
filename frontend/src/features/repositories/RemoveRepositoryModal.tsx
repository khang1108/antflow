import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Trash2 } from 'lucide-react';
import {
  securityApi,
  type RegisteredTargetDto,
  type TargetDeboardCheckDto,
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { Modal } from '@/shared/ui/Modal';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import {
  dispatchTargetsUpdated,
  formatDeboardBlockers,
  formatTargetSourceLabel,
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
  const targets = useWorkforceStore((s) => s.security.targets);
  const skillPacks = useWorkforceStore((s) => s.security.skillPacks);
  const setSecurityTargets = useWorkforceStore((s) => s.setSecurityTargets);
  const showToast = useWorkforceStore((s) => s.showToast);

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
        if (!cancelled) setCheck(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setCheckError(
            err instanceof Error ? err.message : 'Failed to inspect target removal preconditions.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCheck(false);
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
    if (!canDelete) return;

    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await securityApi.deleteTarget(target.targetId);
      const nextTargets = targets.filter((t) => t.targetId !== res.deletedTargetId);
      setSecurityTargets(nextTargets, skillPacks);
      dispatchTargetsUpdated('deleted', res.deletedTargetId);
      showToast(
        `Removed "${target.displayName}" (${res.policiesRevoked} ${
          res.policiesRevoked === 1 ? 'policy' : 'policies'
        } revoked).`,
      );
      onDeleted?.(res.deletedTargetId);
      onClose();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : `Failed to remove '${target.targetId}'.`,
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleConfirmDelete(e)} className="space-y-4">
      {loadingCheck ? (
        <div className="rounded-lg border border-zinc-800 bg-[#09090b] px-4 py-6 text-center text-xs text-zinc-500">
          Checking active rollouts, containment rules, audits, and incidents…
        </div>
      ) : checkError ? (
        <InlineAlert tone="danger">{checkError}</InlineAlert>
      ) : check && !check.removable ? (
        <div className="space-y-3">
          <InlineAlert tone="danger" title="Repository cannot be removed right now">
            Resolve active workflows below before deboarding{' '}
            <code className="font-mono text-zinc-200">{target.targetId}</code>.
          </InlineAlert>
          <div className="space-y-1.5 rounded-lg border border-rose-500/25 bg-[#09090b] p-3">
            {blockers.map((blocker) => (
              <div
                key={blocker.key}
                className="flex items-center justify-between text-xs text-rose-300"
              >
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  {blocker.label}
                </span>
                <span className="font-mono font-semibold tabular-nums">{blocker.count}</span>
              </div>
            ))}
          </div>
        </div>
      ) : check ? (
        <div className="space-y-3.5">
          <InlineAlert tone="warning" title="Deboarding impact">
            Removing <code className="font-mono text-zinc-100">{target.targetId}</code> deprovisions
            its 3D department and removes it from future security scans.
          </InlineAlert>

          <div className="space-y-2 rounded-lg border border-zinc-800 bg-[#09090b] p-3.5 text-xs">
            <div className="flex items-center justify-between text-zinc-400">
              <span>Target Source</span>
              <span className="font-mono text-zinc-200">
                {formatTargetSourceLabel(check.source)}
              </span>
            </div>
            <div className="flex items-center justify-between text-zinc-400">
              <span>Active Policies to Revoke</span>
              <span className="font-mono font-semibold text-amber-300 tabular-nums">
                {check.impact.activePoliciesToRevoke}
              </span>
            </div>
            <div className="flex items-center justify-between text-zinc-400">
              <span>Historical Incidents Preserved</span>
              <span className="font-mono text-zinc-200 tabular-nums">
                {check.impact.historicalIncidentsPreserved}
              </span>
            </div>
            <div className="border-t border-zinc-800/80 pt-2 text-[0.75rem] text-zinc-400">
              {check.impact.willDeleteManagedWorkspace
                ? 'Managed cloned workspace directory will be deleted from disk.'
                : 'Fixture / external target files on disk will be preserved.'}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-[0.75rem] text-zinc-400">
              Type <code className="font-mono font-semibold text-zinc-200">{target.targetId}</code>{' '}
              to confirm removal
            </label>
            <input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={target.targetId}
              autoComplete="off"
              className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
            />
          </div>
        </div>
      ) : null}

      {deleteError && <InlineAlert tone="danger">{deleteError}</InlineAlert>}

      <div className="flex justify-end gap-2 border-t border-zinc-800/80 pt-3">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="danger-solid" disabled={!canDelete}>
          <Trash2 className="h-3.5 w-3.5" />
          {deleting ? 'Removing…' : 'Remove Repository'}
        </Button>
      </div>
    </form>
  );
}

export function RemoveRepositoryModal({
  open,
  target,
  onClose,
  onDeleted,
}: RemoveRepositoryModalProps) {
  if (!target) return null;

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

  if (typeof document === 'undefined') {
    return modal;
  }

  return createPortal(modal, document.body);
}
