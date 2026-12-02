import {
  type AuditScope
} from '@/shared/api/securityApi';
import { GitBranch } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface AuditScopeFieldsProps {
  setAuditScope: Dispatch<SetStateAction<AuditScope>>;
  auditScope: AuditScope;
  baseRef: string;
  setBaseRef: Dispatch<SetStateAction<string>>;
  INPUT_CLASS: "af-capsule-input w-full";
}

export function AuditScopeFields({
  setAuditScope,
  auditScope,
  baseRef,
  setBaseRef,
  INPUT_CLASS,
}: AuditScopeFieldsProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className="mb-1.5 block text-[0.75rem] font-medium text-zinc-400">
          Audit Scope
        </label>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setAuditScope('full_service')}
            className={`h-9 rounded-full border px-3 text-xs font-medium transition-colors ${auditScope === 'full_service'
              ? 'border-zinc-200 bg-zinc-100 font-semibold text-zinc-950'
              : 'border-[var(--border-input)] bg-[#17171d] text-zinc-400 hover:text-zinc-200'
              }`}
          >
            Full Service (TT-77)
          </button>
          <button
            type="button"
            onClick={() => setAuditScope('diff_scoped')}
            className={`h-9 rounded-full border px-3 text-xs font-medium transition-colors ${auditScope === 'diff_scoped'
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
  );
}
