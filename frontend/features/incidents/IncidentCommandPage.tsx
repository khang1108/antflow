import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, Play, RefreshCw, XCircle } from 'lucide-react';
import { incidentsApi, type IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { CveBlock } from './blocks/CveBlock';
import { EvidenceBlock } from './blocks/EvidenceBlock';
import { ImpactBlock } from './blocks/ImpactBlock';
import { RemediationBlock } from './blocks/RemediationBlock';

export function IncidentCommandPage() {
  const selectedIncidentId = useIncidentsStore((s) => s.selectedIncidentId);
  const byId = useIncidentsStore((s) => s.byId);
  const loadingDetail = useIncidentsStore((s) => s.loadingDetail);
  const error = useIncidentsStore((s) => s.error);
  const loadDetail = useIncidentsStore((s) => s.loadDetail);
  const applyEvent = useIncidentsStore((s) => s.applyEvent);
  const setRoute = useWorkforceStore((s) => s.setRoute);

  const [liveEvents, setLiveEvents] = useState<IncidentStreamEvent[]>([]);
  const [closing, setClosing] = useState(false);
  const [closeReason, setCloseReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const detail = selectedIncidentId ? byId[selectedIncidentId] : undefined;

  useEffect(() => {
    if (!selectedIncidentId) return;
    void loadDetail(selectedIncidentId);

    const stop = incidentsApi.streamEvents(
      selectedIncidentId,
      0,
      (event) => {
        setLiveEvents((prev) => [...prev.slice(-19), event]);
        applyEvent(selectedIncidentId, event);
      },
      () => {
        // SSE stream closed or failed; user can refresh manually
      },
    );

    return () => {
      stop();
    };
  }, [applyEvent, loadDetail, selectedIncidentId]);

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

  const canRerun =
    detail?.incident.status === 'received' || detail?.incident.status === 'escalated';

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
          <button
            type="button"
            onClick={() => setClosing((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
          >
            <XCircle className="h-3.5 w-3.5" />
            Close
          </button>
        </div>
      </div>

      {closing && (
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
