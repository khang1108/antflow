import { useEffect, useState } from 'react';
import { ArrowRight, ScanSearch } from 'lucide-react';
import { securityApi, type AuditRunDto } from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useWorkforceStore } from '@/store/useWorkforceStore';

const POLL_MS = 3000;

const SEVERITY_CLASS: Record<string, string> = {
  CRITICAL: 'text-rose-400',
  HIGH: 'text-orange-400',
  MEDIUM: 'text-amber-300',
  LOW: 'text-zinc-400',
};

function formatRunOptionLabel(run: AuditRunDto): string {
  const parsed = new Date(run.startedAt);
  const stamp = Number.isNaN(parsed.getTime())
    ? run.startedAt
    : parsed.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
  return `${run.targetId} · ${run.auditScope} · ${run.status} (${stamp})`;
}

function mergeAuditRun(list: AuditRunDto[], updated: AuditRunDto): AuditRunDto[] {
  const idx = list.findIndex((item) => item.id === updated.id);
  if (idx === -1) return [updated, ...list];
  const next = [...list];
  next[idx] = updated;
  return next;
}

export interface AuditRunPanelProps {
  /** The run to follow; when null the most recent run of the org is shown. */
  auditRunId: string | null;
  onOpenIncident: (incidentId: string) => void;
  onViewAuditIncidents: () => void;
  initialRuns?: AuditRunDto[];
  initialSelectedRunId?: string | null;
}

/** Follows code audit runs (Flow B) and lets operators switch across recent manual/scheduled runs. */
export function AuditRunPanel({
  auditRunId,
  onOpenIncident,
  onViewAuditIncidents,
  initialRuns = [],
  initialSelectedRunId = null,
}: AuditRunPanelProps) {
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  const [recentRuns, setRecentRuns] = useState<AuditRunDto[]>(initialRuns);
  const [selectedOverride, setSelectedOverride] = useState<{
    forPropId: string | null;
    runId: string;
  } | null>(
    initialSelectedRunId ? { forPropId: auditRunId, runId: initialSelectedRunId } : null,
  );
  const [error, setError] = useState<string | null>(null);

  const activeRunId =
    (selectedOverride && selectedOverride.forPropId === auditRunId
      ? selectedOverride.runId
      : null) ??
    auditRunId ??
    recentRuns[0]?.id ??
    null;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      try {
        const listRes = await securityApi.listAudits(10);
        if (cancelled) return;
        let nextRuns = listRes.auditRuns;

        const targetIdToFollow =
          (selectedOverride && selectedOverride.forPropId === auditRunId
            ? selectedOverride.runId
            : null) ??
          auditRunId ??
          nextRuns[0]?.id ??
          null;

        let active = targetIdToFollow
          ? nextRuns.find((item) => item.id === targetIdToFollow) ?? null
          : null;

        if (targetIdToFollow && (!active || active.status === 'running')) {
          const detail = await securityApi.getAudit(targetIdToFollow);
          if (cancelled) return;
          active = detail;
          nextRuns = mergeAuditRun(nextRuns, detail);
        }

        setRecentRuns(nextRuns);
        setError(null);
        if (active?.status === 'running') {
          timer = setTimeout(() => void load(), POLL_MS);
        }
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to load the audit run');
        timer = setTimeout(() => void load(), POLL_MS * 2);
      }
    };

    void load();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [auditRunId, selectedOverride]);

  const run = activeRunId
    ? recentRuns.find((item) => item.id === activeRunId) ?? recentRuns[0] ?? null
    : recentRuns[0] ?? null;

  if (!run) {
    return error && auditRunId ? <InlineAlert tone="danger">Audit run: {error}</InlineAlert> : null;
  }

  const tokens = run.inputTokens + run.outputTokens;
  return (
    <section data-testid="audit-run-panel" className="af-island space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <ScanSearch className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <h2 className="truncate text-xs font-semibold text-zinc-100">
            Code Audit · <span className="font-mono">{run.targetId}</span>
          </h2>
          <StatusPill status={run.status} subtle />
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[0.6875rem] text-zinc-400">
          <Button size="xs" variant="secondary" onClick={() => openCampaign({ targetId: run.targetId })}>Repository campaigns ↗</Button>
          {recentRuns.length > 0 && (
            <select
              aria-label="Select code audit run"
              value={run.id}
              onChange={(e) =>
                setSelectedOverride({ forPropId: auditRunId, runId: e.target.value })
              }
              className="af-capsule-select h-7 max-w-[18rem] font-mono text-[0.7rem] text-zinc-200"
            >
              {recentRuns.map((item) => (
                <option key={item.id} value={item.id}>
                  {formatRunOptionLabel(item)}
                </option>
              ))}
            </select>
          )}
          {run.headCommit && <span title="Audited commit">@{run.headCommit.slice(0, 8)}</span>}
          {run.modelId && <span>{run.modelId}</span>}
          {tokens > 0 && <span className="tabular-nums">{tokens.toLocaleString()} tok</span>}
          {run.estimatedUsd !== null && run.estimatedUsd > 0 && (
            <span className="tabular-nums">${run.estimatedUsd.toFixed(3)}</span>
          )}
        </div>
      </div>

      {run.status === 'running' && (
        <p className="text-xs text-zinc-400">
          The red team is working through the applicable playbooks against a sandboxed copy of the target…
        </p>
      )}
      {run.status === 'unsupported_runtime' && (
        <p className="text-xs text-amber-400">
          Unsupported runtime: no hypotheses can be exploited or patched, so no incident was opened.
        </p>
      )}
      {run.status === 'inconclusive' && (
        <InlineAlert tone="warning">
          Inconclusive — nothing was confirmed, but not every playbook cell has evidence, so this is not a
          clean result. {run.error}
        </InlineAlert>
      )}
      {run.status === 'failed' && (
        <InlineAlert tone="danger">{run.error ?? 'Audit failed'}</InlineAlert>
      )}

      {run.hypotheses.length > 0 && (
        <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)] text-xs">
          {run.hypotheses.map((hypothesis, index) => {
            const incidentId = run.incidentIds[index];
            return (
              <div
                key={`${hypothesis.id}-${index}`}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-[0.6875rem] font-semibold ${SEVERITY_CLASS[hypothesis.severity] ?? ''}`}
                    >
                      {hypothesis.severity}
                    </span>
                    <span className="truncate text-zinc-100">{hypothesis.title}</span>
                  </div>
                  <div className="truncate pl-0.5 font-mono text-[0.6875rem] text-zinc-400">
                    {hypothesis.cweId} · {hypothesis.affectedFiles.join(', ')}
                  </div>
                </div>
                {incidentId && (
                  <Button variant="secondary" size="xs" onClick={() => onOpenIncident(incidentId)}>
                    Open <ArrowRight className="h-3 w-3" />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {run.status === 'completed' && (
        <div className="flex items-center justify-between gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3 text-xs text-zinc-400">
          <span>
            {run.incidentIds.length} incident(s) opened · queued for Red Team exploit, most severe
            first
          </span>
          {run.incidentIds.length > 0 && (
            <Button variant="secondary" size="xs" onClick={onViewAuditIncidents}>
              View audit incidents <ArrowRight className="h-3 w-3" />
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
