import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  getEffectiveSystemImpact,
  getScopedAssessments,
  matchesAdvisoryFilter,
  sortAdvisoriesBySystemImpact,
  type AdvisoryFilterBucket,
  type AdvisoryRecordSummary,
  type SystemImpactLevel,
} from '@/shared/api/incidentsApi';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';

export interface AdvisoryExplorerPanelProps {
  advisories: AdvisoryRecordSummary[];
  targets: SecurityTargetSummary[];
  onOpenIncident: (incidentId: string) => void;
  initialFilter?: AdvisoryFilterBucket;
  initialSearch?: string;
  initialTargetId?: string;
  initialExpandedAdvisoryId?: string | null;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: AdvisoryFilterBucket; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'actionable', label: 'Actionable' },
  { id: 'queued', label: 'Queued' },
  { id: 'uncalled', label: 'Uncalled' },
  { id: 'dev_only', label: 'Dev / Build Only' },
];

const LEVEL_BADGE_CLASS: Record<SystemImpactLevel, string> = {
  CRITICAL: 'border-rose-400/35 bg-rose-400/12 text-rose-300',
  HIGH: 'border-amber-400/35 bg-amber-400/12 text-amber-300',
  MEDIUM: 'border-amber-400/25 bg-amber-400/8 text-amber-200',
  LOW: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  NONE: 'border-zinc-700/80 bg-zinc-800/70 text-zinc-400',
};

function formatReachabilityTier(tier: string): string {
  switch (tier) {
    case 'entrypoint_reachable':
      return 'Entrypoint Reachable';
    case 'internal_code_called':
      return 'Internal Code Called';
    case 'ungraphable_prod_dep':
      return 'Ungraphable Prod Dep';
    case 'uncalled_prod_dep':
      return 'Uncalled Prod Dep';
    case 'dev_only_dep':
      return 'Dev-Only Dep';
    default:
      return tier.replace(/_/g, ' ');
  }
}

function matchesSearchQuery(advisory: AdvisoryRecordSummary, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;

  if (advisory.advisoryId.toLowerCase().includes(query)) return true;
  if (advisory.packageName.toLowerCase().includes(query)) return true;
  if (advisory.ecosystem.toLowerCase().includes(query)) return true;
  if (advisory.summary?.toLowerCase().includes(query)) return true;
  if ((advisory.aliases ?? []).some((alias) => alias.toLowerCase().includes(query))) return true;

  return (advisory.assessments ?? []).some(
    (assessment) =>
      assessment.targetId.toLowerCase().includes(query) ||
      assessment.packageName.toLowerCase().includes(query) ||
      assessment.rationale.toLowerCase().includes(query) ||
      assessment.matchedEntrypoints.some((ep) => ep.toLowerCase().includes(query)) ||
      assessment.structuralSignals.some((sig) => sig.toLowerCase().includes(query)),
  );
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
    for (const adv of advisories) {
      for (const assessment of adv.assessments ?? []) {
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
    for (const adv of searchedAdvisories) {
      for (const option of FILTER_OPTIONS) {
        if (matchesAdvisoryFilter(adv, option.id, selectedTargetId)) {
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
                className={`rounded-full border px-3 py-1 text-[0.72rem] font-medium transition-colors ${
                  selected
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
          {visibleAdvisories.map((adv) => {
            const isExpanded = expandedAdvisoryId === adv.advisoryId;
            const effectiveImpact = getEffectiveSystemImpact(adv, selectedTargetId);
            const scopedAssessments = getScopedAssessments(adv, selectedTargetId).sort(
              (a, b) => b.systemImpactScore - a.systemImpactScore,
            );
            const fixedVersionsText =
              adv.fixedVersions && adv.fixedVersions.length > 0
                ? adv.fixedVersions.join(', ')
                : 'No fixed version listed';

            return (
              <div
                key={adv.id}
                data-testid={`advisory-row-${adv.advisoryId}`}
                className="py-3 first:pt-1 last:pb-1"
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedAdvisoryId(isExpanded ? null : adv.advisoryId)
                  }
                  className="af-row-capsule flex w-full items-start justify-between gap-3 p-2.5 text-left"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isExpanded ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      )}
                      <span className="font-mono font-semibold text-zinc-100">
                        {adv.advisoryId}
                      </span>
                      <span className="truncate font-mono text-[0.72rem] text-zinc-400">
                        {adv.ecosystem}/{adv.packageName}
                      </span>
                    </div>

                    {adv.summary && (
                      <p className="line-clamp-1 pl-5 text-[0.75rem] text-zinc-400">
                        {adv.summary}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pl-5 pt-0.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium ${LEVEL_BADGE_CLASS[adv.severity]}`}
                      >
                        CVE: {adv.severity}
                        {typeof adv.cvss === 'number' ? ` (${adv.cvss.toFixed(1)})` : ''}
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[0.6875rem] font-medium ${
                          effectiveImpact.level
                            ? LEVEL_BADGE_CLASS[effectiveImpact.level]
                            : 'border-[var(--border-input)] bg-[#18181f] text-zinc-400'
                        }`}
                      >
                        System Impact: {effectiveImpact.level ?? 'Pending'}
                        {typeof effectiveImpact.score === 'number'
                          ? ` (${effectiveImpact.score})`
                          : ''}
                      </span>

                      {scopedAssessments.length > 0 && (
                        <span className="font-mono text-[0.6875rem] text-zinc-400">
                          · {scopedAssessments.length} target(s)
                        </span>
                      )}
                    </div>
                  </div>
                </button>

                {isExpanded && (
                  <div
                    data-testid={`advisory-detail-${adv.advisoryId}`}
                    className="mt-2 ml-4 space-y-2.5 border-l border-dashed border-[#2c2c35] pl-4"
                  >
                    {adv.aliases && adv.aliases.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[0.6875rem] text-zinc-400">
                        <span>Aliases:</span>
                        {adv.aliases.map((alias) => (
                          <span
                            key={alias}
                            className="rounded-full border border-[var(--border-input)] bg-[#16161c] px-2 py-0.5 text-zinc-300"
                          >
                            {alias}
                          </span>
                        ))}
                      </div>
                    )}

                    {scopedAssessments.length === 0 ? (
                      <div className="af-subcard px-3.5 py-2.5 text-[0.75rem] text-zinc-400">
                        No contextual target assessments recorded yet. Run Poll OSV or 1-Click
                        Lookup to evaluate target lockfiles and code graphs.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {scopedAssessments.map((assessment) => (
                          <div
                            key={`${adv.advisoryId}:${assessment.targetId}:${assessment.packageName}`}
                            className="af-subcard space-y-2 p-3.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold text-zinc-100">
                                  {assessment.targetId}
                                </span>
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-mono text-[0.65rem] ${
                                    assessment.dependencyScope === 'dev_only'
                                      ? 'border-zinc-700/70 bg-zinc-800/70 text-zinc-400'
                                      : 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300'
                                  }`}
                                >
                                  {assessment.dependencyScope === 'dev_only'
                                    ? 'dev_only'
                                    : 'prod'}
                                </span>
                                <StatusPill status={assessment.disposition} subtle />
                                <span
                                  className={`rounded-full border px-2 py-0.5 font-mono text-[0.65rem] font-medium ${LEVEL_BADGE_CLASS[assessment.systemImpactLevel]}`}
                                >
                                  {assessment.systemImpactLevel} ({assessment.systemImpactScore})
                                </span>
                              </div>

                              {assessment.incidentId && (
                                <Button
                                  variant="secondary"
                                  size="xs"
                                  onClick={() => onOpenIncident(assessment.incidentId!)}
                                >
                                  Open Incident <ArrowRight className="h-3 w-3" />
                                </Button>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.7rem] text-zinc-300">
                              <span>
                                {assessment.packageName}:{' '}
                                <span className="text-zinc-100">
                                  {assessment.resolvedVersion}
                                </span>{' '}
                                -&gt;{' '}
                                <span className="text-emerald-300">{fixedVersionsText}</span>
                              </span>
                              <span className="text-zinc-400">
                                Tier:{' '}
                                <span className="text-zinc-200">
                                  {formatReachabilityTier(assessment.reachabilityTier)}
                                </span>
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 ${
                                  assessment.hasAuthGuard
                                    ? 'text-emerald-300'
                                    : assessment.reachabilityTier === 'entrypoint_reachable'
                                      ? 'text-rose-300'
                                      : 'text-zinc-400'
                                }`}
                              >
                                {assessment.hasAuthGuard ? (
                                  <>
                                    <ShieldCheck className="h-3 w-3" /> Auth Guarded
                                  </>
                                ) : (
                                  <>
                                    <ShieldAlert className="h-3 w-3" /> No Auth Guard
                                  </>
                                )}
                              </span>
                            </div>

                            {assessment.matchedEntrypoints.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[0.68rem]">
                                <span className="text-zinc-400">Entrypoints:</span>
                                {assessment.matchedEntrypoints.map((ep) => (
                                  <span
                                    key={ep}
                                    className="rounded-full border border-sky-400/25 bg-sky-400/10 px-2 py-0.5 text-sky-300"
                                  >
                                    {ep}
                                  </span>
                                ))}
                              </div>
                            )}

                            {assessment.structuralSignals.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[0.68rem]">
                                <span className="text-zinc-400">Signals:</span>
                                {assessment.structuralSignals.map((signal) => (
                                  <span
                                    key={signal}
                                    className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2 py-0.5 text-zinc-300"
                                  >
                                    {signal}
                                  </span>
                                ))}
                              </div>
                            )}

                            {assessment.rationale && (
                              <p className="text-[0.75rem] leading-relaxed text-zinc-300">
                                {assessment.rationale}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
