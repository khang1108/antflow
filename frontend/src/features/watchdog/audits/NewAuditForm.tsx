import {
  formatTargetStackSummary
} from '@/features/repositories/repositories.utils';
import { AuditScopeFields } from '@/features/watchdog/audits/AuditScopeFields';
import {
  type AuditScope,
  type RegisteredTargetDto
} from '@/shared/api/securityApi';
import type { SystemDto } from '@/shared/api/systemsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { ShieldAlert } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';

interface NewAuditFormProps {
  handleStartAudit: (e: FormEvent) => Promise<void>;
  targets: RegisteredTargetDto[];
  isOrgAdmin: boolean;
  handleOpenOnboardWizard: () => void;
  selectedTargetId: string;
  handleSelectTarget: (target: RegisteredTargetDto) => void;
  activeSystem: SystemDto | null;
  activeTarget: RegisteredTargetDto | undefined;
  setAuditScope: Dispatch<SetStateAction<AuditScope>>;
  auditScope: AuditScope;
  baseRef: string;
  setBaseRef: Dispatch<SetStateAction<string>>;
  INPUT_CLASS: "af-capsule-input w-full";
  auditError: string | null;
  onClose: () => void;
  submittingAudit: boolean;
}

export function NewAuditForm({
  handleStartAudit,
  targets,
  isOrgAdmin,
  handleOpenOnboardWizard,
  selectedTargetId,
  handleSelectTarget,
  activeSystem,
  activeTarget,
  setAuditScope,
  auditScope,
  baseRef,
  setBaseRef,
  INPUT_CLASS,
  auditError,
  onClose,
  submittingAudit,
}: NewAuditFormProps) {
  return (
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
                  className={`rounded-2xl border p-3 text-left transition-colors ${selected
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

      <AuditScopeFields
        setAuditScope={setAuditScope}
        auditScope={auditScope}
        baseRef={baseRef}
        setBaseRef={setBaseRef}
        INPUT_CLASS={INPUT_CLASS}
      />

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
  );
}
