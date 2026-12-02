import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  type AuditScheduleMode,
  type RuntimeStatusDto
} from '@/shared/api/securityApi';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  Clock
} from 'lucide-react';

interface ScheduledAuditsProps {
  runtimeStatus: RuntimeStatusDto | null;
  targets: SecurityTargetSummary[];
  schedules: Record<string, AuditScheduleMode>;
  isOrgAdmin: boolean;
  savingScheduleFor: string | null;
  handleScheduleChange: (targetId: string, nextMode: AuditScheduleMode) => Promise<void>;
  scheduleError: string | null;
}

export function ScheduledAudits({
  runtimeStatus,
  targets,
  schedules,
  isOrgAdmin,
  savingScheduleFor,
  handleScheduleChange,
  scheduleError,
}: ScheduledAuditsProps) {
  return (
    <section data-testid="signal-automation-panel" className="af-island space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <div className="flex items-center gap-2">
          <Clock className="h-3.5 w-3.5 text-zinc-400" />
          <h2 className="text-xs font-semibold text-zinc-100">Scheduled Code Audits (Flow B)</h2>
        </div>
        <span className="font-mono text-[0.6875rem] text-zinc-400">
          Runs at 0{runtimeStatus?.auditScheduler.scheduledHour ?? 2}:00 server time
        </span>
      </div>
      {targets.length === 0 ? (
        <p className="text-xs text-zinc-400">No registered targets configured yet.</p>
      ) : (
        <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
          {targets.map((target) => {
            const mode = schedules[target.targetId] ?? 'off';
            return (
              <div
                key={target.targetId}
                className="flex items-center justify-between gap-3 py-2.5 text-xs"
              >
                <span className="truncate font-mono text-zinc-200">{target.targetId}</span>
                <select
                  aria-label={`Audit schedule for ${target.targetId}`}
                  value={mode}
                  disabled={!isOrgAdmin || savingScheduleFor === target.targetId}
                  onChange={(e) =>
                    void handleScheduleChange(
                      target.targetId,
                      e.target.value as AuditScheduleMode,
                    )
                  }
                  className="af-capsule-select h-7.5 font-mono text-[0.75rem]"
                >
                  <option value="off">off</option>
                  <option value="nightly_diff">nightly_diff</option>
                  <option value="weekly_full">weekly_full</option>
                </select>
              </div>
            );
          })}
        </div>
      )}
      {scheduleError && <InlineAlert tone="danger">{scheduleError}</InlineAlert>}
    </section>
  );
}
