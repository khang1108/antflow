import type { IncidentSource, IncidentStatus, IncidentSummary } from '@contracts/index';
import {
  Activity,
  FileSearch,
  Radar
} from 'lucide-react';

export const PAGE_SIZE = 10;

export const STATUS_OPTIONS: IncidentStatus[] = [
  'received',
  'triaging',
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'exploiting',
  'not_exploitable',
  'inconclusive',
  'contained_remediating',
  'rolling_out',
  'awaiting_approval',
  'pr_opened',
  'escalated',
  'resolved',
  'failed',
  'cancelled',
];

export const SOURCE_OPTIONS: IncidentSource[] = ['cve', 'audit', 'runtime'];

export const ACTION_NEEDED_STATUSES = new Set<IncidentStatus>([
  'inconclusive',
  'awaiting_approval',
  'escalated',
  'contained_remediating',
  'pr_opened',
]);

export const RESOLVED_STATUSES = new Set<IncidentStatus>([
  'resolved',
  'not_affected',
  'not_reachable',
  'not_exploitable',
]);

export function severityTextClass(severity: string | null | undefined): string {
  const s = (severity ?? '').toUpperCase();
  if (s === 'CRITICAL') return 'font-semibold text-rose-400';
  if (s === 'HIGH') return 'font-semibold text-amber-400';
  if (s === 'MEDIUM') return 'text-zinc-200';
  return 'text-zinc-400';
}

export function sourceIconMeta(source: IncidentSource) {
  if (source === 'cve') {
    return {
      label: 'CVE Watchdog',
      badgeClass: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
      Icon: Radar,
    };
  }
  if (source === 'audit') {
    return {
      label: 'Code Audit',
      badgeClass: 'border-[#2c2c36] bg-[#191922] text-zinc-200',
      Icon: FileSearch,
    };
  }
  return {
    label: 'Runtime Signal',
    badgeClass: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
    Icon: Activity,
  };
}

export function rowSelectedBorder(incident: IncidentSummary): string {
  const sev = (incident.severity ?? '').toUpperCase();
  if (incident.status === 'escalated' || incident.status === 'failed' || sev === 'CRITICAL') {
    return 'border-rose-400/45 bg-rose-400/[0.045]';
  }
  if (incident.status === 'awaiting_approval' || sev === 'HIGH') {
    return 'border-amber-400/40 bg-amber-400/[0.04]';
  }
  return 'border-emerald-400/40 bg-emerald-400/[0.045]';
}
