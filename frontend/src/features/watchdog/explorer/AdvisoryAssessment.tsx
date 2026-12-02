import { LEVEL_BADGE_CLASS, formatReachabilityTier } from '@/features/watchdog/model/advisoryExplorer';
import type { AdvisoryAssessment as AdvisoryTargetAssessment } from '@/shared/api/incidentsApi';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import {
  ArrowRight,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';

interface AdvisoryAssessmentProps {
  assessment: AdvisoryTargetAssessment;
  onOpenIncident: (incidentId: string) => void;
  fixedVersionsText: string;
}

export function AdvisoryAssessment({
  assessment,
  onOpenIncident,
  fixedVersionsText,
}: AdvisoryAssessmentProps) {
  return (
    <div
      className="af-subcard space-y-2 p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-semibold text-zinc-100">
            {assessment.targetId}
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 font-mono text-[0.65rem] ${assessment.dependencyScope === 'dev_only'
              ? 'border-zinc-700/70 bg-zinc-800/70 text-zinc-400'
              : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
              }`}
          >
            {assessment.dependencyScope === 'dev_only'
              ? 'dev_only'
              : 'prod'}
          </span>
          <StatusPill status={assessment.disposition} subtle />
          <span
            className={`rounded-full border px-2 py-0.5 font-mono text-[0.65rem] font-medium ${LEVEL_BADGE_CLASS[assessment.systemImpactLevel]}`}
          >
            {assessment.systemImpactLevel} ({assessment.systemImpactScore})
          </span>
        </div>

        {assessment.incidentId && (
          <Button
            variant="secondary"
            size="xs"
            onClick={() => onOpenIncident(assessment.incidentId!)}
          >
            Open Incident <ArrowRight className="h-3 w-3" />
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.7rem] text-zinc-300">
        <span>
          {assessment.packageName}:{' '}
          <span className="text-zinc-100">
            {assessment.resolvedVersion}
          </span>{' '}
          -&gt;{' '}
          <span className="text-emerald-300">{fixedVersionsText}</span>
        </span>
        <span className="text-zinc-400">
          Tier:{' '}
          <span className="text-zinc-200">
            {formatReachabilityTier(assessment.reachabilityTier)}
          </span>
        </span>
        <span
          className={`inline-flex items-center gap-1 ${assessment.hasAuthGuard
            ? 'text-emerald-300'
            : assessment.reachabilityTier === 'entrypoint_reachable'
              ? 'text-rose-300'
              : 'text-zinc-400'
            }`}
        >
          {assessment.hasAuthGuard ? (
            <>
              <ShieldCheck className="h-3 w-3" /> Auth Guarded
            </>
          ) : (
            <>
              <ShieldAlert className="h-3 w-3" /> No Auth Guard
            </>
          )}
        </span>
      </div>

      {assessment.matchedEntrypoints.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[0.68rem]">
          <span className="text-zinc-400">Entrypoints:</span>
          {assessment.matchedEntrypoints.map((ep) => (
            <span
              key={ep}
              className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 text-sky-300"
            >
              {ep}
            </span>
          ))}
        </div>
      )}

      {assessment.structuralSignals.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[0.68rem]">
          <span className="text-zinc-400">Signals:</span>
          {assessment.structuralSignals.map((signal) => (
            <span
              key={signal}
              className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2 py-0.5 text-zinc-300"
            >
              {signal}
            </span>
          ))}
        </div>
      )}

      {assessment.rationale && (
        <p className="text-[0.75rem] leading-relaxed text-zinc-300">
          {assessment.rationale}
        </p>
      )}
    </div>
  );
}
