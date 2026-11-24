import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, Play } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { Avatar } from '@/shared/ui/Avatar';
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
  const findingApprovals = useWorkforceStore((s) => s.security.findingApprovals);
  const authSession = useWorkforceStore((s) => s.authSession);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const security = useWorkforceStore((s) => s.security);

  const isAdmin = (authSession?.principal.roles ?? []).includes('org_admin');
  const [benchTargetId, setBenchTargetId] = useState(DEFAULT_BENCH_TARGET);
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

  const auditCounts = summarizeAuditVerifications(security.verifications);
  const showAuditResult =
    security.sessionStatus === 'completed' || security.verifications.length > 0;

  const activeWorkers = workers.filter((w) => w.lifecycle === 'active').length;
  const pendingApprovals = approvals.filter((a) => a.state === 'pending');
  const pendingFindingApprovals = findingApprovals.filter((a) => a.status === 'pending');
  const totalPendingCount = pendingApprovals.length + pendingFindingApprovals.length;
  const departmentCount = new Set(workers.map((w) => w.department)).size;

  const auditAlertTone =
    security.sessionStatus === 'failed'
      ? 'danger'
      : auditCounts.confirmed > 0
        ? 'warning'
        : showAuditResult
          ? 'success'
          : 'info';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Overview"
        subtitle="Response readiness, pending approvals, and active security operations."
        actions={
          <>
            <Button variant="secondary" onClick={() => setRoute('incidents')}>
              Incidents
            </Button>
            <Button variant="primary" onClick={() => setRoute('watchdog')}>
              Signal Sources
            </Button>
          </>
        }
      />

      {(security.activeSessionId || security.sessionStatus) && (
        <InlineAlert
          tone={auditAlertTone}
          title={
            security.activeSessionId
              ? `Code Audit · ${security.activeSessionId}`
              : 'Code Audit'
          }
          actions={
            <Button variant="ghost" size="xs" onClick={() => setRoute('watchdog')}>
              Inspect audit <ArrowRight className="h-3 w-3" />
            </Button>
          }
        >
          <span>
            {security.sessionStatus === 'queued'
              ? `Queued · Sandbox slot #${security.queuePosition ?? 1}`
              : security.sessionStatus === 'failed'
                ? 'Audit failed'
                : showAuditResult
                  ? formatAuditSummary(auditCounts)
                  : `Status: ${security.sessionStatus ?? 'running'}`}
          </span>
        </InlineAlert>
      )}

      {/* Compact 3-column metric strip */}
      <div className="grid grid-cols-1 divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-[#111114] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-5 py-4">
          <div className="text-[0.75rem] font-medium text-zinc-400">Response team</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {activeWorkers}
            </span>
            <span className="text-xs text-zinc-500 tabular-nums">/ {workers.length} active</span>
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-500">
            Across {departmentCount} departments
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-[0.75rem] font-medium text-zinc-400">Pending approvals</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {totalPendingCount}
            </span>
            {totalPendingCount > 0 && (
              <span className="text-[0.75rem] font-medium text-amber-400">action required</span>
            )}
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-500">
            Action-bound human authorization
          </div>
        </div>

        <div className="px-5 py-4">
          <div className="text-[0.75rem] font-medium text-zinc-400">Trust Gate bench</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {benchRun ? `${benchRun.gate.badCaught}/${benchRun.gate.badTotal}` : '—'}
            </span>
            <span className="text-xs text-zinc-500">
              {isBenchRunning
                ? 'running…'
                : benchRun
                  ? 'bad patches caught'
                  : 'not run yet'}
            </span>
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-500">
            Target: <span className="font-mono text-zinc-400">{benchTargetId}</span>
          </div>
        </div>
      </div>

      {/* Main 2-column operational workspace */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.35fr_1fr]">
        {/* Pending approvals inbox */}
        <section className="flex flex-col rounded-lg border border-zinc-800 bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
            <h2 className="text-xs font-semibold text-zinc-100">Pending approvals</h2>
            <Button variant="ghost" size="xs" onClick={() => setRoute('approvals')}>
              Inbox <ArrowRight className="h-3 w-3" />
            </Button>
          </div>

          <div className="flex-1 divide-y divide-zinc-800/70">
            {totalPendingCount === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-zinc-500">
                All clear — no pending human decisions.
              </div>
            ) : (
              <>
                {pendingFindingApprovals.map((apr) => (
                  <div
                    key={apr.id}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-100">
                        {apr.findingTitle}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[0.75rem] text-zinc-500">
                        {apr.findingId} · {apr.branchName}
                      </div>
                    </div>
                    <Button variant="secondary" size="xs" onClick={() => setRoute('approvals')}>
                      Review
                    </Button>
                  </div>
                ))}
                {pendingApprovals.map((a) => {
                  const worker = workers.find((w) => w.id === a.workerId);
                  return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-zinc-100">
                          {a.title}
                        </div>
                        <div className="mt-0.5 truncate text-[0.75rem] text-zinc-500">
                          {worker?.name ?? 'Worker'} · {a.resourceScope.join(', ')}
                        </div>
                      </div>
                      <Button variant="secondary" size="xs" onClick={() => setRoute('approvals')}>
                        Review
                      </Button>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </section>

        {/* Compact response team roster */}
        <section className="flex flex-col rounded-lg border border-zinc-800 bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
            <h2 className="text-xs font-semibold text-zinc-100">Response team</h2>
            <Button variant="ghost" size="xs" onClick={() => setRoute('response-team')}>
              Manage <ArrowRight className="h-3 w-3" />
            </Button>
          </div>

          <div className="divide-y divide-zinc-800/70">
            {workers.slice(0, 5).map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => selectWorker(w.id)}
                className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-zinc-800/40"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar
                    initials={w.initials}
                    src={w.avatarUrl}
                    color={w.accentColor}
                    size="xs"
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-zinc-200">{w.name}</div>
                    <div className="truncate text-[0.75rem] text-zinc-500">{w.role}</div>
                  </div>
                </div>
                <StatusPill status={w.lifecycle} subtle />
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Collapsible verification benchmark — tucked away so overview stays focused */}
      <section className="rounded-lg border border-zinc-800 bg-[#111114]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={() => setBenchExpanded((prev) => !prev)}
            aria-expanded={benchExpanded}
            className="flex items-center gap-2 text-left"
          >
            <ChevronDown
              className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-150 ${
                benchExpanded ? 'rotate-0' : '-rotate-90'
              }`}
            />
            <div>
              <h2 className="text-xs font-semibold text-zinc-200">
                Trust Gate · Bad Patch Bench
              </h2>
              <p className="text-[0.75rem] text-zinc-500">
                Verification benchmark comparing G1–G7 against G1+G4 baseline
              </p>
            </div>
          </button>

          <div className="flex items-center gap-2">
            <select
              aria-label="Bench target"
              value={benchTargetId}
              onChange={(e) => handleBenchTargetChange(e.target.value)}
              className="h-8 rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-200 outline-none focus:border-zinc-600"
            >
              {BENCH_TARGET_IDS.map((tid) => (
                <option key={tid} value={tid}>
                  {tid}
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
              <span className="text-[0.75rem] text-zinc-500">Admin only</span>
            )}
          </div>
        </div>

        {(benchExpanded || benchError || benchState?.lastFailure) && (
          <div className="disclosure-enter space-y-3 border-t border-zinc-800/80 px-4 py-4 text-xs">
            {benchError && <InlineAlert tone="danger">{benchError}</InlineAlert>}

            {benchState?.lastFailure && benchState.lastFailure.targetId === benchTargetId && (
              <InlineAlert tone="warning">
                Last bench run failed: {benchState.lastFailure.reason}
              </InlineAlert>
            )}

            {benchRun ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-md border border-zinc-800/80 bg-[#09090b] p-3">
                    <div className="text-[0.75rem] text-zinc-500">Full Trust Gate (G1–G7)</div>
                    <div className="mt-1 text-base font-semibold text-emerald-400 tabular-nums">
                      {benchRun.gate.badCaught}/{benchRun.gate.badTotal} caught
                    </div>
                  </div>
                  <div className="rounded-md border border-zinc-800/80 bg-[#09090b] p-3">
                    <div className="text-[0.75rem] text-zinc-500">Baseline (G1 + G4 only)</div>
                    <div className="mt-1 text-base font-semibold text-amber-400 tabular-nums">
                      {benchRun.baseline.badCaught}/{benchRun.baseline.badTotal} caught
                    </div>
                  </div>
                  <div className="rounded-md border border-zinc-800/80 bg-[#09090b] p-3">
                    <div className="text-[0.75rem] text-zinc-500">False rejects</div>
                    <div className="mt-1 text-base font-semibold text-zinc-100 tabular-nums">
                      {benchRun.gate.falseRejects}/{benchRun.gate.goodTotal}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.75rem] text-zinc-400 tabular-nums">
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
                  <div className="space-y-1 text-[0.75rem] text-zinc-400">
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
              <p className="text-xs text-zinc-500">
                {isBenchRunning
                  ? 'Bench run in progress — polling every 3s…'
                  : 'No completed Bad Patch Bench run yet for this target.'}
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
