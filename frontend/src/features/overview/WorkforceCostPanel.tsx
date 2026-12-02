import type {
  TelemetryDashboardResponse,
  TelemetryTeamItem,
} from '@/shared/api/telemetryApi';
import { Avatar, type AvatarAccentColor } from '@/shared/ui/Avatar';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { Cpu } from 'lucide-react';
import { OperationsCostSummary } from './components/OperationsCostSummary';
import { PatchVerificationRejections } from './components/PatchVerificationRejections';
import {
  formatCompactNumber,
  formatDurationMs,
  formatUsd,
  toPercentWidth
} from './telemetryFormatters';

interface WorkforceCostPanelProps {
  teamTelemetry: TelemetryTeamItem[];
  m7m8: TelemetryDashboardResponse['kpis']['m7m8Operations'] | null;
  m4m5: TelemetryDashboardResponse['kpis']['m4m5Trust'] | null;
  onOpenIncident: (incidentId: string) => void;
}

const TRUST_GATE_META: ReadonlyArray<{
  id: keyof TelemetryDashboardResponse['kpis']['m4m5Trust']['checkRejections'];
  label: string;
}> = [
    { id: 'tests', label: "Fix repo's tests" },
    { id: 'judge_fixed', label: 'Judge: exploit still works' },
    { id: 'integrity', label: 'Diff integrity' },
  ];

const TEAM_AVATAR: Record<
  TelemetryTeamItem['team'],
  { initials: string; color: AvatarAccentColor; subtitle: string }
> = {
  red: { initials: 'RD', color: 'pink', subtitle: 'Offensive exploit & recon agents' },
  blue: { initials: 'BL', color: 'blue', subtitle: 'Root-cause, patching & regression agents' },
  arbiter: { initials: 'AR', color: 'purple', subtitle: 'Independent judge & gatekeeper verification' },
  intel: { initials: 'IN', color: 'teal', subtitle: 'Advisory triage, threat intel & anomaly hunts' },
};

export function WorkforceCostPanel({
  teamTelemetry,
  m7m8,
  m4m5,
  onOpenIncident,
}: WorkforceCostPanelProps) {
  const maxUsd = Math.max(0.0001, ...teamTelemetry.map((t) => t.estimatedUsd));
  const maxTokens = Math.max(
    1,
    ...teamTelemetry.map((t) => t.inputTokens + t.outputTokens),
  );
  const maxSandboxMs = Math.max(1, ...teamTelemetry.map((t) => t.sandboxMs));

  const gateCounts = m4m5?.checkRejections;
  const maxGateRejection = gateCounts
    ? Math.max(1, ...TRUST_GATE_META.map((g) => gateCounts[g.id]))
    : 1;

  return (
    <div className="space-y-4">
      {/* Deterministic 0-Token vs LLM summary + agent scope guard */}
      <OperationsCostSummary m7m8={m7m8} />

      {/* 4 Agent Teams Cost & Activity Breakdown */}
      <section className="af-island af-island-hover">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] px-5 py-4">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-zinc-100">
              <Cpu className="h-4 w-4 text-zinc-300" />
              Agent Teams Cost &amp; Compute
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Per-team token spend, sandbox runtime, open agent runs, and active incident
            </p>
          </div>
          <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-0.5 font-mono text-xs text-zinc-300 tabular-nums">
            {teamTelemetry.length} teams
          </span>
        </div>

        {teamTelemetry.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-zinc-400">
            No team telemetry recorded for this window.
          </div>
        ) : (
          <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
            {teamTelemetry.map((teamRow) => {
              const avatar = TEAM_AVATAR[teamRow.team];
              const totalTokens = teamRow.inputTokens + teamRow.outputTokens;
              const costWidth = toPercentWidth(teamRow.estimatedUsd, maxUsd);
              const tokenWidth = toPercentWidth(totalTokens, maxTokens);
              const sandboxWidth = toPercentWidth(teamRow.sandboxMs, maxSandboxMs);

              return (
                <div
                  key={teamRow.team}
                  className="grid grid-cols-1 items-center gap-3 px-5 py-3.5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar
                      initials={avatar.initials}
                      color={avatar.color}
                      size="sm"
                      className="rounded-full ring-1 ring-zinc-800"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-zinc-100">
                          {teamRow.label}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.25 font-mono text-[0.625rem] uppercase ${teamRow.openRuns > 0
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-zinc-800 bg-[#17171b] text-zinc-400'
                            }`}
                        >
                          {teamRow.openRuns} open run{teamRow.openRuns === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.72rem] text-zinc-400">
                        <span className="truncate">{avatar.subtitle}</span>
                        {teamRow.activeIncidentId && (
                          <button
                            type="button"
                            onClick={() => onOpenIncident(teamRow.activeIncidentId!)}
                            className="truncate font-mono text-amber-400 hover:underline"
                          >
                            → {teamRow.activeIncidentTitle ?? teamRow.activeIncidentId}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Cost + Token meter */}
                  <SegmentedMeter
                    value={teamRow.estimatedUsd > 0 ? Math.max(6, costWidth) : tokenWidth > 0 ? Math.max(6, tokenWidth) : 0}
                    segments={18}
                    tone="emerald"
                    compact
                    label={<span className="text-[0.72rem] text-zinc-400">{formatCompactNumber(totalTokens)} tok</span>}
                    valueLabel={formatUsd(teamRow.estimatedUsd)}
                  />

                  {/* Sandbox runs + duration meter */}
                  <SegmentedMeter
                    value={teamRow.sandboxMs > 0 ? Math.max(6, sandboxWidth) : 0}
                    segments={18}
                    tone="zinc"
                    compact
                    label={
                      <span className="text-[0.72rem] text-zinc-400">
                        {teamRow.sandboxRuns} sandbox run{teamRow.sandboxRuns === 1 ? '' : 's'}
                      </span>
                    }
                    valueLabel={formatDurationMs(teamRow.sandboxMs)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Patch verification (design §9) rejection matrix */}
      <PatchVerificationRejections m4m5={m4m5} gateCounts={gateCounts} maxGateRejection={maxGateRejection} />

    </div>
  );
}
