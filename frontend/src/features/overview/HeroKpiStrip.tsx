import { Clock, DollarSign, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react';
import type {
  TelemetryDashboardResponse,
  TelemetryTrafficBucket,
} from '@/shared/api/telemetryApi';
import {
  buildSparklineGeometry,
  formatDurationMs,
  formatPct,
  formatUsd,
} from './telemetryFormatters';

interface HeroKpiStripProps {
  kpis: TelemetryDashboardResponse['kpis'] | null;
  buckets?: TelemetryTrafficBucket[];
}

interface KpiCardSpec {
  id: string;
  label: string;
  value: string;
  valueClass: string;
  subline: string;
  sublineTone: 'emerald' | 'amber' | 'rose' | 'neutral';
  metaLine: string;
  Icon: LucideIcon;
  iconBoxClass: string;
  strokeColor: string;
  values: number[];
}

const SUBLINE_TONE_CLASS: Record<KpiCardSpec['sublineTone'], string> = {
  emerald: 'text-emerald-400',
  amber: 'text-amber-400',
  rose: 'text-rose-400',
  neutral: 'text-zinc-400',
};

export function HeroKpiStrip({ kpis, buckets = [] }: HeroKpiStripProps) {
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

  // Derive concise sparkline arrays from real buckets / KPI counts (flat dashed when unmeasured)
  const latencyValues =
    m1 && m1.measuredIncidents > 0
      ? buckets.some((b) => (b.p95LatencyMs ?? 0) > 0)
        ? buckets.slice(-10).map((b) => b.p95LatencyMs ?? 0)
        : [
            m1.medianToVerifiedFixMs ?? m1.medianToContainmentMs ?? 0,
            m1.medianToContainmentMs ?? 0,
            Math.max(1, m1.openIncidentsCount),
            m1.measuredIncidents,
          ]
      : [];

  const shieldValues =
    m2m3 && m2m3.totalRequests > 0
      ? buckets.slice(-10).map((b) => {
          const attacks = b.attackerBlocked + b.attackerPassed;
          if (attacks > 0) return (b.attackerBlocked / attacks) * 100;
          return b.legitRequests > 0 ? 100 : 0;
        })
      : [];

  const trustValues =
    m4m5 && m4m5.totalTrustEvaluations > 0
      ? [
          Math.max(0, m4m5.rejectedCount),
          Math.max(0, m4m5.round1FindingsCount),
          Math.max(0, m4m5.verifiedCount),
          Math.max(1, m4m5.passRatePct ?? m4m5.verifiedCount),
        ]
      : [];

  const spendValues =
    m7m8 && (m7m8.estimatedUsd > 0 || m7m8.sandboxRuns > 0 || m7m8.totalVerifiedFixes > 0)
      ? [
          Math.max(0, m7m8.deterministicZeroTokenFixes),
          Math.max(0, m7m8.totalVerifiedFixes),
          Math.max(0, m7m8.sandboxRuns),
          Math.max(1, Math.round(m7m8.estimatedUsd * 100) + m7m8.sandboxRuns),
        ]
      : [];

  const cards: KpiCardSpec[] = [
    {
      id: 'm1-exposure',
      label: 'Exposure Window · M1',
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
      iconBoxClass: 'border border-zinc-800 bg-[#17171b] text-zinc-200',
      strokeColor: '#e4e4e7',
      values: latencyValues,
    },
    {
      id: 'm2m3-gateway',
      label: 'Gateway Defense · M2/M3',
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
      iconBoxClass: 'border border-zinc-800 bg-[#17171b] text-zinc-200',
      strokeColor: blockSparkColor,
      values: shieldValues,
    },
    {
      id: 'm4m5-trust',
      label: 'Trust Gate Rigor · M4/M5',
      value: formatPct(m4m5?.passRatePct),
      valueClass: trustPassTone,
      subline: m4m5?.latestBench
        ? `Bench ${m4m5.latestBench.badCaught}/${m4m5.latestBench.badTotal}`
        : 'Bench —',
      sublineTone:
        m4m5?.passRatePct !== null && m4m5?.passRatePct !== undefined
          ? m4m5.passRatePct >= 80
            ? 'emerald'
            : 'amber'
          : 'neutral',
      metaLine: m4m5 ? `R1 bypass ${formatPct(m4m5.round1BypassRatePct)}` : 'R1 bypass —',
      Icon: Sparkles,
      iconBoxClass: 'border border-zinc-800 bg-[#17171b] text-zinc-200',
      strokeColor: trustSparkColor,
      values: trustValues,
    },
    {
      id: 'm7m8-spend',
      label: 'Workforce Spend · M7/M8',
      value: formatUsd(m7m8?.estimatedUsd),
      valueClass: 'text-zinc-100',
      subline: m7m8
        ? `${m7m8.deterministicZeroTokenFixes}/${m7m8.totalVerifiedFixes} 0-token fixes`
        : '0-token fixes —',
      sublineTone: m7m8 && m7m8.deterministicZeroTokenFixes > 0 ? 'emerald' : 'neutral',
      metaLine: m7m8 ? `${m7m8.iamDeniedCount} IAM denied` : 'IAM denied —',
      Icon: DollarSign,
      iconBoxClass: 'border border-zinc-800 bg-[#17171b] text-zinc-200',
      strokeColor: '#34d399',
      values: spendValues,
    },
  ];

  return (
    <section
      aria-label="Key security metrics"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {cards.map((card) => {
        const spark = buildSparklineGeometry(card.values, 76, 34, 4);
        const gradId = `kpi-spark-${card.id}`;
        const Icon = card.Icon;

        return (
          <div
            key={card.id}
            className="group relative flex flex-col gap-3 rounded-xl border border-zinc-800 bg-[#111114] p-4 transition-colors hover:border-zinc-700"
          >
            {/* Top row: tinted icon badge + full untruncated label */}
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${card.iconBoxClass}`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="text-[0.75rem] font-medium text-zinc-300">
                {card.label}
              </div>
            </div>

            {/* Bottom row: KPI value + trend on left, mini-sparkline on right */}
            <div className="flex items-end justify-between gap-2">
              <div className="min-w-0">
                <div
                  className={`text-2xl leading-tight font-bold tracking-tight tabular-nums ${card.valueClass}`}
                >
                  {card.value}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[0.7rem] tabular-nums">
                  <span className={`font-medium ${SUBLINE_TONE_CLASS[card.sublineTone]}`}>
                    {card.subline}
                  </span>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-400">{card.metaLine}</span>
                </div>
              </div>

              <svg
                aria-hidden="true"
                width={76}
                height={34}
                viewBox="0 0 76 34"
                className="shrink-0 overflow-visible"
              >
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={card.strokeColor} stopOpacity="0.24" />
                    <stop offset="100%" stopColor={card.strokeColor} stopOpacity="0" />
                  </linearGradient>
                </defs>
                {spark.hasSignal ? (
                  <>
                    {spark.areaPath && <path d={spark.areaPath} fill={`url(#${gradId})`} />}
                    <path
                      d={spark.linePath}
                      fill="none"
                      stroke={card.strokeColor}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {spark.endPoint && (
                      <>
                        <circle
                          cx={spark.endPoint.x}
                          cy={spark.endPoint.y}
                          r={4.2}
                          fill={card.strokeColor}
                          fillOpacity={0.28}
                        />
                        <circle
                          cx={spark.endPoint.x}
                          cy={spark.endPoint.y}
                          r={2.1}
                          fill={card.strokeColor}
                        />
                      </>
                    )}
                  </>
                ) : (
                  <path
                    d={spark.linePath}
                    fill="none"
                    stroke="#3f3f46"
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                    strokeLinecap="round"
                    strokeOpacity={0.75}
                  />
                )}
              </svg>
            </div>
          </div>
        );
      })}
    </section>
  );
}
