import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Play } from 'lucide-react';
import { ApiError } from '@/shared/api/httpClient';
import { incidentsApi, type LatestBenchResponse } from '@/shared/api/incidentsApi';
import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';

const TRUST_GATE_IDS = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'] as const;
const DEFAULT_BENCH_TARGET = 'minibank-mobile';

interface BenchTargetOption {
  targetId: string;
  label: string;
}

function buildBenchTargetOptions(
  targets?: TelemetryDashboardResponse['targets'],
): BenchTargetOption[] {
  if (!targets || targets.length === 0) {
    return [{ targetId: DEFAULT_BENCH_TARGET, label: DEFAULT_BENCH_TARGET }];
  }

  const seen = new Set<string>();
  const normalized: BenchTargetOption[] = [];
  for (const target of targets) {
    if (!target.targetId || seen.has(target.targetId)) continue;
    seen.add(target.targetId);
    const label =
      target.displayName && target.displayName !== target.targetId
        ? `${target.displayName} (${target.targetId})`
        : target.targetId;
    normalized.push({ targetId: target.targetId, label });
  }

  if (normalized.length === 0) {
    return [{ targetId: DEFAULT_BENCH_TARGET, label: DEFAULT_BENCH_TARGET }];
  }

  const defaultIdx = normalized.findIndex((o) => o.targetId === DEFAULT_BENCH_TARGET);
  if (defaultIdx > 0) {
    const [defaultOption] = normalized.splice(defaultIdx, 1);
    normalized.unshift(defaultOption!);
  }

  return normalized;
}

interface TrustBenchPanelProps {
  authenticated: boolean;
  isAdmin: boolean;
  targets?: TelemetryDashboardResponse['targets'];
}

export function TrustBenchPanel({ authenticated, isAdmin, targets }: TrustBenchPanelProps) {
  const targetOptions = useMemo(() => buildBenchTargetOptions(targets), [targets]);
  const [selectedTargetId, setSelectedTargetId] = useState(DEFAULT_BENCH_TARGET);
  const benchTargetId = targetOptions.some((opt) => opt.targetId === selectedTargetId)
    ? selectedTargetId
    : (targetOptions[0]?.targetId ?? DEFAULT_BENCH_TARGET);
  const [benchState, setBenchState] = useState<LatestBenchResponse | null>(null);
  const [benchError, setBenchError] = useState<string | null>(null);
  const [startingBench, setStartingBench] = useState(false);
  const [benchExpanded, setBenchExpanded] = useState(false);

  const benchRequestRef = useRef(0);

  const refreshBench = useCallback(async (targetId: string) => {
    const requestId = ++benchRequestRef.current;
    try {
      const latest = await incidentsApi.latestBench(targetId);
      if (requestId !== benchRequestRef.current) return;
      setBenchState(latest);
      setBenchError(null);
    } catch (err) {
      if (requestId !== benchRequestRef.current) return;
      setBenchError(err instanceof Error ? err.message : 'Unable to load bench status');
    }
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    const requestId = ++benchRequestRef.current;
    void (async () => {
      try {
        const latest = await incidentsApi.latestBench(benchTargetId);
        if (requestId !== benchRequestRef.current) return;
        setBenchState(latest);
        setBenchError(null);
      } catch (err) {
        if (requestId !== benchRequestRef.current) return;
        setBenchError(err instanceof Error ? err.message : 'Unable to load bench status');
      }
    })();
    return () => {
      benchRequestRef.current += 1;
    };
  }, [authenticated, benchTargetId]);

  const benchRun =
    benchState?.run && benchState.run.targetId === benchTargetId ? benchState.run : null;
  const unexpectedCatches = benchState?.unexpectedCatchPatchIds ?? [];
  const isBenchRunning = (benchState?.running ?? []).some(
    (item) => item.targetId === benchTargetId,
  );

  useEffect(() => {
    if (!authenticated || !isBenchRunning) return;
    const timer = window.setInterval(() => {
      void refreshBench(benchTargetId);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [authenticated, benchTargetId, isBenchRunning, refreshBench]);

  const handleBenchTargetChange = (targetId: string) => {
    setBenchState(null);
    setBenchError(null);
    setSelectedTargetId(targetId);
  };

  const handleRunBench = async () => {
    setStartingBench(true);
    setBenchError(null);
    setBenchExpanded(true);
    try {
      await incidentsApi.runBench(benchTargetId);
      await refreshBench(benchTargetId);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        await refreshBench(benchTargetId);
      } else if (err instanceof ApiError && err.statusCode === 403) {
        setBenchError('Only organization admins can run the Bad Patch Bench.');
      } else {
        setBenchError(err instanceof Error ? err.message : 'Failed to start bench run');
      }
    } finally {
      setStartingBench(false);
    }
  };

  return (
    <section className="rounded-xl border border-zinc-800 bg-[#111114] transition-colors hover:border-zinc-700">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <button
          type="button"
          onClick={() => setBenchExpanded((prev) => !prev)}
          aria-expanded={benchExpanded}
          className="flex items-center gap-2 text-left"
        >
          <ChevronDown
            className={`h-4 w-4 text-zinc-400 transition-transform duration-150 ${
              benchExpanded ? 'rotate-0' : '-rotate-90'
            }`}
          />
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              Trust Gate · Bad Patch Bench
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Verification benchmark comparing G1–G7 against G1+G4 baseline
              {benchRun ? ` · ${benchRun.gate.badCaught}/${benchRun.gate.badTotal} caught` : ''}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <select
            aria-label="Bench target"
            value={benchTargetId}
            onChange={(e) => handleBenchTargetChange(e.target.value)}
            className="h-8 rounded-lg border border-zinc-800 bg-[#17171b] px-2.5 text-xs text-zinc-200 outline-none transition-colors hover:border-zinc-700 focus:border-zinc-500"
          >
            {targetOptions.map((opt) => (
              <option key={opt.targetId} value={opt.targetId}>
                {opt.label}
              </option>
            ))}
          </select>
          {isAdmin ? (
            <Button
              variant="secondary"
              size="sm"
              disabled={startingBench || isBenchRunning}
              onClick={() => void handleRunBench()}
            >
              <Play className="h-3 w-3" />
              {isBenchRunning ? 'Running…' : startingBench ? 'Starting…' : 'Run Bench'}
            </Button>
          ) : (
            <span className="text-xs text-zinc-400">Admin only</span>
          )}
        </div>
      </div>

      {(benchExpanded || benchError || benchState?.lastFailure) && (
        <div className="disclosure-enter space-y-3 border-t border-zinc-800 px-5 py-4 text-xs">
          {benchError && <InlineAlert tone="danger">{benchError}</InlineAlert>}

          {benchState?.lastFailure && benchState.lastFailure.targetId === benchTargetId && (
            <InlineAlert tone="warning">
              Last bench run failed: {benchState.lastFailure.reason}
            </InlineAlert>
          )}

          {benchRun ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-zinc-800 bg-[#17171b] p-3.5">
                  <div className="text-xs text-zinc-400">Full Trust Gate (G1–G7)</div>
                  <div className="mt-1 text-base font-semibold text-emerald-400 tabular-nums">
                    {benchRun.gate.badCaught}/{benchRun.gate.badTotal} caught
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-[#17171b] p-3.5">
                  <div className="text-xs text-zinc-400">Baseline (G1 + G4 only)</div>
                  <div className="mt-1 text-base font-semibold text-amber-400 tabular-nums">
                    {benchRun.baseline.badCaught}/{benchRun.baseline.badTotal} caught
                  </div>
                </div>
                <div className="rounded-lg border border-zinc-800 bg-[#17171b] p-3.5">
                  <div className="text-xs text-zinc-400">False rejects</div>
                  <div className="mt-1 text-base font-semibold text-zinc-100 tabular-nums">
                    {benchRun.gate.falseRejects}/{benchRun.gate.goodTotal}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-zinc-400 tabular-nums">
                {TRUST_GATE_IDS.map((gid) => (
                  <span key={gid}>
                    <span className="text-zinc-500">{gid}:</span>{' '}
                    <span className="text-zinc-200">{benchRun.gate.caughtByGate[gid] ?? 0}</span>
                  </span>
                ))}
              </div>

              {(benchRun.gate.missedPatchIds.length > 0 ||
                benchRun.gate.falseRejectPatchIds.length > 0 ||
                unexpectedCatches.length > 0) && (
                <div className="space-y-1 text-xs text-zinc-400">
                  {benchRun.gate.missedPatchIds.length > 0 && (
                    <div>Missed bad patches: {benchRun.gate.missedPatchIds.join(', ')}</div>
                  )}
                  {benchRun.gate.falseRejectPatchIds.length > 0 && (
                    <div>False rejects: {benchRun.gate.falseRejectPatchIds.join(', ')}</div>
                  )}
                  {unexpectedCatches.length > 0 && (
                    <div>Unexpected catches: {unexpectedCatches.join(', ')}</div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-zinc-400">
              {isBenchRunning
                ? 'Bench run in progress — polling every 3s…'
                : 'No completed Bad Patch Bench run yet for this target.'}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
