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

export interface SplinePoint {
  x: number;
  y: number;
}

export function buildSmoothLinePath(points: SplinePoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;

  let d = `M ${points[0]!.x.toFixed(1)} ${points[0]!.y.toFixed(1)}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const dx = (curr.x - prev.x) * 0.42;
    d += ` C ${(prev.x + dx).toFixed(1)} ${prev.y.toFixed(1)}, ${(curr.x - dx).toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

export function buildSmoothAreaPath(points: SplinePoint[], baselineY: number): string {
  if (points.length === 0) return '';
  const line = buildSmoothLinePath(points);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
}

export interface SparklineGeometry {
  points: SplinePoint[];
  linePath: string;
  areaPath: string;
  endPoint: SplinePoint | null;
  hasSignal: boolean;
}

export function buildSparklineGeometry(
  values: readonly number[],
  width = 84,
  height = 36,
  pad = 4,
): SparklineGeometry {
  const finiteValues = values.filter((v) => Number.isFinite(v));
  const hasSignal = finiteValues.length >= 2 && finiteValues.some((v) => v > 0);
  if (!hasSignal) {
    const midY = Number((height * 0.62).toFixed(1));
    return {
      points: [
        { x: pad, y: midY },
        { x: width - pad, y: midY },
      ],
      linePath: `M ${pad.toFixed(1)} ${midY.toFixed(1)} L ${(width - pad).toFixed(1)} ${midY.toFixed(1)}`,
      areaPath: '',
      endPoint: null,
      hasSignal: false,
    };
  }

  const minVal = Math.min(...finiteValues);
  const maxVal = Math.max(...finiteValues);
  const range = maxVal - minVal;
  const innerW = Math.max(1, width - pad * 2);
  const innerH = Math.max(1, height - pad * 2);
  const stepX = finiteValues.length > 1 ? innerW / (finiteValues.length - 1) : innerW;

  const points: SplinePoint[] = finiteValues.map((val, idx) => {
    const ratio = range <= 0 ? 0.5 : (val - minVal) / range;
    return {
      x: pad + idx * stepX,
      y: pad + (1 - ratio) * innerH,
    };
  });

  return {
    points,
    linePath: buildSmoothLinePath(points),
    areaPath: buildSmoothAreaPath(points, height - 1),
    endPoint: points[points.length - 1] ?? null,
    hasSignal: true,
  };
}

export function getGreetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning';
  if (hour >= 12 && hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function extractFirstName(displayName: string | null | undefined): string {
  if (!displayName) return 'Operator';
  const trimmed = displayName.trim();
  if (!trimmed) return 'Operator';
  const first = trimmed.split(/\s+/)[0];
  return first || 'Operator';
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = d.getDate();
  const month = d.toLocaleString('en-US', { month: 'short' });
  return `${day} ${month}`;
}

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatCalendarMonthLabel(year: number, monthIndex: number): string {
  const d = new Date(year, monthIndex, 1);
  return d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
}

export interface CalendarGridCell {
  isoDate: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
}

/** Builds a Monday-first 7-column calendar grid (35 or 42 cells) for the given month. */
export function buildMonthGridDays(year: number, monthIndex: number): CalendarGridCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  // Convert JS Sun=0..Sat=6 to Mon=0..Sun=6
  const startOffset = (firstOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dayNum = i - startOffset + 1;
    const cellDate = new Date(year, monthIndex, dayNum);
    cells.push({
      isoDate: toLocalDateKey(cellDate),
      dayOfMonth: cellDate.getDate(),
      inCurrentMonth: cellDate.getMonth() === monthIndex && cellDate.getFullYear() === year,
    });
  }
  return cells;
}
