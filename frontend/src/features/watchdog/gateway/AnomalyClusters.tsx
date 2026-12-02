import { extractEvidencePills } from '@/features/watchdog/model/anomalyEvidence';
import type { AnomalyClusterDto } from '@/shared/api/shieldApi';
import {
  extractAnomalyTriageRationale
} from '@/shared/api/shieldApi';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import { ArrowRight, RefreshCw } from 'lucide-react';

interface AnomalyClustersProps {
  anomalies: AnomalyClusterDto[];
  retriageBusyId: string | null;
  isOrgAdmin: boolean;
  handleRetriage: (clusterId: string) => Promise<void>;
  onOpenIncident: (incidentId: string) => void;
}

export function AnomalyClusters({
  anomalies,
  retriageBusyId,
  isOrgAdmin,
  handleRetriage,
  onOpenIncident,
}: AnomalyClustersProps) {
  return (
    <div className="border-t border-dashed border-[var(--border-subtle-strong)] pt-3" data-testid="anomaly-clusters">
      <div className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">
        Flow C Anomaly Clusters ({anomalies.length})
      </div>
      {anomalies.length === 0 ? (
        <p className="text-[0.75rem] text-zinc-400">No runtime anomaly clusters detected yet.</p>
      ) : (
        <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)] text-xs">
          {anomalies.map((cluster) => {
            const evidencePills = extractEvidencePills(cluster.evidence);
            const triageRationale = extractAnomalyTriageRationale(cluster.triage);
            const triageCwe =
              cluster.triage && typeof cluster.triage.cweId === 'string'
                ? cluster.triage.cweId
                : null;
            const isRetriaging = retriageBusyId === cluster.id;

            return (
              <div
                key={cluster.id}
                data-testid={`anomaly-cluster-${cluster.id}`}
                className="flex flex-wrap items-start justify-between gap-3 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill status={cluster.kind} subtle />
                    <span className="font-mono text-[0.75rem] text-zinc-300">
                      {cluster.path}
                    </span>
                    <StatusPill status={cluster.triageLabel ?? cluster.status} subtle />
                    {triageCwe && (
                      <span className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2 py-0.5 font-mono text-[0.65rem] text-zinc-400">
                        {triageCwe}
                      </span>
                    )}
                  </div>
                  {evidencePills.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 font-mono text-[0.68rem]">
                      {evidencePills.map((pill) => (
                        <span
                          key={pill}
                          className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2 py-0.5 text-zinc-300"
                        >
                          {pill}
                        </span>
                      ))}
                    </div>
                  )}
                  {triageRationale && (
                    <p
                      data-testid={`anomaly-rationale-${cluster.id}`}
                      className="text-[0.75rem] leading-relaxed text-zinc-300"
                    >
                      <span className="font-medium text-zinc-400">AI Triage:</span>{' '}
                      {triageRationale}
                    </p>
                  )}
                  <div className="font-mono text-[0.6875rem] text-zinc-400 tabular-nums">
                    {cluster.eventCount} events · last seen{' '}
                    {new Date(cluster.lastSeenAt).toLocaleTimeString()}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    variant="secondary"
                    size="xs"
                    disabled={!isOrgAdmin || isRetriaging}
                    title={
                      isOrgAdmin
                        ? 'Re-run AI triage on this anomaly cluster'
                        : 'org_admin required'
                    }
                    onClick={() => void handleRetriage(cluster.id)}
                  >
                    <RefreshCw className={`h-3 w-3 ${isRetriaging ? 'animate-spin' : ''}`} />
                    {isRetriaging ? 'Re-triaging…' : 'Re-triage'}
                  </Button>
                  {cluster.incidentId && (
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => onOpenIncident(cluster.incidentId!)}
                    >
                      Open <ArrowRight className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
