import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  Play,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PageHeader } from '@/shared/ui/PageHeader';
import { WorkerCard } from '@/features/workforce/WorkerCard';
import { incidentsApi, type LatestBenchResponse } from '@/shared/api/incidentsApi';
import { ApiError } from '@/shared/api/httpClient';
import {
  formatAuditSummary,
  summarizeAuditVerifications,
} from '@/features/watchdog/auditSummary';

const TRUST_GATE_IDS = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'] as const;
// The API does not expose which targets ship a bench definition, so this is a constant.
// Only these targets have a Bad Patch Bench (backend bench fixtures); extend when more are added.
const BENCH_TARGET_IDS: readonly string[] = ['minibank-mobile'];
const DEFAULT_BENCH_TARGET = BENCH_TARGET_IDS[0] ?? 'minibank-mobile';

export function OverviewPage() {
  const workers = useWorkforceStore((s) => s.workers);
  const approvals = useWorkforceStore((s) => s.approvals);
  const authSession = useWorkforceStore((s) => s.authSession);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const security = useWorkforceStore((s) => s.security);

  const isAdmin = (authSession?.principal.roles ?? []).includes('org_admin');
  const [benchTargetId, setBenchTargetId] = useState(DEFAULT_BENCH_TARGET);
  const [benchState, setBenchState] = useState<LatestBenchResponse | null>(null);
  const [benchError, setBenchError] = useState<string | null>(null);
  const [startingBench, setStartingBench] = useState(false);

  // Monotonic request id: only the most recent refresh may write state, so late responses for a
  // previously selected target (or an older poll) are dropped.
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
    if (!authSession) return;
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
  }, [authSession, benchTargetId]);

  const handleBenchTargetChange = (targetId: string) => {
    // Drop the previous target's result immediately; the effect below fetches the new one.
    setBenchState(null);
    setBenchError(null);
    setBenchTargetId(targetId);
  };

  const benchRun =
    benchState?.run && benchState.run.targetId === benchTargetId ? benchState.run : null;
  const unexpectedCatches = benchState?.unexpectedCatchPatchIds ?? [];
  const isBenchRunning = (benchState?.running ?? []).some((item) => item.targetId === benchTargetId);

  useEffect(() => {
    if (!authSession || !isBenchRunning) return;
    const timer = window.setInterval(() => {
      void refreshBench(benchTargetId);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [authSession, benchTargetId, isBenchRunning, refreshBench]);

  const handleRunBench = async () => {
    setStartingBench(true);
    setBenchError(null);
    try {
      await incidentsApi.runBench(benchTargetId);
      await refreshBench(benchTargetId);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 409) {
        // Already running (or sandbox not configured): refresh so the running state and polling show.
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

  const auditCounts = summarizeAuditVerifications(security.verifications);
  const showAuditResult =
    security.sessionStatus === 'completed' || security.verifications.length > 0;

  const activeWorkers = workers.filter((w) => w.lifecycle === 'active').length;
  const pendingApprovals = approvals.filter((a) => a.state === 'pending');
  const departmentCount = new Set(workers.map((w) => w.department)).size;

  const stats = [
    {
      label: 'Digital workers',
      value: workers.length,
      foot: `Across ${departmentCount} departments`,
      icon: <Bot className="h-4 w-4 text-[#a18ef0]" />,
    },
    {
      label: 'Active workers',
      value: activeWorkers,
      foot: 'Qualified and active',
      icon: <Activity className="h-4 w-4 text-[#4bd4ac]" />,
    },
    {
      label: 'Pending approvals',
      value: pendingApprovals.length,
      foot: 'Requires human decision',
      icon: <ShieldAlert className="h-4 w-4 text-[#f4be69]" />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Security response overview"
        subtitle="Your 24/7 response team, pending approvals, and live audit activity."
      />

      {(security.activeSessionId || security.sessionStatus) && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[13px] border border-[#2a3b59] bg-[#0d1729] px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <ShieldCheck className="h-4 w-4 text-[#5a8dee]" />
            <span className="font-semibold text-[#edf3ff]">
              AntFlow Audit {security.activeSessionId ? `(${security.activeSessionId})` : ''}
            </span>
            {security.sessionStatus === 'queued' && (
              <span className="rounded-md border border-[#4a3b18] bg-[#2a210f] px-2 py-0.5 text-[11px] font-medium text-[#fbbf24]">
                queued · Sandbox slot #{security.queuePosition ?? 1}
              </span>
            )}
            {security.sessionStatus === 'failed' && (
              <span className="rounded-md border border-[#5f3947] bg-[#2a1a24] px-2 py-0.5 text-[11px] font-medium text-[#ffc2c8]">
                failed
              </span>
            )}
            {showAuditResult && (
              <span
                className={
                  auditCounts.confirmed > 0
                    ? 'rounded-md border border-[#5f3947] bg-[#2a1a24] px-2 py-0.5 text-[11px] font-medium text-[#ffc2c8]'
                    : 'rounded-md border border-[#1f4a3c] bg-[#0f2922] px-2 py-0.5 text-[11px] font-medium text-[#6ee7b7]'
                }
              >
                {formatAuditSummary(auditCounts)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setRoute('watchdog')}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7cb0ff] hover:text-white"
          >
            Inspect live audit <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="mb-6 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((item) => (
          <div
            key={item.label}
            className="rounded-[13px] border border-[#26344c] bg-[#0e1729] p-4"
          >
            <div className="flex items-center justify-between text-xs text-[#96a7c0]">
              <span>{item.label}</span>
              {item.icon}
            </div>
            <div className="my-2.5 text-[28px] font-semibold tracking-tight text-[#edf3ff]">
              {item.value}
            </div>
            <div className="text-[11px] text-[#7e90ad]">{item.foot}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4">
        <div className="overflow-hidden rounded-[13px] border border-[#26344c] bg-[#0e1729]">
          <div className="flex items-center justify-between border-b border-[#1c2a42] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#edf3ff]">Human-in-control inbox</h2>
            <button
              type="button"
              onClick={() => setRoute('approvals')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#a8b6cc] hover:text-white"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-4 p-5">
            {pendingApprovals.length > 0 ? (
              pendingApprovals.map((a) => {
                const worker = workers.find((w) => w.id === a.workerId);
                return (
                  <div key={a.id} className="flex gap-3 text-xs">
                    <span className="grid h-7 w-7 flex-none place-items-center rounded-full border border-[#504f89] bg-[#272d4d] text-[#b6acff]">
                      <ShieldAlert className="h-3.5 w-3.5" />
                    </span>
                    <div>
                      <strong className="block text-[#edf3ff]">{a.title}</strong>
                      <span className="mt-0.5 block text-[11px] text-[#8898b3]">
                        {worker?.name ?? 'Worker'} · {a.resourceScope.join(' · ')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRoute('approvals')}
                        className="mt-2 rounded-lg border border-[#26344c] bg-[#121e34] px-2.5 py-1 text-[11px] font-semibold text-[#edf3ff] hover:bg-[#1c2a43]"
                      >
                        Review request
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-xs text-[#8898b3]">No pending decisions.</p>
            )}
            <div className="border-t border-[#1c2a42] pt-3 text-[11px] leading-relaxed text-[#9bacbf]">
              Every consequential action must have a traceable owner, scope and decision.
            </div>
          </div>
        </div>

        <div className="overflow-hidden rounded-[13px] border border-[#26344c] bg-[#0e1729]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1c2a42] px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-[#edf3ff]">
                Trust Gate · Bad Patch Bench
              </h2>
              <p className="text-[11px] text-[#7e90ad]">
                Measures bad-patch rejection vs. single-agent G1+G4 baseline
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Bench target"
                value={benchTargetId}
                onChange={(e) => handleBenchTargetChange(e.target.value)}
                className="rounded-lg border border-[#26344c] bg-[#080e1a] px-2.5 py-1.5 text-xs text-[#edf3ff]"
              >
                {BENCH_TARGET_IDS.map((tid) => (
                  <option key={tid} value={tid}>
                    {tid}
                  </option>
                ))}
              </select>
              {isAdmin ? (
                <button
                  type="button"
                  disabled={startingBench || isBenchRunning}
                  onClick={() => void handleRunBench()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {isBenchRunning ? 'Running…' : startingBench ? 'Starting…' : 'Run Bench'}
                </button>
              ) : (
                <span className="rounded-lg border border-[#26344c] bg-[#121e34] px-2.5 py-1 text-[11px] text-[#8898b3]">
                  Admin only
                </span>
              )}
            </div>
          </div>

          <div className="space-y-3 p-5 text-xs">
            {benchError && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{benchError}</span>
              </div>
            )}

            {benchState?.lastFailure && benchState.lastFailure.targetId === benchTargetId && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Last bench run failed: {benchState.lastFailure.reason}</span>
              </div>
            )}

            {benchRun ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-[#1c2a42] bg-[#0a1120] p-3">
                    <span className="text-[11px] text-[#7e90ad]">Full Trust Gate (G1–G7)</span>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-emerald-300">
                      {benchRun.gate.badCaught}/{benchRun.gate.badTotal} caught
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#1c2a42] bg-[#0a1120] p-3">
                    <span className="text-[11px] text-[#7e90ad]">Baseline (G1 + G4 only)</span>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-amber-300">
                      {benchRun.baseline.badCaught}/{benchRun.baseline.badTotal} caught
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#1c2a42] bg-[#0a1120] p-3">
                    <span className="text-[11px] text-[#7e90ad]">False rejects (good patches)</span>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-[#edf3ff]">
                      {benchRun.gate.falseRejects}/{benchRun.gate.goodTotal}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {TRUST_GATE_IDS.map((gid) => (
                    <span
                      key={gid}
                      className="rounded border border-[#26344c] bg-[#121e34] px-2 py-0.5 font-mono text-[11px] text-[#cbd5e1]"
                    >
                      {gid}: {benchRun.gate.caughtByGate[gid] ?? 0}
                    </span>
                  ))}
                </div>

                {(benchRun.gate.missedPatchIds.length > 0 ||
                  benchRun.gate.falseRejectPatchIds.length > 0 ||
                  unexpectedCatches.length > 0) && (
                  <div className="space-y-1 text-[11px] text-[#9bacbf]">
                    {benchRun.gate.missedPatchIds.length > 0 && (
                      <div>
                        Missed bad patches: {benchRun.gate.missedPatchIds.join(', ')}
                      </div>
                    )}
                    {benchRun.gate.falseRejectPatchIds.length > 0 && (
                      <div>
                        False rejects: {benchRun.gate.falseRejectPatchIds.join(', ')}
                      </div>
                    )}
                    {unexpectedCatches.length > 0 && (
                      <div>
                        Unexpected catches: {unexpectedCatches.join(', ')}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-[#8898b3]">
                {isBenchRunning
                  ? 'Bench run in progress — polling every 3s…'
                  : 'No completed Bad Patch Bench run yet for this target.'}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-7 mb-3.5 flex items-center justify-between">
        <h2 className="text-base font-semibold text-[#edf3ff]">Response team</h2>
        <button
          type="button"
          onClick={() => setRoute('response-team')}
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#aa99ff] hover:underline"
        >
          Manage team <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {workers.slice(0, 3).map((w) => (
          <WorkerCard
            key={w.id}
            worker={w}
            onViewProfile={selectWorker}
          />
        ))}
      </div>
    </div>
  );
}
