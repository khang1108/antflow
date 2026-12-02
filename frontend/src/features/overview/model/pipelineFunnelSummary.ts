import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useAppStore';

export interface PipelineFunnelStageRow {
  key: keyof TelemetryDashboardResponse['pipelineFunnel']['stages'];
  label: string;
  caption: string;
  count: number;
  sharePct: number | null;
  barTone: 'zinc' | 'platinum' | 'amber' | 'emerald' | 'rose';
  targetRoute: AppRoute;
}

export interface PipelineSourceBadge {
  key: keyof TelemetryDashboardResponse['pipelineFunnel']['bySource'];
  label: string;
  count: number;
  sharePct: number | null;
}

export interface PipelineFunnelSummary {
  totalIntake: number;
  sources: PipelineSourceBadge[];
  stages: PipelineFunnelStageRow[];
}

export function buildPipelineFunnelSummary(
  funnel: TelemetryDashboardResponse['pipelineFunnel'],
): PipelineFunnelSummary {
  const total = funnel.stages.totalIntake;
  const pctOfTotal = (count: number): number | null => {
    if (total <= 0) return null;
    return Math.round((Math.max(0, count) / total) * 1000) / 10;
  };

  const sources: PipelineSourceBadge[] = [
    { key: 'cve', label: 'CVE Watchdog', count: funnel.bySource.cve, sharePct: pctOfTotal(funnel.bySource.cve) },
    { key: 'audit', label: 'Code Audits', count: funnel.bySource.audit, sharePct: pctOfTotal(funnel.bySource.audit) },
    { key: 'runtime', label: 'Runtime Signals', count: funnel.bySource.runtime, sharePct: pctOfTotal(funnel.bySource.runtime) },
  ];

  const stages: PipelineFunnelStageRow[] = [
    {
      key: 'totalIntake',
      label: 'Total intake',
      caption: 'All advisories, audits, and runtime anomalies received',
      count: funnel.stages.totalIntake,
      sharePct: total > 0 ? 100 : null,
      barTone: 'zinc',
      targetRoute: 'incidents',
    },
    {
      key: 'filteredNoise',
      label: 'Filtered as noise / safe',
      caption: 'Not affected, unreachable, or disproved decoy',
      count: funnel.stages.filteredNoise,
      sharePct: pctOfTotal(funnel.stages.filteredNoise),
      barTone: 'zinc',
      targetRoute: 'incidents',
    },
    {
      key: 'activeInvestigation',
      label: 'Active investigation',
      caption: 'Triaging or verifying exploitability in Docker sandbox',
      count: funnel.stages.activeInvestigation,
      sharePct: pctOfTotal(funnel.stages.activeInvestigation),
      barTone: 'platinum',
      targetRoute: 'incidents',
    },
    {
      key: 'containedOrCanary',
      label: 'Contained or staging canary',
      caption: 'Protected by Shield Gateway or testing patch canary',
      count: funnel.stages.containedOrCanary,
      sharePct: pctOfTotal(funnel.stages.containedOrCanary),
      barTone: 'amber',
      targetRoute: 'incidents',
    },
    {
      key: 'awaitingHumanOrPrOpen',
      label: 'Awaiting human / PR open',
      caption: 'Waiting for action-bound approval or human merge',
      count: funnel.stages.awaitingHumanOrPrOpen,
      sharePct: pctOfTotal(funnel.stages.awaitingHumanOrPrOpen),
      barTone: 'amber',
      targetRoute: 'approvals',
    },
    {
      key: 'resolved',
      label: 'Resolved',
      caption: 'Human-merged fix or closed safely',
      count: funnel.stages.resolved,
      sharePct: pctOfTotal(funnel.stages.resolved),
      barTone: 'emerald',
      targetRoute: 'incidents',
    },
    {
      key: 'inconclusive',
      label: 'Inconclusive',
      caption: 'Investigation ended with insufficient evidence',
      count: funnel.stages.inconclusive,
      sharePct: pctOfTotal(funnel.stages.inconclusive),
      barTone: 'amber',
      targetRoute: 'incidents',
    },
    {
      key: 'escalatedOrFailed',
      label: 'Escalated or failed',
      caption: 'Needs manual engineering review',
      count: funnel.stages.escalatedOrFailed,
      sharePct: pctOfTotal(funnel.stages.escalatedOrFailed),
      barTone: 'rose',
      targetRoute: 'incidents',
    },
  ];

  return { totalIntake: total, sources, stages };
}
