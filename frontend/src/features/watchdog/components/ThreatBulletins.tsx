import {
  type ThreatBulletinDto
} from '@/shared/api/securityApi';
import { useAppStore } from '@/store/useAppStore';
import { StatusPill } from '@/shared/ui/StatusPill';

interface ThreatBulletinsProps {
  bulletins: ThreatBulletinDto[];
  openIncident: (incidentId: string) => void;
}

export function ThreatBulletins({
  bulletins,
  openIncident,
}: ThreatBulletinsProps) {
  const openCampaign = useAppStore((state) => state.openCampaign);
  return (
    <section
      data-testid="threat-bulletins-panel"
      className="af-island space-y-3 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <div>
          <h2 className="text-xs font-semibold text-zinc-100">
            Threat Pattern Intelligence &amp; Hunt Campaigns ({bulletins.length})
          </h2>
          <p className="text-[0.75rem] text-zinc-400">
            Zero-token Knowledge Graph pre-filtering across registered targets before opening
            targeted incidents.
          </p>
        </div>
      </div>
      {bulletins.length === 0 ? (
        <p className="text-xs text-zinc-400">
          No threat pattern bulletins hunted yet. Enable Auto-Watchdog or run a preset below.
        </p>
      ) : (
        <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
          {bulletins.map((b) => (
            <div key={b.id} className="space-y-2 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-zinc-100">{b.bulletinKey}</span>
                  <StatusPill status={b.severity} subtle />
                  <span className="font-mono text-[0.7rem] text-zinc-400">{b.cweId}</span>
                </div>
                <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                  {b.sourceKind}
                </span>
              </div>
              <div className="font-medium text-zinc-200">{b.title}</div>
              <p className="text-[0.75rem] text-zinc-400">{b.patternCard.patternSummary}</p>
              {b.huntRuns && b.huntRuns.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {b.huntRuns.map((run) => (
                    <div
                      key={run.id}
                      className="flex items-center gap-2 rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 text-[0.7rem]"
                    >
                      <span className="font-mono text-zinc-300">{run.targetId}</span>
                      <StatusPill status={run.outcome} subtle />
                      {run.campaign &&
                        (run.campaign.campaignId ? (
                          <button
                            type="button"
                            onClick={() => openCampaign({ campaignId: run.campaign!.campaignId! })}
                            className="font-medium text-sky-400 hover:underline"
                          >
                            Campaign →
                          </button>
                        ) : (
                          <span className="text-zinc-500">campaign starting…</span>
                        ))}
                      {[...new Set([...(run.incidentId ? [run.incidentId] : []), ...(run.campaign?.incidentIds ?? [])])].map((incidentId) => (
                        <button
                          key={incidentId}
                          type="button"
                          onClick={() => openIncident(incidentId)}
                          className="font-medium text-sky-400 hover:underline"
                        >
                          Incident →
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
