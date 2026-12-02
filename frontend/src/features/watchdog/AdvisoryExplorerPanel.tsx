import { AdvisoryRows } from '@/features/watchdog/explorer/AdvisoryRows';
import { FILTER_OPTIONS, matchesSearchQuery } from '@/features/watchdog/model/advisoryExplorer';
import {
  matchesAdvisoryFilter,
  sortAdvisoriesBySystemImpact,
  type AdvisoryFilterBucket,
  type AdvisoryRecordSummary
} from '@/shared/api/incidentsApi';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  Search
} from 'lucide-react';
import { useMemo, useState } from 'react';

export interface AdvisoryExplorerPanelProps {
  advisories: AdvisoryRecordSummary[];
  targets: SecurityTargetSummary[];
  onOpenIncident: (incidentId: string) => void;
  initialFilter?: AdvisoryFilterBucket;
  initialSearch?: string;
  initialTargetId?: string;
  initialExpandedAdvisoryId?: string | null;
}

export function AdvisoryExplorerPanel({
  advisories,
  targets,
  onOpenIncident,
  initialFilter = 'all',
  initialSearch = '',
  initialTargetId = 'all',
  initialExpandedAdvisoryId = null,
}: AdvisoryExplorerPanelProps) {
  const [activeFilter, setActiveFilter] = useState<AdvisoryFilterBucket>(initialFilter);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [selectedTargetId, setSelectedTargetId] = useState(initialTargetId);
  const [expandedAdvisoryId, setExpandedAdvisoryId] = useState<string | null>(
    initialExpandedAdvisoryId,
  );

  const availableTargetIds = useMemo(() => {
    const ids = new Set<string>(targets.map((t) => t.targetId));
    for(const adv of advisories) {
      for(const assessment of adv.assessments ?? []) {
        ids.add(assessment.targetId);
      }
    }
    return Array.from(ids).sort();
  }, [targets, advisories]);

  const searchedAdvisories = useMemo(
    () => advisories.filter((adv) => matchesSearchQuery(adv, searchQuery)),
    [advisories, searchQuery],
  );

  const filterCounts = useMemo(() => {
    const counts: Record<AdvisoryFilterBucket, number> = {
      all: 0,
      actionable: 0,
      queued: 0,
      uncalled: 0,
      dev_only: 0,
    };
    for(const adv of searchedAdvisories) {
      for(const option of FILTER_OPTIONS) {
        if(matchesAdvisoryFilter(adv, option.id, selectedTargetId)) {
          counts[option.id] += 1;
        }
      }
    }
    return counts;
  }, [searchedAdvisories, selectedTargetId]);

  const visibleAdvisories = useMemo(() => {
    const filtered = searchedAdvisories.filter((adv) =>
      matchesAdvisoryFilter(adv, activeFilter, selectedTargetId),
    );
    return sortAdvisoriesBySystemImpact(filtered, selectedTargetId);
  }, [searchedAdvisories, activeFilter, selectedTargetId]);

  return (
    <section
      data-testid="advisory-explorer-panel"
      className="af-island space-y-4 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <div>
          <h2 className="text-xs font-semibold text-zinc-100">
            Advisory Explorer ({visibleAdvisories.length} / {advisories.length})
          </h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-400">
            Ranked by contextual system impact across production lockfiles &amp; CPG reachability.
          </p>
        </div>

        <select
          aria-label="Filter advisories by target"
          value={selectedTargetId}
          onChange={(e) => setSelectedTargetId(e.target.value)}
          className="af-capsule-select h-8 font-mono text-[0.72rem]"
        >
          <option value="all">All targets</option>
          {availableTargetIds.map((targetId) => (
            <option key={targetId} value={targetId}>
              {targetId}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            aria-label="Search advisories"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search CVE, GHSA, package, entrypoint, rationale…"
            className="af-capsule-input w-full pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Advisory filter pills">
          {FILTER_OPTIONS.map((option) => {
            const selected = activeFilter === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setActiveFilter(option.id)}
                className={`rounded-full border px-3 py-1 text-[0.72rem] font-medium transition-colors ${selected
                  ? 'border-zinc-100 bg-zinc-100 font-semibold text-zinc-950'
                  : 'border-[var(--border-input)] bg-[#16161c] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                  }`}
              >
                {option.label} ({filterCounts[option.id]})
              </button>
            );
          })}
        </div>
      </div>

      {visibleAdvisories.length === 0 ? (
        <p className="py-3 text-xs text-zinc-400">
          {advisories.length === 0
            ? 'No advisories imported or matched yet.'
            : 'No advisories match the current filter criteria.'}
        </p>
      ) : (
        <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)] text-xs">
          <AdvisoryRows
            visibleAdvisories={visibleAdvisories}
            expandedAdvisoryId={expandedAdvisoryId}
            selectedTargetId={selectedTargetId}
            setExpandedAdvisoryId={setExpandedAdvisoryId}
            onOpenIncident={onOpenIncident}
          />
        </div>
      )}
    </section>
  );
}
