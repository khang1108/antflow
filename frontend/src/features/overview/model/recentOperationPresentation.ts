import type { AgentTeamDto } from '@/shared/api/campaignsApi';
import type { TelemetryRecentOperation } from '@/shared/api/telemetryApi';
import type { SegmentedMeterTone } from '@/shared/ui/SegmentedMeter';
import { Activity, FileSearch, Radar } from 'lucide-react';

export const TEAM_PILL_CLASS: Record<AgentTeamDto, string> = {
  red: 'border-rose-400/25 bg-rose-400/10 text-rose-300',
  blue: 'border-sky-400/25 bg-sky-400/10 text-sky-300',
  arbiter: 'border-violet-400/25 bg-violet-400/10 text-violet-300',
  intel: 'border-teal-400/25 bg-teal-400/10 text-teal-300',
};

export function sourceBadgeMeta(source: TelemetryRecentOperation['source']) {
  switch (source) {
    case 'cve':
      return {
        label: 'CVE Watchdog',
        boxClass: 'border border-amber-400/25 bg-amber-400/10 text-amber-300',
        Icon: Radar,
      };
    case 'audit':
      return {
        label: 'Code Audit',
        boxClass: 'border border-[#2b2b34] bg-[#181820] text-zinc-200',
        Icon: FileSearch,
      };
    case 'runtime':
      return {
        label: 'Runtime Signal',
        boxClass: 'border border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
        Icon: Activity,
      };
  }
}

export function statusPillClass(status: string): string {
  switch (status) {
    case 'resolved':
    case 'verified':
    case 'passed':
    case 'completed':
      return 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300';
    case 'escalated':
    case 'failed':
    case 'rolled_back':
    case 'reverted':
    case 'aborted':
      return 'border-rose-400/25 bg-rose-400/10 text-rose-300';
    case 'contained_remediating':
    case 'pr_opened':
    case 'awaiting_approval':
    case 'review':
      return 'border-amber-400/25 bg-amber-400/10 text-amber-300';
    case 'rolling_out':
    case 'exploiting':
    case 'triaging':
    case 'running':
      return 'border-sky-400/25 bg-sky-400/10 text-sky-300';
    default:
      return 'border-zinc-700/70 bg-zinc-800/70 text-zinc-300';
  }
}

export function progressMeterTone(status: string, progressPct: number): SegmentedMeterTone {
  if (
    progressPct >= 100 ||
    status === 'resolved' ||
    status === 'verified' ||
    status === 'passed' ||
    status === 'completed'
  ) {
    return 'emerald';
  }
  if (
    status === 'escalated' ||
    status === 'failed' ||
    status === 'rolled_back' ||
    status === 'reverted' ||
    status === 'aborted'
  ) {
    return 'rose';
  }
  if (
    status === 'contained_remediating' ||
    status === 'pr_opened' ||
    status === 'awaiting_approval' ||
    status === 'review'
  ) {
    return 'amber';
  }
  return 'zinc';
}
