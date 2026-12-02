import { AdvisoryDetails } from '@/features/watchdog/explorer/AdvisoryDetails';
import { LEVEL_BADGE_CLASS } from '@/features/watchdog/model/advisoryExplorer';
import type { AdvisoryRecordSummary } from '@/shared/api/incidentsApi';
import {
  getEffectiveSystemImpact,
  getScopedAssessments
} from '@/shared/api/incidentsApi';
import {
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface AdvisoryRowsProps {
  visibleAdvisories: AdvisoryRecordSummary[];
  expandedAdvisoryId: string | null;
  selectedTargetId: string;
  setExpandedAdvisoryId: Dispatch<SetStateAction<string | null>>;
  onOpenIncident: (incidentId: string) => void;
}

export function AdvisoryRows({
  visibleAdvisories,
  expandedAdvisoryId,
  selectedTargetId,
  setExpandedAdvisoryId,
  onOpenIncident,
}: AdvisoryRowsProps) {
  return (
    <>
      {visibleAdvisories.map((adv) => {
        const isExpanded = expandedAdvisoryId === adv.advisoryId;
        const effectiveImpact = getEffectiveSystemImpact(adv, selectedTargetId);
        const scopedAssessments = getScopedAssessments(adv, selectedTargetId).sort(
          (a, b) => b.systemImpactScore - a.systemImpactScore,
        );
        const fixedVersionsText =
          adv.fixedVersions && adv.fixedVersions.length > 0
            ? adv.fixedVersions.join(', ')
            : 'No fixed version listed';

        return (
          <div
            key={adv.id}
            data-testid={`advisory-row-${adv.advisoryId}`}
            className="py-3 first:pt-1 last:pb-1"
          >
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={() =>
                setExpandedAdvisoryId(isExpanded ? null : adv.advisoryId)
              }
              className="af-row-capsule flex w-full items-start justify-between gap-3 p-2.5 text-left"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  )}
                  <span className="font-mono font-semibold text-zinc-100">
                    {adv.advisoryId}
                  </span>
                  <span className="truncate font-mono text-[0.72rem] text-zinc-400">
                    {adv.ecosystem}/{adv.packageName}
                  </span>
                </div>

                {adv.summary && (
                  <p className="line-clamp-1 pl-5 text-[0.75rem] text-zinc-400">
                    {adv.summary}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pl-5 pt-0.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium ${LEVEL_BADGE_CLASS[adv.severity]}`}
                  >
                    CVE: {adv.severity}
                    {typeof adv.cvss === 'number' ? ` (${adv.cvss.toFixed(1)})` : ''}
                  </span>

                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium ${effectiveImpact.level
                      ? LEVEL_BADGE_CLASS[effectiveImpact.level]
                      : 'border-[var(--border-input)] bg-[#18181f] text-zinc-400'
                      }`}
                  >
                    System Impact: {effectiveImpact.level ?? 'Pending'}
                    {typeof effectiveImpact.score === 'number'
                      ? ` (${effectiveImpact.score})`
                      : ''}
                  </span>

                  {scopedAssessments.length > 0 && (
                    <span className="font-mono text-[0.6875rem] text-zinc-400">
                      · {scopedAssessments.length} target(s)
                    </span>
                  )}
                </div>
              </div>
            </button>

            {isExpanded && (
              <AdvisoryDetails
                adv={adv}
                scopedAssessments={scopedAssessments}
                onOpenIncident={onOpenIncident}
                fixedVersionsText={fixedVersionsText}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
