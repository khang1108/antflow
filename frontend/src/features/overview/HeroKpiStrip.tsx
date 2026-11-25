import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import { formatDurationMs, formatPct, formatUsd } from './telemetryFormatters';

interface HeroKpiStripProps {
  kpis: TelemetryDashboardResponse['kpis'] | null;
}

export function HeroKpiStrip({ kpis }: HeroKpiStripProps) {
  const m1 = kpis?.m1Exposure;
  const m2m3 = kpis?.m2m3Shield;
  const m4m5 = kpis?.m4m5Trust;
  const m7m8 = kpis?.m7m8Operations;

  const blockRateTone =
    m2m3?.attackBlockRatePct === null || m2m3?.attackBlockRatePct === undefined
      ? 'text-zinc-100'
      : m2m3.attackBlockRatePct >= 95
        ? 'text-emerald-400'
        : m2m3.attackBlockRatePct >= 80
          ? 'text-amber-400'
          : 'text-rose-400';

  const trustPassTone =
    m4m5?.passRatePct === null || m4m5?.passRatePct === undefined
      ? 'text-zinc-100'
      : m4m5.passRatePct >= 80
        ? 'text-emerald-400'
        : m4m5.passRatePct >= 50
          ? 'text-amber-400'
          : 'text-rose-400';

  return (
    <section
      aria-label="Key security metrics"
      className="grid grid-cols-1 divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-[#111114] sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4"
    >
      {/* M1 Exposure Window */}
      <div className="min-w-0 px-5 py-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.75rem] font-medium text-zinc-400">Exposure Window · M1</span>
          <span className="text-[0.75rem] text-zinc-500 tabular-nums">
            {m1 ? `${m1.openIncidentsCount} open` : '—'}
          </span>
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
            {formatDurationMs(m1?.medianToContainmentMs)}
          </span>
          <span className="truncate text-xs text-zinc-500">median to containment</span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.75rem] text-zinc-500 tabular-nums">
          <span>
            Verified fix: <span className="text-zinc-300">{formatDurationMs(m1?.medianToVerifiedFixMs)}</span>
          </span>
          <span>
            vs {m1?.industryBenchmarkDays ?? 43}d DBIR
          </span>
        </div>
      </div>

      {/* M2/M3 Shield Gateway Defense */}
      <div className="min-w-0 border-t border-zinc-800/80 px-5 py-4 sm:border-t-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.75rem] font-medium text-zinc-400">
            Shield Gateway Defense · M2/M3
          </span>
          <span className="text-[0.75rem] text-zinc-500 tabular-nums">
            {m2m3 ? `${m2m3.activeContainmentCount} shields` : '—'}
          </span>
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className={`text-2xl font-semibold tracking-tight tabular-nums ${blockRateTone}`}>
            {formatPct(m2m3?.attackBlockRatePct)}
          </span>
          <span className="truncate text-xs text-zinc-500">attacks blocked</span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.75rem] text-zinc-500 tabular-nums">
          <span>
            Pass:{' '}
            <span className={m2m3 && m2m3.attackerSucceeded > 0 ? 'text-rose-400' : 'text-zinc-300'}>
              {formatPct(m2m3?.attackerPassRatePct)}
            </span>
          </span>
          <span>
            Legit FP:{' '}
            <span className={m2m3 && (m2m3.falsePositiveRatePct ?? 0) > 1 ? 'text-amber-400' : 'text-zinc-300'}>
              {formatPct(m2m3?.falsePositiveRatePct)}
            </span>
          </span>
        </div>
      </div>

      {/* M4/M5 Patch Trust & Rigor */}
      <div className="min-w-0 border-t border-zinc-800/80 px-5 py-4 xl:border-t-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.75rem] font-medium text-zinc-400">
            Patch Trust &amp; Rigor · M4/M5
          </span>
          <span className="text-[0.75rem] text-zinc-500 tabular-nums">
            {m4m5 ? `${m4m5.verifiedCount}/${m4m5.totalTrustEvaluations}` : '—'}
          </span>
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className={`text-2xl font-semibold tracking-tight tabular-nums ${trustPassTone}`}>
            {formatPct(m4m5?.passRatePct)}
          </span>
          <span className="truncate text-xs text-zinc-500">G1–G7 pass rate</span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.75rem] text-zinc-500 tabular-nums">
          <span>
            R1 bypass: <span className="text-zinc-300">{formatPct(m4m5?.round1BypassRatePct)}</span>
          </span>
          <span>
            Bench:{' '}
            <span className="text-zinc-300">
              {m4m5?.latestBench
                ? `${m4m5.latestBench.badCaught}/${m4m5.latestBench.badTotal}`
                : '—'}
            </span>
          </span>
        </div>
      </div>

      {/* M7/M8 AI Cost & IAM Guard */}
      <div className="min-w-0 border-t border-zinc-800/80 px-5 py-4 xl:border-t-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.75rem] font-medium text-zinc-400">
            AI Cost &amp; IAM Guard · M7/M8
          </span>
          <span className="text-[0.75rem] font-medium text-emerald-400 tabular-nums">
            {m7m8 ? `${m7m8.iamUnauthorizedSuccessCount} unauth` : '—'}
          </span>
        </div>
        <div className="mt-1.5 flex items-baseline gap-2">
          <span className="text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
            {formatUsd(m7m8?.estimatedUsd)}
          </span>
          <span className="truncate text-xs text-zinc-500">
            {m7m8?.avgUsdPerIncident !== null && m7m8?.avgUsdPerIncident !== undefined
              ? `${formatUsd(m7m8.avgUsdPerIncident)} / incident`
              : 'window spend'}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.75rem] text-zinc-500 tabular-nums">
          <span>
            0-token fixes:{' '}
            <span className="text-zinc-300">
              {m7m8 ? `${m7m8.deterministicZeroTokenFixes}/${m7m8.totalVerifiedFixes}` : '—'}
            </span>
          </span>
          <span>
            IAM denied: <span className="text-zinc-300">{m7m8?.iamDeniedCount ?? '—'}</span>
          </span>
        </div>
      </div>
    </section>
  );
}
