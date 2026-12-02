import {
  type AdvisoryFilterBucket,
  type AdvisoryRecordSummary,
  type SystemImpactLevel
} from '@/shared/api/incidentsApi';

export const FILTER_OPTIONS: ReadonlyArray<{ id: AdvisoryFilterBucket; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'actionable', label: 'Actionable' },
  { id: 'queued', label: 'Queued' },
  { id: 'uncalled', label: 'Uncalled' },
  { id: 'dev_only', label: 'Dev / Build Only' },
];

export const LEVEL_BADGE_CLASS: Record<SystemImpactLevel, string> = {
  CRITICAL: 'border-rose-400/35 bg-rose-400/12 text-rose-300',
  HIGH: 'border-amber-400/35 bg-amber-400/12 text-amber-300',
  MEDIUM: 'border-amber-400/25 bg-amber-400/8 text-amber-200',
  LOW: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  NONE: 'border-zinc-700/80 bg-zinc-800/70 text-zinc-400',
};

export function formatReachabilityTier(tier: string): string {
  switch(tier) {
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

export function matchesSearchQuery(advisory: AdvisoryRecordSummary, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if(!query) return true;

  if(advisory.advisoryId.toLowerCase().includes(query)) return true;
  if(advisory.packageName.toLowerCase().includes(query)) return true;
  if(advisory.ecosystem.toLowerCase().includes(query)) return true;
  if(advisory.summary?.toLowerCase().includes(query)) return true;
  if((advisory.aliases ?? []).some((alias) => alias.toLowerCase().includes(query))) return true;

  return (advisory.assessments ?? []).some(
    (assessment) =>
      assessment.targetId.toLowerCase().includes(query) ||
      assessment.packageName.toLowerCase().includes(query) ||
      assessment.rationale.toLowerCase().includes(query) ||
      assessment.matchedEntrypoints.some((ep) => ep.toLowerCase().includes(query)) ||
      assessment.structuralSignals.some((sig) => sig.toLowerCase().includes(query)),
  );
}
