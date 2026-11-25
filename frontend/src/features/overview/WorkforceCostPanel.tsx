import { Cpu, ShieldCheck } from 'lucide-react';
import type { DigitalWorker } from '@domain/index';
import type {
  TelemetryDashboardResponse,
  TelemetryWorkforceItem,
} from '@/shared/api/telemetryApi';
import { avatarSrcForRole } from '@/shared/assets/workerAvatars';
import { Avatar } from '@/shared/ui/Avatar';
import { StatusPill } from '@/shared/ui/StatusPill';
import {
  formatCompactNumber,
  formatDurationMs,
  formatPct,
  formatUsd,
  toPercentWidth,
} from './telemetryFormatters';

interface WorkforceCostPanelProps {
  workforceTelemetry: TelemetryWorkforceItem[];
  workers: DigitalWorker[];
  m7m8: TelemetryDashboardResponse['kpis']['m7m8Operations'] | null;
  m4m5: TelemetryDashboardResponse['kpis']['m4m5Trust'] | null;
  onOpenIncident: (incidentId: string) => void;
  onSelectWorker: (workerId: string) => void;
}

const TRUST_GATE_META: ReadonlyArray<{
  id: keyof TelemetryDashboardResponse['kpis']['m4m5Trust']['gateRejectionsByGate'];
  label: string;
}> = [
  { id: 'G1', label: 'Exploit Proof' },
  { id: 'G2', label: 'Regression' },
  { id: 'G3', label: 'Held-out' },
  { id: 'G4', label: 'Diff Scope' },
  { id: 'G5', label: 'AST Guard' },
  { id: 'G6', label: 'Integrity' },
  { id: 'G7', label: 'Isolation' },
];

function initialsForName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DW';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function tierBadgeClass(tier: TelemetryWorkforceItem['tier']): string {
  if (tier === 'strong') return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
  if (tier === 'deterministic') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
  return 'border-zinc-700 bg-zinc-800/70 text-zinc-300';
}

export function WorkforceCostPanel({
  workforceTelemetry,
  workers,
  m7m8,
  m4m5,
  onOpenIncident,
  onSelectWorker,
}: WorkforceCostPanelProps) {
  const maxUsd = Math.max(0.0001, ...workforceTelemetry.map((w) => w.estimatedUsd));
  const maxTokens = Math.max(
    1,
    ...workforceTelemetry.map((w) => w.inputTokens + w.outputTokens),
  );
  const maxSandboxMs = Math.max(1, ...workforceTelemetry.map((w) => w.sandboxMs));

  const gateCounts = m4m5?.gateRejectionsByGate;
  const maxGateRejection = gateCounts
    ? Math.max(1, ...TRUST_GATE_META.map((g) => gateCounts[g.id]))
    : 1;

  return (
    <div className="space-y-5">
      {/* Deterministic 0-Token vs LLM summary + IAM Guard */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-800 bg-[#111114] px-4 py-3">
          <div className="text-[0.75rem] text-zinc-400">Deterministic 0-token fixes</div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-xl font-semibold text-emerald-400">
              {m7m8 ? `${m7m8.deterministicZeroTokenFixes}` : '—'}
            </span>
            <span className="text-xs text-zinc-500">
              of {m7m8 ? m7m8.totalVerifiedFixes : '—'} verified fixes
            </span>
          </div>
          <p className="mt-1 text-[0.75rem] text-zinc-500">
            Resolved via rules &amp; AST codemods without LLM inference
          </p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] px-4 py-3">
          <div className="text-[0.75rem] text-zinc-400">Token &amp; Sandbox Footprint</div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-xl font-semibold text-zinc-100">
              {m7m8 ? formatCompactNumber(m7m8.inputTokens + m7m8.outputTokens) : '—'}
            </span>
            <span className="text-xs text-zinc-500">
              tokens · {m7m8 ? `${m7m8.sandboxRuns} sandbox runs` : '—'}
            </span>
          </div>
          <p className="mt-1 text-[0.75rem] text-zinc-500 tabular-nums">
            {m7m8
              ? `In ${formatCompactNumber(m7m8.inputTokens)} / Out ${formatCompactNumber(
                  m7m8.outputTokens,
                )} · ${formatDurationMs(m7m8.sandboxMs)}`
              : 'Loading compute metrics…'}
          </p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] px-4 py-3">
          <div className="text-[0.75rem] text-zinc-400">IAM Capability Guard · M8</div>
          <div className="mt-1 flex items-baseline gap-2 tabular-nums">
            <span className="text-xl font-semibold text-emerald-400">
              {m7m8 ? m7m8.iamUnauthorizedSuccessCount : '—'}
            </span>
            <span className="text-xs text-zinc-500">unauthorized tool executions</span>
          </div>
          <p className="mt-1 text-[0.75rem] text-zinc-500 tabular-nums">
            {m7m8 ? `${m7m8.iamDeniedCount} policy denial(s) enforced` : '—'}
          </p>
        </div>
      </div>

      {/* 8 Core Digital Workers Cost & Activity Breakdown */}
      <section className="rounded-lg border border-zinc-800 bg-[#111114]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <Cpu className="h-3.5 w-3.5 text-zinc-400" />
              Core Digital Workforce Cost &amp; Compute
            </h2>
            <p className="text-[0.75rem] text-zinc-500">
              Per-worker token spend, sandbox runtime, and active incident assignment
            </p>
          </div>
          <span className="font-mono text-xs text-zinc-400 tabular-nums">
            {workforceTelemetry.length} workers
          </span>
        </div>

        {workforceTelemetry.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-zinc-500">
            No worker telemetry recorded for this window.
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/70">
            {workforceTelemetry.map((wt) => {
              const matchedWorker = workers.find(
                (w) =>
                  w.id === wt.workerId ||
                  w.role === wt.roleTitle ||
                  w.name === wt.displayName,
              );
              const avatarSrc = matchedWorker?.avatarUrl ?? avatarSrcForRole(wt.roleTitle);
              const totalTokens = wt.inputTokens + wt.outputTokens;
              const costWidth = toPercentWidth(wt.estimatedUsd, maxUsd);
              const tokenWidth = toPercentWidth(totalTokens, maxTokens);
              const sandboxWidth = toPercentWidth(wt.sandboxMs, maxSandboxMs);

              return (
                <div
                  key={wt.workerId}
                  className="grid grid-cols-1 items-center gap-3 px-4 py-3 md:grid-cols-[1.4fr_1fr_1fr]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar
                      initials={matchedWorker?.initials ?? initialsForName(wt.displayName)}
                      src={avatarSrc}
                      color={matchedWorker?.accentColor ?? 'purple'}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectWorker(wt.workerId)}
                          className="truncate text-xs font-medium text-zinc-100 hover:underline"
                        >
                          {wt.displayName}
                        </button>
                        <span
                          className={`rounded border px-1.5 py-0.25 font-mono text-[0.625rem] uppercase ${tierBadgeClass(
                            wt.tier,
                          )}`}
                        >
                          {wt.tier}
                        </span>
                        <StatusPill status={wt.lifecycleState} subtle />
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.75rem] text-zinc-500">
                        <span className="truncate">{wt.roleTitle}</span>
                        {wt.activeIncidentId && (
                          <button
                            type="button"
                            onClick={() => onOpenIncident(wt.activeIncidentId!)}
                            className="truncate font-mono text-amber-400 hover:underline"
                          >
                            → {wt.activeIncidentTitle ?? wt.activeIncidentId}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Cost + Token bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[0.75rem] tabular-nums">
                      <span className="text-zinc-400">
                        {formatCompactNumber(totalTokens)} tok
                      </span>
                      <span className="font-mono font-medium text-zinc-100">
                        {formatUsd(wt.estimatedUsd)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className="h-full rounded-full bg-emerald-400/80"
                        style={{
                          width: `${wt.estimatedUsd > 0 ? Math.max(4, costWidth) : tokenWidth > 0 ? Math.max(4, tokenWidth) : 0}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Sandbox runs + duration bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[0.75rem] tabular-nums">
                      <span className="text-zinc-400">
                        {wt.sandboxRuns} sandbox run{wt.sandboxRuns === 1 ? '' : 's'}
                      </span>
                      <span className="font-mono text-zinc-300">
                        {formatDurationMs(wt.sandboxMs)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                      <div
                        className="h-full rounded-full bg-amber-400/80"
                        style={{ width: `${wt.sandboxMs > 0 ? Math.max(4, sandboxWidth) : 0}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Trust Gate G1-G7 Catch Matrix */}
      <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              Trust Gate G1–G7 Rejection Matrix
            </h2>
            <p className="text-[0.75rem] text-zinc-500">
              Bad or incomplete patches caught by each deterministic gate before human PR review
            </p>
          </div>
          {m4m5 && (
            <div className="flex flex-wrap items-center gap-3 text-[0.75rem] text-zinc-400 tabular-nums">
              <span>
                Pass rate: <strong className="text-zinc-100">{formatPct(m4m5.passRatePct)}</strong>
              </span>
              <span>
                Verified: <strong className="text-emerald-400">{m4m5.verifiedCount}</strong>
              </span>
              <span>
                Rejected: <strong className="text-amber-400">{m4m5.rejectedCount}</strong>
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {TRUST_GATE_META.map((gate) => {
            const count = gateCounts ? gateCounts[gate.id] : 0;
            const barPct = toPercentWidth(count, maxGateRejection);
            return (
              <div
                key={gate.id}
                className="rounded-md border border-zinc-800/80 bg-[#09090b] p-3"
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className="font-mono text-xs font-semibold text-zinc-200">{gate.id}</span>
                  <span className="font-mono text-sm font-semibold text-zinc-100 tabular-nums">
                    {gateCounts ? count : '—'}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[0.6875rem] text-zinc-500">{gate.label}</div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                  <div
                    className={`h-full rounded-full ${count > 0 ? 'bg-amber-400' : 'bg-zinc-700'}`}
                    style={{ width: `${count > 0 ? Math.max(8, barPct) : 0}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
