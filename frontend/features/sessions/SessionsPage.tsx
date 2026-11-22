import { useEffect, useState } from 'react';
import {
  Activity,
  GitFork,
  MessageSquare,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  securityApi,
  useSecuritySessionEvents,
} from '@/shared/api/securityApi';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { NewSecurityAuditModal } from './NewSecurityAuditModal';
import { SessionChat } from './SessionChat';
import { SessionInspector } from './SessionInspector';
import { SessionList } from './SessionList';

interface SessionsPageProps {
  onOpenNewSession: () => void;
}

export function SessionsPage({ onOpenNewSession }: SessionsPageProps) {
  const [auditModalOpen, setAuditModalOpen] = useState(false);

  const sessions = useWorkforceStore((s) => s.sessions);
  const workers = useWorkforceStore((s) => s.workers);
  const selectedSessionId = useWorkforceStore((s) => s.selectedSessionId);
  const selectSession = useWorkforceStore((s) => s.selectSession);
  const sendSessionMessage = useWorkforceStore((s) => s.sendSessionMessage);

  const security = useWorkforceStore((s) => s.security);
  const hydrateSecuritySession = useWorkforceStore(
    (s) => s.hydrateSecuritySession,
  );
  const ingestSecurityEvent = useWorkforceStore((s) => s.ingestSecurityEvent);
  const setSecuritySseStatus = useWorkforceStore((s) => s.setSecuritySseStatus);
  const showToast = useWorkforceStore((s) => s.showToast);

  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!security.activeSessionId) return;
    let cancelled = false;
    void securityApi
      .getSessionDetail(security.activeSessionId)
      .then((detail) => {
        if (!cancelled) {
          hydrateSecuritySession(detail);
        }
      })
      .catch(() => {
        // Ignore when offline or using mock events
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateSecuritySession, security.activeSessionId]);

  useSecuritySessionEvents(security.activeSessionId, {
    initialCursor: security.lastEventCursor,
    onEvent: ingestSecurityEvent,
    onStatusChange: setSecuritySseStatus,
  });

  async function handleCancelAudit() {
    if (!security.activeSessionId || cancelling) return;
    setCancelling(true);
    try {
      await securityApi.cancelSession(security.activeSessionId);
      const detail = await securityApi.getSessionDetail(security.activeSessionId);
      hydrateSecuritySession(detail);
      showToast(`Cancelled audit session ${security.activeSessionId}.`);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Failed to cancel security audit.',
      );
    } finally {
      setCancelling(false);
    }
  }

  const selected = sessions.find((s) => s.id === selectedSessionId) ?? sessions[0];
  const selectedWorker = selected
    ? workers.find((w) => w.id === selected.workerId)
    : undefined;

  const confirmedVerifications = security.verifications.filter(
    (v) => v.verdict === 'CONFIRMED_EXPLOITABLE',
  );
  const filteredDecoys = security.verifications.filter(
    (v) => v.verdict === 'DISPROVED_FALSE_POSITIVE',
  );
  const unsupportedVerifications = security.verifications.filter(
    (v) => v.verdict === 'UNSUPPORTED_RUNTIME',
  );

  const hasSecurityTelemetry =
    Boolean(security.activeSessionId) ||
    Boolean(security.codeGraph) ||
    security.events.length > 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sessions"
        subtitle="Monitor live AntFlow security audits, Security Graphify paths, and worker telemetry."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAuditModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#4d84ff] bg-[#1b2e4f] px-3.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#243c66]"
            >
              <ShieldCheck className="h-4 w-4 text-[#5a8dee]" />
              New Security Audit
            </button>
            <button
              type="button"
              onClick={onOpenNewSession}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3.5 py-2 text-xs font-semibold text-[#0a1020] hover:bg-[#fb923c]"
            >
              <Plus className="h-4 w-4" />
              New session
            </button>
          </div>
        }
      />

      <NewSecurityAuditModal
        open={auditModalOpen}
        onClose={() => setAuditModalOpen(false)}
      />

      {/* AntFlow Live Security Audit Telemetry (U05 & U10) */}
      {hasSecurityTelemetry && (
        <section className="space-y-4 rounded-2xl border border-[#2a3b59] bg-[#0d1729] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1d2d48] pb-3">
            <div className="flex items-center gap-2.5">
              <Activity className="h-4 w-4 text-[#5a8dee]" />
              <h2 className="text-sm font-semibold text-[#edf3ff]">
                Live AntFlow Audit
                {security.activeSessionId && (
                  <span className="ml-2 font-mono text-xs text-[#8c9eb6]">
                    {security.activeSessionId}
                  </span>
                )}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(security.sessionStatus === 'queued' ||
                security.sessionStatus === 'running') &&
                security.activeSessionId && (
                  <button
                    type="button"
                    disabled={cancelling}
                    onClick={() => void handleCancelAudit()}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <XCircle className="h-3 w-3" />
                    {cancelling ? 'Cancelling…' : 'Cancel Audit'}
                  </button>
                )}
              {security.sessionStatus === 'queued' && (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-amber-200">
                  Queued for Sandbox (Slot #{security.queuePosition ?? 1})
                </span>
              )}
              {security.sessionStatus === 'failed' && (
                <span className="rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-0.5 text-red-200">
                  Audit Failed
                </span>
              )}
              {unsupportedVerifications.length > 0 && (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-amber-200">
                  UNSUPPORTED_RUNTIME (Recon Only)
                </span>
              )}
              {security.sessionStatus === 'completed' &&
                confirmedVerifications.length === 0 &&
                unsupportedVerifications.length === 0 && (
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-200">
                    0 Confirmed Vulns ({filteredDecoys.length} Decoys Filtered)
                  </span>
                )}
              <span className="rounded-full border border-[#2c3f61] bg-[#13223b] px-2.5 py-0.5 font-mono text-[11px] text-[#9db4d4]">
                SSE: {security.sseStatus} · cursor #{security.lastEventCursor}
              </span>
            </div>
          </div>

          {/* Security Knowledge Graph Panel */}
          {security.codeGraph && (
            <div className="rounded-xl border border-[#263858] bg-[#101c33] p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#9cc2ff]">
                  <GitFork className="h-4 w-4" />
                  Security Knowledge Graph ({security.codeGraph.targetId})
                </div>
                <div className="flex flex-wrap gap-2 text-[11px] text-[#8c9eb6]">
                  <span>{security.codeGraph.stats.files} files</span>
                  <span>·</span>
                  <span>{security.codeGraph.stats.symbols} symbols</span>
                  <span>·</span>
                  <span>{security.codeGraph.stats.entrypoints} entrypoints</span>
                  <span>·</span>
                  <span>{security.codeGraph.stats.sinks} sinks</span>
                  <span>·</span>
                  <span>{security.codeGraph.stats.attackPaths} attack paths</span>
                </div>
              </div>

              {security.codeGraph.godNodes.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-[#7e94b5]">
                    God Nodes:
                  </span>
                  {security.codeGraph.godNodes.map((node) => (
                    <span
                      key={node.id}
                      className="rounded-md border border-[#2f456b] bg-[#162745] px-2 py-0.5 font-mono text-[11px] text-[#cfe0fa]"
                    >
                      {node.label} ({node.edges})
                    </span>
                  ))}
                </div>
              )}

              {security.codeGraph.diffBlastRadiusFiles &&
                security.codeGraph.diffBlastRadiusFiles.length > 0 && (
                  <div className="mb-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[#7e94b5]">
                      Diff Blast Radius:
                    </span>
                    {security.codeGraph.diffBlastRadiusFiles.map((file) => (
                      <span
                        key={file}
                        className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-200"
                      >
                        {file}
                      </span>
                    ))}
                  </div>
                )}

              <div className="space-y-2">
                {security.codeGraph.attackPaths.map((path, idx) => (
                  <div
                    key={`${path.entrypoint}-${path.sink}-${idx}`}
                    className="rounded-lg border border-[#243452] bg-[#0b1322] p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                      <span className="rounded bg-[#1e355c] px-1.5 py-0.5 text-[#9cc2ff]">
                        {path.entrypoint}
                      </span>
                      <span className="text-[#6d82a3]">→</span>
                      {path.guards.length > 0 ? (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                          GUARDED_BY: {path.guards.join(', ')}
                        </span>
                      ) : (
                        <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-red-300">
                          NO GUARD
                        </span>
                      )}
                      <span className="text-[#6d82a3]">→</span>
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                        {path.sink}
                      </span>
                    </div>
                    {path.sharedStateWith.length > 0 && (
                      <p className="mt-1 text-[11px] text-amber-300">
                        Shared state contention with:{' '}
                        <span className="font-mono">
                          {path.sharedStateWith.join(', ')}
                        </span>
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 4 Telemetry Cards */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-[#26344c] bg-[#101c33] p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#cfe0fa]">
                <Sparkles className="h-3.5 w-3.5 text-[#5a8dee]" />
                Threat Hypotheses ({security.threatModel?.hypotheses.length ?? 0})
              </div>
              <ul className="space-y-1.5 text-[11px] text-[#9ab0cf]">
                {security.threatModel?.hypotheses.map((h) => (
                  <li key={h.id} className="truncate">
                    <span className="font-mono text-amber-300">[{h.severity}]</span>{' '}
                    {h.title}
                  </li>
                )) ?? <li className="text-[#6d82a3]">Waiting for Recon…</li>}
              </ul>
            </div>

            <div className="rounded-xl border border-[#26344c] bg-[#101c33] p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Filtered Decoys ({filteredDecoys.length})
              </div>
              <ul className="space-y-1.5 text-[11px] text-[#9ab0cf]">
                {filteredDecoys.length > 0 ? (
                  filteredDecoys.map((d) => (
                    <li key={d.hypothesisId} className="truncate">
                      <span className="font-mono text-emerald-300">
                        DISPROVED
                      </span>{' '}
                      {d.hypothesisId}
                    </li>
                  ))
                ) : (
                  <li className="text-[#6d82a3]">No decoys filtered yet.</li>
                )}
              </ul>
            </div>

            <div className="rounded-xl border border-[#26344c] bg-[#101c33] p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-red-300">
                <ShieldAlert className="h-3.5 w-3.5" />
                Confirmed PoC Traces ({confirmedVerifications.length})
              </div>
              <ul className="space-y-1.5 text-[11px] text-[#9ab0cf]">
                {confirmedVerifications.length > 0 ? (
                  confirmedVerifications.map((v) => (
                    <li key={v.hypothesisId} className="truncate">
                      <span className="font-mono text-red-300">RED</span>{' '}
                      {v.hypothesisId}: {v.stateDiffSummary}
                    </li>
                  ))
                ) : (
                  <li className="text-[#6d82a3]">Awaiting Docker PoC runs…</li>
                )}
              </ul>
            </div>

            <div className="rounded-xl border border-[#26344c] bg-[#101c33] p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#cfe0fa]">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Dual Oracle &amp; Advisory ({security.dualOracles.length} /{' '}
                {security.advisoryReviews.length})
              </div>
              <ul className="space-y-1.5 text-[11px] text-[#9ab0cf]">
                {security.dualOracles.map((o) => (
                  <li key={o.findingId} className="truncate">
                    <span
                      className={
                        o.passed
                          ? 'font-mono text-emerald-300'
                          : 'font-mono text-red-300'
                      }
                    >
                      {o.passed ? 'GREEN' : 'RETRY'}
                    </span>{' '}
                    {o.findingId} (retries: {o.retriesUsed})
                  </li>
                ))}
                {security.advisoryReviews.map((r, i) => (
                  <li key={`${r.workerDisplayName}-${i}`} className="truncate text-[#9cc2ff]">
                    [{r.verdict}] {r.workerDisplayName}
                  </li>
                ))}
                {security.dualOracles.length === 0 &&
                  security.advisoryReviews.length === 0 && (
                    <li className="text-[#6d82a3]">Pending Oracle / Reviewer…</li>
                  )}
              </ul>
            </div>
          </div>
        </section>
      )}

      {selected ? (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[270px_minmax(0,1fr)_260px]">
          <SessionList
            sessions={sessions}
            workers={workers}
            selectedSessionId={selected.id}
            onSelectSession={selectSession}
          />
          <SessionChat
            session={selected}
            worker={selectedWorker}
            onSendMessage={sendSessionMessage}
          />
          <div>
            <SessionInspector session={selected} worker={selectedWorker} />
          </div>
        </div>
      ) : (
        <EmptyState
          icon={<MessageSquare className="h-8 w-8" />}
          title="No sessions yet"
          description="Launch a New Security Audit or start a session from a digital worker profile."
        />
      )}
    </div>
  );
}
