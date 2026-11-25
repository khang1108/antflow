import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Play, RefreshCw, XCircle } from 'lucide-react';
import { incidentsApi, type IncidentCostResponse, type IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { cn } from '@/shared/lib/cn';
import { AgentTraceBlock } from './blocks/AgentTraceBlock';
import { parseAgentTraces } from './blocks/agentTrace';
import { nextPublishBlock, type PublishBlock } from './blocks/publishBlock';
import { PublishBlockedBanner } from './blocks/PublishBlockedBanner';
import { CveBlock } from './blocks/CveBlock';
import { EvidenceBlock } from './blocks/EvidenceBlock';
import { ImpactBlock } from './blocks/ImpactBlock';
import { RemediationBlock } from './blocks/RemediationBlock';
import { ContainmentBlock } from './blocks/ContainmentBlock';
import { ExposureClock } from './blocks/ExposureClock';
import { RolloutBlock } from './blocks/RolloutBlock';
import { useIncidentShield } from './blocks/useIncidentShield';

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

type CommandTab = 'summary' | 'shield' | 'evidence' | 'trace';

/** Events that change containment, rollouts or metrics: reload the shield panel immediately. */
const SHIELD_EVENT_PREFIXES = ['CONTAINMENT_', 'ROLLOUT_', 'APPROVAL_', 'PR_MERGED', 'INCIDENT_RESOLVED', 'TRUST_GATE_RESULT', 'EXPLOIT_CONFIRMED'];

export function IncidentCommandPage() {
  const selectedIncidentId = useIncidentsStore((s) => s.selectedIncidentId);
  const byId = useIncidentsStore((s) => s.byId);
  const loadingDetail = useIncidentsStore((s) => s.loadingDetail);
  const error = useIncidentsStore((s) => s.error);
  const loadDetail = useIncidentsStore((s) => s.loadDetail);
  const applyEvent = useIncidentsStore((s) => s.applyEvent);
  const setRoute = useWorkforceStore((s) => s.setRoute);

  const [activeTab, setActiveTab] = useState<CommandTab>('summary');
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

  const liveEvents = liveFeed.incidentId === selectedIncidentId ? liveFeed.events : EMPTY_EVENTS;
  const agentTraces = parseAgentTraces(liveFeed.incidentId === selectedIncidentId ? liveFeed.traces : EMPTY_EVENTS);
  const publishBlock = liveFeed.incidentId === selectedIncidentId ? liveFeed.publishBlock : null;
  const [actionNotice, setActionNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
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
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [shieldRefreshKey, setShieldRefreshKey] = useState(0);
  const { shield, reload: reloadShield } = useIncidentShield(selectedIncidentId, shieldRefreshKey);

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
        const startedMs = ev.createdAt ? Date.parse(ev.createdAt) : Number.NaN;
        if (Number.isFinite(startedMs) && nowMs - startedMs > THINKING_TTL_MS) continue;
        activeByKey.set(key, { role, round });
      } else {
        activeByKey.delete(key);
      }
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
        if (SHIELD_EVENT_PREFIXES.some((prefix) => event.eventType.startsWith(prefix))) {
          setShieldRefreshKey((k) => k + 1);
        }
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
      <div className="space-y-4">
        <p className="text-xs text-zinc-400">
          No incident selected. Choose an incident from the Incidents queue.
        </p>
        <Button variant="secondary" onClick={() => setRoute('incidents')}>
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Incidents
        </Button>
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

  const status = detail?.incident.status;
  const canRerun = status === 'received' || status === 'escalated';
  const isTerminal = status !== undefined && TERMINAL_STATUSES.has(status);

  const evidenceCount = detail
    ? detail.evidenceBlock.oracles.length + detail.evidenceBlock.exploitSummaries.length
    : 0;
  const traceCount = agentTraces.length + liveEvents.length;

  // Single priority-ordered notice slot so banners never stack on top of each other.
  const renderPrimaryNotice = () => {
    if (status === 'failed') {
      return (
        <InlineAlert tone="warning" title="Incident failed (final)">
          Stopped on an environment error (Docker, LLM, or GitHub). Fix the cause, then re-import
          the advisory from Signal Sources to open a new incident.
        </InlineAlert>
      );
    }
    if (error || actionError) {
      return <InlineAlert tone="danger">{actionError ?? error}</InlineAlert>;
    }
    if (showPublishBanner && publishBlock && !isTerminal) {
      return (
        <PublishBlockedBanner
          block={publishBlock}
          busy={busyAction}
          onResyncTarget={() => void handleResyncTarget()}
          onRetryPublish={() => void handleRetryPublish()}
        />
      );
    }
    if (shield?.actions.some((a) => a.status === 'pending_approval') && activeTab !== 'shield') {
      return (
        <InlineAlert tone="warning" title="Containment waiting for your approval">
          AntFlow proposed a gateway block rule from the confirmed exploit. Nothing is blocked until a human approves it.{' '}
          <button type="button" className="underline" onClick={() => setActiveTab('shield')}>Review it</button>
        </InlineAlert>
      );
    }
    if (actionNotice) {
      return (
        <InlineAlert tone={actionNotice.tone === 'ok' ? 'success' : 'danger'}>
          {actionNotice.text}
        </InlineAlert>
      );
    }
    if (visibleCostError) {
      return (
        <InlineAlert tone="warning">
          Cost summary unavailable: {visibleCostError}
        </InlineAlert>
      );
    }
    return null;
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="space-y-3 border-b border-zinc-800/80 pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <button
              type="button"
              onClick={() => setRoute('incidents')}
              className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-zinc-500 transition-colors hover:text-zinc-200"
            >
              <ArrowLeft className="h-3 w-3" />
              Incidents
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[1.45rem] font-semibold tracking-tight text-zinc-100">
                {detail?.incident.title ?? 'Incident Command'}
              </h1>
              {status && <StatusPill status={status} />}
              {detail?.incident.severity && (
                <span className="font-mono text-[0.75rem] font-semibold uppercase text-rose-400">
                  {detail.incident.severity}
                </span>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => void loadDetail(selectedIncidentId)}
              disabled={loadingDetail}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingDetail ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            {canRerun && (
              <Button variant="primary" onClick={() => void handleRerun()} disabled={busyAction}>
                <Play className="h-3.5 w-3.5" />
                Re-run
              </Button>
            )}
            {!isTerminal && (
              <Button variant="danger" onClick={() => setClosing((v) => !v)}>
                <XCircle className="h-3.5 w-3.5" />
                Close
              </Button>
            )}
          </div>
        </div>

        {/* Single quiet metadata rail */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-zinc-500 tabular-nums">
          <span className="font-mono text-zinc-400">{selectedIncidentId}</span>
          {detail && (
            <>
              <span>
                Target <span className="font-mono text-zinc-300">{detail.incident.targetId}</span>
              </span>
              <span>
                Source <span className="font-mono uppercase text-zinc-300">{detail.incident.source}</span>
              </span>
            </>
          )}
          {visibleCost && (
            <>
              <span>
                Tokens{' '}
                <span className="font-mono text-zinc-300">
                  {visibleCost.totals.inputTokens.toLocaleString()} in /{' '}
                  {visibleCost.totals.outputTokens.toLocaleString()} out
                </span>
              </span>
              <span>
                Est. Cost{' '}
                <span className="font-mono text-zinc-200">
                  ${visibleCost.totals.estimatedUsd.toFixed(4)}
                </span>
              </span>
              <span>
                Sandbox{' '}
                <span className="font-mono text-zinc-300">
                  {visibleCost.totals.sandboxRuns} runs · {visibleCost.totals.sandboxMs} ms
                </span>
              </span>
            </>
          )}
          {activeThinking && (
            <span className="inline-flex items-center gap-1.5 text-sky-400">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
              Active: {activeThinking.role}
              {activeThinking.round !== undefined ? ` · R${activeThinking.round}` : ''}
            </span>
          )}
        </div>
      </div>

      {/* Single priority notice */}
      {renderPrimaryNotice()}

      {/* Inline close confirmation */}
      {closing && !isTerminal && (
        <form
          onSubmit={(e) => void handleClose(e)}
          className="disclosure-enter flex flex-wrap items-center gap-2 rounded-lg border border-rose-500/30 bg-[#111114] p-3"
        >
          <input
            type="text"
            value={closeReason}
            onChange={(e) => setCloseReason(e.target.value)}
            placeholder="Reason for closing incident (required)"
            className="h-8 min-w-60 flex-1 rounded-md border border-zinc-800 bg-[#09090b] px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
          />
          <Button type="button" variant="ghost" onClick={() => setClosing(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="danger-solid" disabled={busyAction || !closeReason.trim()}>
            Confirm Close
          </Button>
        </form>
      )}

      {/* Segmented tabs to separate summary from deep evidence & live telemetry */}
      <div className="flex items-center gap-1 border-b border-zinc-800/80">
        {(
          [
            { id: 'summary', label: 'Summary & Remediation', count: null },
            { id: 'shield', label: 'Containment & Canary', count: shield ? shield.actions.length + shield.rollouts.length : 0 },
            { id: 'evidence', label: 'Exploit Evidence', count: evidenceCount },
            { id: 'trace', label: 'Agent Trace & Logs', count: traceCount },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'relative flex items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors',
                active ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300',
              )}
            >
              <span>{tab.label}</span>
              {tab.count !== null && tab.count > 0 && (
                <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[0.6875rem] text-zinc-400 tabular-nums">
                  {tab.count}
                </span>
              )}
              {active && (
                <span className="absolute inset-x-0 -bottom-px h-px bg-zinc-100" />
              )}
            </button>
          );
        })}
      </div>

      {!detail ? (
        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-8 text-center text-xs text-zinc-500">
          {loadingDetail ? 'Loading incident command…' : 'Incident detail unavailable.'}
        </div>
      ) : activeTab === 'summary' ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <CveBlock detail={detail} />
            <ImpactBlock detail={detail} />
          </div>
          <RemediationBlock detail={detail} />
        </div>
      ) : activeTab === 'shield' ? (
        <div className="space-y-4">
          {shield?.error && <InlineAlert tone="warning">{shield.error}</InlineAlert>}
          <ExposureClock metrics={shield?.metrics ?? null} />
          <ContainmentBlock merged={detail.incident.status === 'resolved'} actions={shield?.actions ?? []} detectionRules={shield?.detectionRules ?? []} onChanged={() => void reloadShield()} />
          <RolloutBlock rollouts={shield?.rollouts ?? []} onChanged={() => void reloadShield()} />
        </div>
      ) : activeTab === 'evidence' ? (
        <EvidenceBlock detail={detail} />
      ) : (
        <div className="space-y-4">
          {visibleCost && visibleCost.byRole.length > 0 && (
            <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
              <h2 className="mb-2.5 text-xs font-semibold text-zinc-200">Cost by role</h2>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-[0.75rem] text-zinc-400 tabular-nums">
                {visibleCost.byRole.map((bucket) => (
                  <span key={bucket.role}>
                    <span className="text-zinc-500">{bucket.role}:</span>{' '}
                    <span className="text-zinc-200">${bucket.estimatedUsd.toFixed(4)}</span>
                  </span>
                ))}
              </div>
            </section>
          )}

          <AgentTraceBlock traces={agentTraces} />

          {liveEvents.length > 0 ? (
            <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
              <div className="mb-2.5 text-xs font-semibold text-zinc-200">
                Live SSE Events ({liveEvents.length})
              </div>
              <div className="flex max-h-56 flex-col gap-1 overflow-auto font-mono text-[0.75rem] text-zinc-400 tabular-nums">
                {liveEvents.map((ev) => (
                  <div key={ev.sequenceNumber}>
                    <span className="text-zinc-600">#{ev.sequenceNumber}</span> · {ev.eventType}
                  </div>
                ))}
              </div>
            </section>
          ) : (
            agentTraces.length === 0 && (
              <div className="rounded-lg border border-zinc-800 bg-[#111114] p-8 text-center text-xs text-zinc-500">
                No agent traces or live stream events recorded yet.
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
