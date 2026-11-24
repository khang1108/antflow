import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Cpu,
  DollarSign,
  Play,
  RefreshCw,
  TerminalSquare,
  XCircle,
} from 'lucide-react';
import { incidentsApi, type IncidentCostResponse, type IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { AgentTraceBlock } from './blocks/AgentTraceBlock';
import { parseAgentTraces } from './blocks/agentTrace';
import { nextPublishBlock, type PublishBlock } from './blocks/publishBlock';
import { PublishBlockedBanner } from './blocks/PublishBlockedBanner';
import { CveBlock } from './blocks/CveBlock';
import { EvidenceBlock } from './blocks/EvidenceBlock';
import { ImpactBlock } from './blocks/ImpactBlock';
import { RemediationBlock } from './blocks/RemediationBlock';

/** Statuses with no outgoing transitions in the incident state machine. */
const TERMINAL_STATUSES: ReadonlySet<string> = new Set([
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'not_exploitable',
  'resolved',
  'failed',
  'cancelled',
]);

const EMPTY_EVENTS: IncidentStreamEvent[] = [];
const THINKING_TTL_MS = 5 * 60 * 1000;

export function IncidentCommandPage() {
  const selectedIncidentId = useIncidentsStore((s) => s.selectedIncidentId);
  const byId = useIncidentsStore((s) => s.byId);
  const loadingDetail = useIncidentsStore((s) => s.loadingDetail);
  const error = useIncidentsStore((s) => s.error);
  const loadDetail = useIncidentsStore((s) => s.loadDetail);
  const applyEvent = useIncidentsStore((s) => s.applyEvent);
  const setRoute = useWorkforceStore((s) => s.setRoute);

  const [liveFeed, setLiveFeed] = useState<{
    incidentId: string;
    events: IncidentStreamEvent[];
    traces: IncidentStreamEvent[];
    publishBlock: PublishBlock | null;
  }>({
    incidentId: '',
    events: [],
    traces: [],
    publishBlock: null,
  });
  // Events from a previously selected incident are never shown.
  const liveEvents = liveFeed.incidentId === selectedIncidentId ? liveFeed.events : EMPTY_EVENTS;
  const agentTraces = parseAgentTraces(liveFeed.incidentId === selectedIncidentId ? liveFeed.traces : EMPTY_EVENTS);
  const publishBlock = liveFeed.incidentId === selectedIncidentId ? liveFeed.publishBlock : null;
  // One transient message per banner action; it replaces the banner instead of stacking under it.
  const [actionNotice, setActionNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  // The banner stays hidden after an action until a publish failure with a different reason arrives.
  const [dismissedPublishReason, setDismissedPublishReason] = useState<string | null>(null);
  const showPublishBanner = publishBlock !== null && publishBlock.reason !== dismissedPublishReason;

  useEffect(() => {
    if (!actionNotice) return;
    const timer = window.setTimeout(() => setActionNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [actionNotice]);
  const [costSummary, setCostSummary] = useState<IncidentCostResponse | null>(null);
  const [closing, setClosing] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [costError, setCostError] = useState<{ incidentId: string; message: string } | null>(null);
  // Ticks so a "Thinking" pill whose FINISHED event never arrived expires on its own.
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const detail = selectedIncidentId ? byId[selectedIncidentId] : undefined;
  const visibleCost =
    costSummary && costSummary.incidentId === selectedIncidentId ? costSummary : null;
  const visibleCostError =
    costError && costError.incidentId === selectedIncidentId ? costError.message : null;
  const activeThinking = (() => {
    const activeByKey = new Map<string, { role: string; round?: number }>();
    for (const ev of liveEvents) {
      if (ev.eventType !== 'AGENT_THINKING_STARTED' && ev.eventType !== 'AGENT_THINKING_FINISHED') continue;
      const payload = ev.payload ?? {};
      const role = typeof payload.role === 'string' ? payload.role : 'agent';
      const round = typeof payload.round === 'number' ? payload.round : undefined;
      const key = `${role}:${typeof payload.findingKey === 'string' ? payload.findingKey : ''}:${round ?? ''}`;
      if (ev.eventType === 'AGENT_THINKING_STARTED') {
        // A STARTED older than the TTL with no FINISHED (e.g. lost across a replay) is stale: ignore it.
        const startedMs = ev.createdAt ? Date.parse(ev.createdAt) : Number.NaN;
        if (Number.isFinite(startedMs) && nowMs - startedMs > THINKING_TTL_MS) continue;
        activeByKey.set(key, { role, round });
      }
      else activeByKey.delete(key);
    }
    const items = [...activeByKey.values()];
    return items.length > 0 ? items[items.length - 1] : null;
  })();

  const fetchCost = useCallback(async (incidentId: string) => {
    try {
      const next = await incidentsApi.getCost(incidentId);
      setCostSummary(next);
      setCostError(null);
    } catch (err) {
      setCostError({
        incidentId,
        message: err instanceof Error ? err.message : 'Unable to load cost',
      });
    }
  }, []);

  useEffect(() => {
    if (!selectedIncidentId) return;
    void loadDetail(selectedIncidentId);
    let cancelled = false;
    void (async () => {
      try {
        const next = await incidentsApi.getCost(selectedIncidentId);
        if (cancelled) return;
        setCostSummary(next);
        setCostError(null);
      } catch (err) {
        if (cancelled) return;
        setCostError({
          incidentId: selectedIncidentId,
          message: err instanceof Error ? err.message : 'Unable to load cost',
        });
      }
    })();

    // Blocks (digest, exposure, oracle, rounds, PR link) only change server-side, so any pipeline
    // event triggers one debounced detail reload (the initial cursor=0 replay collapses into one).
    let refreshTimer: number | undefined;
    const scheduleRefresh = () => {
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        void loadDetail(selectedIncidentId);
        void fetchCost(selectedIncidentId);
      }, 500);
    };

    const stop = incidentsApi.streamEvents(
      selectedIncidentId,
      0,
      (event) => {
        setLiveFeed((prev) => {
          const same = prev.incidentId === selectedIncidentId;
          const traces = same ? prev.traces : [];
          return {
            incidentId: selectedIncidentId,
            events: [...(same ? prev.events : []).slice(-19), event],
            traces: event.eventType === 'AGENT_ATTEMPT_TRACE' ? [...traces, event] : traces,
            publishBlock: nextPublishBlock(same ? prev.publishBlock : null, event),
          };
        });
        applyEvent(selectedIncidentId, event);
        if (event.eventType === 'COST_RECORDED') {
          void fetchCost(selectedIncidentId);
        }
        if (!event.eventType.startsWith('NOTIFICATION_')) scheduleRefresh();
      },
      () => {
        // SSE stream closed or failed; user can refresh manually
      },
    );

    return () => {
      cancelled = true;
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      stop();
    };
  }, [applyEvent, fetchCost, loadDetail, selectedIncidentId]);

  if (!selectedIncidentId) {
    return (
      <div className="mx-auto flex max-w-3xl flex-col items-start gap-4 p-6 text-xs text-slate-300">
        <p>No incident selected. Choose an incident from the Incidents list.</p>
        <button
          type="button"
          onClick={() => setRoute('incidents')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 font-medium text-slate-950 hover:bg-sky-400"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Incidents
        </button>
      </div>
    );
  }

  const handleRerun = async () => {
    setActionError(null);
    setBusyAction(true);
    try {
      await incidentsApi.rerun(selectedIncidentId);
      await loadDetail(selectedIncidentId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to re-run incident');
    } finally {
      setBusyAction(false);
    }
  };

  const handleResyncTarget = async () => {
    if (!detail) return;
    setDismissedPublishReason(publishBlock?.reason ?? null);
    setBusyAction(true);
    try {
      const target = await incidentsApi.resyncTarget(detail.incident.targetId);
      setActionNotice(
        target.githubRepo
          ? { tone: 'ok', text: `Target re-synced: ${target.githubRepo} (base ${target.baseBranch}).` }
          : { tone: 'error', text: 'Target re-synced, but its manifest still declares no githubRepo.' },
      );
    } catch (err) {
      setActionNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to re-sync target' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRetryPublish = async () => {
    setBusyAction(true);
    try {
      const result = await incidentsApi.publish(selectedIncidentId);
      const reasons = result.failures.map((failure) => failure.reason);
      // A failure with the same reason as the banner stays hidden; a new reason brings the banner back.
      setDismissedPublishReason(reasons[0] ?? publishBlock?.reason ?? null);
      setActionNotice(
        reasons.length > 0
          ? { tone: 'error', text: `Publish failed: ${reasons.join('; ')}` }
          : { tone: 'ok', text: 'Publish done: a Draft PR was opened or an approval was requested.' },
      );
      await loadDetail(selectedIncidentId);
    } catch (err) {
      setDismissedPublishReason(publishBlock?.reason ?? null);
      setActionNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to retry publish' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closeReason.trim()) return;
    setActionError(null);
    setBusyAction(true);
    try {
      await incidentsApi.close(selectedIncidentId, closeReason.trim());
      setClosing(false);
      setCloseReason('');
      await loadDetail(selectedIncidentId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to close incident');
    } finally {
      setBusyAction(false);
    }
  };

  // Spec §6.4: re-run is only for incidents not yet started or escalated; terminal states
  // (incl. `failed`, state machine I-1) cannot be re-run or closed.
  const status = detail?.incident.status;
  const canRerun = status === 'received' || status === 'escalated';
  const isTerminal = status !== undefined && TERMINAL_STATUSES.has(status);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 p-6 text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#0c1424]/90 px-5 py-4 shadow-lg shadow-black/20">
        <div className="flex items-center gap-3.5">
          <button
            type="button"
            onClick={() => setRoute('incidents')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Incidents
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-white">
                {detail?.incident.title ?? 'Incident Command'}
              </h1>
              {detail?.incident.severity && (
                <span className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-rose-300 ring-1 ring-rose-500/30">
                  {detail.incident.severity}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-slate-400">
              <span>{selectedIncidentId}</span>
              {detail && (
                <>
                  <span>·</span>
                  <span>source: {detail.incident.source}</span>
                  <span>·</span>
                  <span>target: {detail.incident.targetId}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDetail(selectedIncidentId)}
            disabled={loadingDetail}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingDetail ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canRerun && (
            <button
              type="button"
              onClick={() => void handleRerun()}
              disabled={busyAction}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              Re-run
            </button>
          )}
          {!isTerminal && (
            <button
              type="button"
              onClick={() => setClosing((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
            >
              <XCircle className="h-3.5 w-3.5" />
              Close
            </button>
          )}
        </div>
      </div>

      {showPublishBanner && publishBlock && !isTerminal && (
        <PublishBlockedBanner
          block={publishBlock}
          busy={busyAction}
          onResyncTarget={() => void handleResyncTarget()}
          onRetryPublish={() => void handleRetryPublish()}
        />
      )}

      {actionNotice && (
        <div
          role="status"
          className={`rounded-xl border p-3 text-xs ${
            actionNotice.tone === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {actionNotice.text}
        </div>
      )}

      {status === 'failed' && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          This incident failed on an environment error (Docker, LLM or GitHub) and is final. Fix
          the cause, then re-import the advisory from Signal Sources to open a new incident.
        </div>
      )}

      {closing && !isTerminal && (
        <form
          onSubmit={(e) => void handleClose(e)}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/5 p-3"
        >
          <input
            type="text"
            value={closeReason}
            onChange={(e) => setCloseReason(e.target.value)}
            placeholder="Reason for closing incident (required)"
            className="min-w-64 flex-1 rounded-lg border border-white/10 bg-[#080e1a] px-3 py-1.5 text-xs text-white placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={busyAction || !closeReason.trim()}
            className="rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-400 disabled:opacity-50"
          >
            Confirm Close
          </button>
        </form>
      )}

      {(error || actionError) && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{actionError ?? error}</span>
        </div>
      )}

      {visibleCostError && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-[11px] text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>Cost summary unavailable: {visibleCostError}</span>
        </div>
      )}

      {visibleCost && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0d1526] px-4 py-2.5 text-xs text-slate-300">
          <div className="flex flex-wrap items-center gap-4 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5 text-cyan-400" />
              <span className="text-slate-400">Tokens:</span>
              <strong className="text-white">
                {visibleCost.totals.inputTokens.toLocaleString()} in /{' '}
                {visibleCost.totals.outputTokens.toLocaleString()} out
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-slate-400">Est. Cost:</span>
              <strong className="font-mono text-emerald-300">
                ${visibleCost.totals.estimatedUsd.toFixed(4)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <TerminalSquare className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-slate-400">Sandbox:</span>
              <strong className="text-white">
                {visibleCost.totals.sandboxRuns} runs · {visibleCost.totals.sandboxMs} ms
              </strong>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeThinking && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
                <Activity className="h-3 w-3 animate-pulse" />
                Thinking: {activeThinking.role}
                {activeThinking.round !== undefined ? ` · R${activeThinking.round}` : ''}
              </span>
            )}
            {visibleCost.byRole.map((bucket) => (
              <span
                key={bucket.role}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-300"
              >
                {bucket.role}: ${bucket.estimatedUsd.toFixed(4)}
              </span>
            ))}
          </div>
        </div>
      )}

      {!detail ? (
        <div className="rounded-xl border border-white/10 bg-[#0d1526] p-8 text-center text-xs text-slate-400">
          {loadingDetail ? 'Loading incident command…' : 'Incident detail unavailable.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <CveBlock detail={detail} />
          <ImpactBlock detail={detail} />
          <EvidenceBlock detail={detail} />
          <RemediationBlock detail={detail} />
        </div>
      )}

      <AgentTraceBlock traces={agentTraces} />

      {liveEvents.length > 0 && (
        <div className="rounded-xl border border-white/10 bg-[#0d1526] p-4">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Live SSE Events
          </div>
          <div className="flex max-h-32 flex-col gap-1 overflow-auto font-mono text-[11px] text-slate-300">
            {liveEvents.map((ev) => (
              <div key={ev.sequenceNumber}>
                #{ev.sequenceNumber} · {ev.eventType}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
