import type {
  TargetDeboardCheckDto,
  TargetEcosystem,
  TargetLanguage,
  TargetSource
} from '@/shared/api/securityApi';

export interface DeboardBlockerItem {
  key: keyof TargetDeboardCheckDto['blockers'];
  label: string;
  count: number;
}

const BLOCKER_LABELS: Record<keyof TargetDeboardCheckDto['blockers'], string> = {
  activeRollouts: 'Active staging canary rollout(s)',
  activeContainments: 'Active Shield Gateway containment rule(s)',
  runningAudits: 'Running security audit(s)',
  inFlightIncidents: 'In-flight incident(s)',
};

export function formatDeboardBlockers(
  blockers: TargetDeboardCheckDto['blockers'],
): DeboardBlockerItem[] {
  const keys = Object.keys(BLOCKER_LABELS) as Array<keyof TargetDeboardCheckDto['blockers']>;
  const items: DeboardBlockerItem[] = [];
  for(const key of keys) {
    const count = blockers[key];
    if(count > 0) {
      items.push({ key, label: BLOCKER_LABELS[key], count });
    }
  }
  return items;
}

export function formatTargetSourceLabel(source?: TargetSource): string {
  switch(source) {
    case 'fixture':
      return 'Local Workspace';
    case 'git_clone':
      return 'Git CI/CD';
    default:
      return 'Git CI/CD';
  }
}

export function formatLanguageLabel(language: TargetLanguage): string {
  switch(language) {
    case 'node_ts':
      return 'Node.js / TS';
    case 'python':
      return 'Python';
    case 'other':
      return 'Custom Runtime';
  }
}

export function formatEcosystemLabel(ecosystem: TargetEcosystem): string {
  switch(ecosystem) {
    case 'node_ts':
      return 'Node.js / TS';
    case 'python':
      return 'Python';
    case 'go':
      return 'Go';
    case 'java':
      return 'Java / JVM';
    case 'rust':
      return 'Rust';
    case 'php':
      return 'PHP';
    case 'other':
      return 'Custom Runtime';
  }
}

export function formatTargetStackSummary(
  language: TargetLanguage,
  ecosystems?: readonly TargetEcosystem[],
): string {
  if(ecosystems && ecosystems.length > 0) {
    return ecosystems.map((eco) => formatEcosystemLabel(eco)).join(' + ');
  }
  return formatLanguageLabel(language);
}
