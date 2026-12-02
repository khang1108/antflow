import type { DeboardBlockerItem } from '@/features/repositories/model/repositoryLabels';
import {
  formatTargetSourceLabel
} from '@/features/repositories/repositories.utils';
import {
  type RegisteredTargetDto,
  type TargetDeboardCheckDto
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { AlertTriangle, Trash2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';

interface RemoveRepositoryFormProps {
  handleConfirmDelete: (e: FormEvent) => Promise<void>;
  loadingCheck: boolean;
  checkError: string | null;
  check: TargetDeboardCheckDto | null;
  target: RegisteredTargetDto;
  blockers: DeboardBlockerItem[];
  confirmText: string;
  setConfirmText: Dispatch<SetStateAction<string>>;
  deleteError: string | null;
  onClose: () => void;
  canDelete: boolean;
  deleting: boolean;
}

export function RemoveRepositoryForm({
  handleConfirmDelete,
  loadingCheck,
  checkError,
  check,
  target,
  blockers,
  confirmText,
  setConfirmText,
  deleteError,
  onClose,
  canDelete,
  deleting,
}: RemoveRepositoryFormProps) {
  return (
    <form onSubmit={(e) => void handleConfirmDelete(e)} className="space-y-4">
      {loadingCheck ? (
        <div className="af-subcard px-4 py-6 text-center text-xs text-zinc-400">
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
          <div className="space-y-1.5 rounded-2xl border border-rose-500/25 bg-rose-500/[0.045] p-3.5">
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
            its 3D Service Pod and removes it from future security scans.
          </InlineAlert>

          <div className="af-subcard space-y-2 p-4 text-xs">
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
            <div className="border-t border-dashed border-[var(--border-subtle-strong)] pt-2 text-[0.75rem] text-zinc-400">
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
              className="af-capsule-input w-full font-mono"
            />
          </div>
        </div>
      ) : null}

      {deleteError && <InlineAlert tone="danger">{deleteError}</InlineAlert>}

      <div className="flex justify-end gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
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
