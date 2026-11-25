import type { TelemetryDashboardResponse, TelemetryWindow } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const clamped = Math.max(0, ms);
  if (clamped < 1000) return `${Math.round(clamped)}ms`;
  const totalSeconds = clamped / 1000;
  if (totalSeconds < 60) {
    return totalSeconds < 10 ? `${totalSeconds.toFixed(1)}s` : `${Math.round(totalSeconds)}s`;
  }
  const wholeSeconds = Math.round(totalSeconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const seconds = wholeSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  if (hours < 24) {
    return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function formatPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const clamped = Math.max(0, Math.min(100, value));
  if (Number.isInteger(clamped)) return `${clamped}%`;
  const fixed = clamped.toFixed(digits);
  return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`;
}

export function formatUsd(usd: number | null | undefined): string {
  if (usd === null || usd === undefined || !Number.isFinite(usd)) return '—';
  const clamped = Math.max(0, usd);
  if (clamped === 0) return '$0.00';
  if (clamped < 0.01) return `$${clamped.toFixed(4)}`;
  if (clamped < 10) return `$${clamped.toFixed(2)}`;
  if (clamped < 1000) return `$${clamped.toFixed(1)}`;
  return `$${Math.round(clamped).toLocaleString('en-US')}`;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    const m = value / 1_000_000;
    return `${m >= 10 ? Math.round(m) : m.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (abs >= 1_000) {
    const k = value / 1_000;
    return `${k >= 100 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(Math.round(value));
}

export function toPercentWidth(value: number, maxValue: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(maxValue) || maxValue <= 0 || value <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round((value / maxValue) * 100)));
}

export interface CountdownSummary {
  label: string;
  tone: 'emerald' | 'amber' | 'rose';
  expired: boolean;
}

export function formatCountdown(expiresAtIso: string, nowMs: number): CountdownSummary {
  const expiresMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresMs)) {
    return { label: 'Unknown expiry', tone: 'amber', expired: false };
  }
  const diffMs = expiresMs - nowMs;
  if (diffMs <= 0) {
    return { label: 'Expired', tone: 'rose', expired: true };
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 60) {
    return {
      label: `${Math.max(1, totalMinutes)}m left`,
      tone: 'amber',
      expired: false,
    };
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) {
    return {
      label: minutes > 0 ? `${hours}h ${minutes}m left` : `${hours}h left`,
      tone: hours < 4 ? 'amber' : 'emerald',
      expired: false,
    };
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return {
    label: remHours > 0 ? `${days}d ${remHours}h left` : `${days}d left`,
    tone: 'emerald',
    expired: false,
  };
}

export function formatBucketTime(iso: string, window: TelemetryWindow): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n: number) => String(n).padStart(2, '0');
  if (window === '15m' || window === '1h' || window === '24h') {
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  const month = d.toLocaleString('en-US', { month: 'short' });
  return window === '7d'
    ? `${month} ${d.getDate()} ${pad(d.getHours())}:00`
    : `${month} ${d.getDate()}`;
}

export function formatRelativeTime(iso: string, nowMs: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - t) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  return `${days}d ago`;
}

export interface PipelineFunnelStageRow {
  key: keyof TelemetryDashboardResponse['pipelineFunnel']['stages'];
  label: string;
  caption: string;
  count: number;
  sharePct: number | null;
  barTone: 'zinc' | 'sky' | 'amber' | 'emerald' | 'rose';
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
      barTone: 'sky',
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
