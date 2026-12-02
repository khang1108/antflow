import { type AdvisorySeverity } from '@contracts/index';
import type { SystemImpactLevel, AdvisoryAssessment, AdvisoryRecordSummary, AdvisoryFilterBucket } from './advisorySchemas';

export const SYSTEM_IMPACT_RANK: Record<SystemImpactLevel, number> = {
  CRITICAL: 5,
  HIGH: 4,
  MEDIUM: 3,
  LOW: 2,
  NONE: 1,
};

export const SYSTEM_IMPACT_FALLBACK_SCORE: Record<SystemImpactLevel, number> = {
  CRITICAL: 90,
  HIGH: 70,
  MEDIUM: 50,
  LOW: 25,
  NONE: 5,
};

export const SEVERITY_RANK: Record<AdvisorySeverity, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

export function getAssessmentBucket(
  assessment: AdvisoryAssessment,
): Exclude<AdvisoryFilterBucket, 'all'> {
  if (assessment.disposition === 'queued_by_impact') return 'queued';
  if (
    assessment.disposition === 'filtered_dev_only' ||
    assessment.dependencyScope === 'dev_only' ||
    assessment.reachabilityTier === 'dev_only_dep'
  ) {
    return 'dev_only';
  }
  if (
    assessment.disposition === 'filtered_uncalled' ||
    assessment.reachabilityTier === 'uncalled_prod_dep'
  ) {
    return 'uncalled';
  }
  return 'actionable';
}

export function getScopedAssessments(
  advisory: AdvisoryRecordSummary,
  targetId?: string,
): AdvisoryAssessment[] {
  const assessments = advisory.assessments ?? [];
  if (!targetId || targetId === 'all') return assessments;
  return assessments.filter((a) => a.targetId === targetId);
}

export function getEffectiveSystemImpact(
  advisory: AdvisoryRecordSummary,
  targetId?: string,
): { level: SystemImpactLevel | null; score: number | null } {
  const scoped = getScopedAssessments(advisory, targetId);
  if (scoped.length > 0) {
    let best = scoped[0]!;
    for (const item of scoped) {
      if (item.systemImpactScore > best.systemImpactScore) best = item;
    }
    return {
      level:
        !targetId || targetId === 'all'
          ? (advisory.maxSystemImpactLevel ?? best.systemImpactLevel)
          : best.systemImpactLevel,
      score:
        !targetId || targetId === 'all'
          ? (advisory.maxSystemImpactScore ?? best.systemImpactScore)
          : best.systemImpactScore,
    };
  }
  if (targetId && targetId !== 'all') {
    return { level: null, score: null };
  }
  const level = advisory.maxSystemImpactLevel ?? null;
  const score =
    advisory.maxSystemImpactScore ?? (level ? SYSTEM_IMPACT_FALLBACK_SCORE[level] : null);
  return { level, score };
}

export function matchesAdvisoryFilter(
  advisory: AdvisoryRecordSummary,
  filter: AdvisoryFilterBucket,
  targetId?: string,
): boolean {
  const assessments = advisory.assessments ?? [];
  const hasTargetFilter = Boolean(targetId && targetId !== 'all');
  const scoped = getScopedAssessments(advisory, targetId);

  if (hasTargetFilter && scoped.length === 0) {
    return false;
  }
  if (filter === 'all') return true;

  if (scoped.length > 0) {
    return scoped.some((a) => getAssessmentBucket(a) === filter);
  }
  if (assessments.length === 0 && filter === 'actionable') {
    return (
      advisory.status === 'incident_opened' ||
      (advisory.maxSystemImpactLevel != null &&
        advisory.maxSystemImpactLevel !== 'NONE' &&
        advisory.maxSystemImpactLevel !== 'LOW')
    );
  }
  return false;
}

export function sortAdvisoriesBySystemImpact(
  advisories: readonly AdvisoryRecordSummary[],
  targetId?: string,
): AdvisoryRecordSummary[] {
  return [...advisories].sort((a, b) => {
    const impA = getEffectiveSystemImpact(a, targetId);
    const impB = getEffectiveSystemImpact(b, targetId);

    const scoreA = impA.score ?? (impA.level ? SYSTEM_IMPACT_FALLBACK_SCORE[impA.level] : -1);
    const scoreB = impB.score ?? (impB.level ? SYSTEM_IMPACT_FALLBACK_SCORE[impB.level] : -1);
    if (scoreB !== scoreA) return scoreB - scoreA;

    const levelRankA = impA.level ? SYSTEM_IMPACT_RANK[impA.level] : 0;
    const levelRankB = impB.level ? SYSTEM_IMPACT_RANK[impB.level] : 0;
    if (levelRankB !== levelRankA) return levelRankB - levelRankA;

    const sevDiff = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (sevDiff !== 0) return sevDiff;

    const cvssDiff = (b.cvss ?? 0) - (a.cvss ?? 0);
    if (cvssDiff !== 0) return cvssDiff;

    return b.receivedAt.localeCompare(a.receivedAt);
  });
}
