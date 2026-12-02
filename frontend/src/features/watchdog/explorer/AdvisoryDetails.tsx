import { AdvisoryAssessment } from '@/features/watchdog/explorer/AdvisoryAssessment';
import type { AdvisoryRecordSummary, AdvisoryAssessment as AdvisoryTargetAssessment } from '@/shared/api/incidentsApi';

interface AdvisoryDetailsProps {
  adv: AdvisoryRecordSummary;
  scopedAssessments: AdvisoryTargetAssessment[];
  onOpenIncident: (incidentId: string) => void;
  fixedVersionsText: string;
}

export function AdvisoryDetails({
  adv,
  scopedAssessments,
  onOpenIncident,
  fixedVersionsText,
}: AdvisoryDetailsProps) {
  return (
    <div
      data-testid={`advisory-detail-${adv.advisoryId}`}
      className="mt-2 ml-4 space-y-2.5 border-l border-dashed border-[#2c2c35] pl-4"
    >
      {adv.aliases && adv.aliases.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[0.6875rem] text-zinc-400">
          <span>Aliases:</span>
          {adv.aliases.map((alias) => (
            <span
              key={alias}
              className="rounded-full border border-[var(--border-input)] bg-[#16161c] px-2 py-0.5 text-zinc-300"
            >
              {alias}
            </span>
          ))}
        </div>
      )}

      {scopedAssessments.length === 0 ? (
        <div className="af-subcard px-3.5 py-2.5 text-[0.75rem] text-zinc-400">
          No contextual target assessments recorded yet. Run Poll OSV or 1-Click
          Lookup to evaluate target lockfiles and code graphs.
        </div>
      ) : (
        <div className="space-y-2">
          {scopedAssessments.map((assessment) => (
            <AdvisoryAssessment
              key={`${adv.advisoryId}:${assessment.targetId}:${assessment.packageName}`}
              assessment={assessment}
              onOpenIncident={onOpenIncident}
              fixedVersionsText={fixedVersionsText}
            />
          ))}
        </div>
      )}
    </div>
  );
}
