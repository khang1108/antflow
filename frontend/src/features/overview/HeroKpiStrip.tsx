import type {
  TelemetryDashboardResponse,
  TelemetryTrafficBucket,
} from '@/shared/api/telemetryApi';
import { Clock, DollarSign, ShieldCheck, Sparkles } from 'lucide-react';
import { KpiCardSpec, KpiMetricCard } from './components/KpiMetricCard';
import {
  formatDurationMs,
  formatPct,
  formatUsd
} from './telemetryFormatters';

interface HeroKpiStripProps {
  kpis: TelemetryDashboardResponse['kpis'] | null;
  buckets?: TelemetryTrafficBucket[];
  kpiSeries?: TelemetryDashboardResponse['kpiSeries'] | null;
}

export function HeroKpiStrip({ kpis, buckets = [], kpiSeries = null }: HeroKpiStripProps) {
  const m1 = kpis?.m1Exposure;
  const m2m3 = kpis?.m2m3Shield;
  const m4m5 = kpis?.m4m5Trust;
  const m7m8 = kpis?.m7m8Operations;

  const blockRateTone =
    m2m3?.attackBlockRatePct === null || m2m3?.attackBlockRatePct === undefined
      ? 'text-zinc-100'
      : m2m3.attackBlockRatePct >= 95
        ? 'text-zinc-100'
        : m2m3.attackBlockRatePct >= 80
          ? 'text-amber-400'
          : 'text-rose-400';

  const trustPassTone =
    m4m5?.passRatePct === null || m4m5?.passRatePct === undefined
      ? 'text-zinc-100'
      : m4m5.passRatePct >= 80
        ? 'text-zinc-100'
        : m4m5.passRatePct >= 50
          ? 'text-amber-400'
          : 'text-rose-400';

  const blockSparkColor =
    m2m3?.attackBlockRatePct !== null &&
      m2m3?.attackBlockRatePct !== undefined &&
      m2m3.attackBlockRatePct < 80
      ? '#fb7185'
      : m2m3?.attackBlockRatePct !== null &&
        m2m3?.attackBlockRatePct !== undefined &&
        m2m3.attackBlockRatePct < 95
        ? '#fbbf24'
        : '#34d399';

  const trustSparkColor =
    m4m5?.passRatePct !== null && m4m5?.passRatePct !== undefined && m4m5.passRatePct < 50
      ? '#fb7185'
      : m4m5?.passRatePct !== null && m4m5?.passRatePct !== undefined && m4m5.passRatePct < 80
        ? '#fbbf24'
        : '#e4e4e7';

  // Honest chronological / time-bucketed sparkline series from backend (flat dashed when < 2 points)
  const latencyValues = kpiSeries?.m1ContainmentMs ?? [];

  const shieldValues =
    m2m3 && m2m3.totalRequests > 0
      ? buckets.slice(-10).map((b) => {
        const attacks = b.attackerBlocked + b.attackerPassed;
        if (attacks > 0) return (b.attackerBlocked / attacks) * 100;
        return b.legitRequests > 0 ? 100 : 0;
      })
      : [];

  const trustValues = kpiSeries?.m4TrustPassRatePct ?? [];

  const spendValues = (kpiSeries?.m7SpendUsd ?? []).slice(-10);

  const cards: KpiCardSpec[] = [
    {
      id: 'm1-exposure',
      label: 'Exposure Window',
      value: formatDurationMs(m1?.medianToContainmentMs),
      valueClass: 'text-zinc-100',
      subline: m1
        ? `vs ${m1.industryBenchmarkDays}d DBIR`
        : 'vs 43d DBIR',
      sublineTone: m1?.medianToContainmentMs !== null && m1?.medianToContainmentMs !== undefined
        ? 'emerald'
        : 'neutral',
      metaLine: m1 ? `${m1.openIncidentsCount} open` : '— open',
      Icon: Clock,
      iconBoxClass: 'border border-zinc-800 bg-[var(--bg-elevated)] text-zinc-200',
      strokeColor: '#e4e4e7',
      values: latencyValues,
    },
    {
      id: 'm2m3-gateway',
      label: 'Gateway Defense',
      value: formatPct(m2m3?.attackBlockRatePct),
      valueClass: blockRateTone,
      subline: m2m3
        ? `Legit FP ${formatPct(m2m3.falsePositiveRatePct)}`
        : 'Legit FP —',
      sublineTone:
        m2m3 && (m2m3.falsePositiveRatePct ?? 0) > 1
          ? 'amber'
          : m2m3?.attackBlockRatePct !== null && m2m3?.attackBlockRatePct !== undefined
            ? 'emerald'
            : 'neutral',
      metaLine: m2m3 ? `${m2m3.activeContainmentCount} shields` : '— shields',
      Icon: ShieldCheck,
      iconBoxClass: 'border border-zinc-800 bg-[var(--bg-elevated)] text-zinc-200',
      strokeColor: blockSparkColor,
      values: shieldValues,
    },
    {
      id: 'm4m5-trust',
      label: 'Patch Verification',
      value: formatPct(m4m5?.passRatePct),
      valueClass: trustPassTone,
      subline: 'Verified patch rate',
      sublineTone:
        m4m5?.passRatePct !== null && m4m5?.passRatePct !== undefined
          ? m4m5.passRatePct >= 80
            ? 'emerald'
            : 'amber'
          : 'neutral',
      metaLine: m4m5 ? `R1 bypass ${formatPct(m4m5.round1BypassRatePct)}` : 'R1 bypass —',
      Icon: Sparkles,
      iconBoxClass: 'border border-zinc-800 bg-[var(--bg-elevated)] text-zinc-200',
      strokeColor: trustSparkColor,
      values: trustValues,
    },
    {
      id: 'm7m8-spend',
      label: 'Agent Spend',
      value: formatUsd(m7m8?.estimatedUsd),
      valueClass: 'text-zinc-100',
      subline: m7m8
        ? `${m7m8.deterministicZeroTokenFixes}/${m7m8.totalVerifiedFixes} 0-token fixes`
        : '0-token fixes —',
      sublineTone: m7m8 && m7m8.deterministicZeroTokenFixes > 0 ? 'emerald' : 'neutral',
      metaLine: m7m8 ? `${m7m8.iamDeniedCount} scope denied` : 'scope denied —',
      Icon: DollarSign,
      iconBoxClass: 'border border-zinc-800 bg-[var(--bg-elevated)] text-zinc-200',
      strokeColor: '#34d399',
      values: spendValues,
    },
  ];

  return (
    <section
      aria-label="Key security metrics"
      className="af-island overflow-hidden"
    >
      <div className="grid grid-cols-1 divide-y divide-dashed divide-[var(--border-subtle-strong)] sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4 xl:divide-x xl:divide-dashed xl:divide-[var(--border-subtle-strong)]">
        {cards.map((card) => {
          return <KpiMetricCard key={card.id} card={card} />;
        })}
      </div>
    </section>
  );
}
