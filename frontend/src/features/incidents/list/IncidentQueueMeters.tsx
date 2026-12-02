import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import {
  Activity,
  FileSearch,
  Radar,
  Sparkles
} from 'lucide-react';

interface IncidentQueueMetersProps {
  summary: {
    totalRaw: number;
    cveCount: number;
    cvePct: number;
    auditCount: number;
    auditPct: number;
    runtimeCount: number;
    runtimePct: number;
    actionCount: number;
    highCritCount: number;
    resolvedCount: number;
    resolvedPct: number;
  };
}

export function IncidentQueueMeters({ summary }: IncidentQueueMetersProps) {
  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
      <div className="af-subcard p-3.5">
        <SegmentedMeter
          value={summary.cvePct}
          segments={20}
          tone="amber"
          icon={<Radar className="h-3.5 w-3.5 text-amber-400" />}
          label="CVE Advisories"
          valueLabel={summary.cveCount}
          caption="OSV watchdog intake"
        />
      </div>

      <div className="af-subcard p-3.5">
        <SegmentedMeter
          value={summary.auditPct}
          segments={20}
          tone="sky"
          icon={<FileSearch className="h-3.5 w-3.5 text-sky-400" />}
          label="Code Audits"
          valueLabel={summary.auditCount}
          caption="Recon hypotheses"
        />
      </div>

      <div className="af-subcard p-3.5">
        <SegmentedMeter
          value={summary.runtimePct}
          segments={20}
          tone="emerald"
          icon={<Activity className="h-3.5 w-3.5 text-emerald-400" />}
          label="Runtime Signals"
          valueLabel={summary.runtimeCount}
          caption="Shield anomaly triage"
        />
      </div>

      <div className="af-subcard p-3.5">
        <SegmentedMeter
          value={summary.resolvedPct}
          segments={20}
          tone="emerald"
          icon={<Sparkles className="h-3.5 w-3.5 text-emerald-400" />}
          label="Closed / Safe"
          valueLabel={summary.resolvedCount}
          caption="Resolved or disproved"
        />
      </div>
    </div>
  );
}
