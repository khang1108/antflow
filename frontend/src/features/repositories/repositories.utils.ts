import type {
  OnboardTargetInputDto,
  TargetDeboardCheckDto,
  TargetLanguage,
  TargetSource,
} from '@/shared/api/securityApi';
import type { AppRoute } from '@/store/useWorkforceStore';

export type TargetsUpdatedAction = 'onboarded' | 'deleted' | 'resynced';

export interface TargetsUpdatedDetail {
  action: TargetsUpdatedAction;
  targetId: string;
}

export const TARGETS_UPDATED_EVENT = 'antflow:targets-updated';
export const OPEN_REPO_ONBOARDING_EVENT = 'antflow:open-repo-onboarding';
export const OFFICE_FOCUS_DEPT_STORAGE_KEY = 'antflow:office-focus-dept';
export const OFFICE_FOCUS_DEPT_EVENT = 'antflow:office-focus-dept';

export interface OfficeFocusDeptDetail {
  departmentId: string;
}

const VALID_SLUG_RE = /^[a-z0-9-]+$/;

export function dispatchTargetsUpdated(
  action: TargetsUpdatedAction,
  targetId: string,
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<TargetsUpdatedDetail>(TARGETS_UPDATED_EVENT, {
      detail: { action, targetId },
    }),
  );
}

export function openRepoOnboardingModal(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_REPO_ONBOARDING_EVENT));
}

export function flyToOfficeDepartment(
  targetId: string,
  setRoute: (route: AppRoute) => void,
): void {
  const departmentId = `dept:${targetId}`;
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(OFFICE_FOCUS_DEPT_STORAGE_KEY, departmentId);
    }
  } catch {
    // Ignore storage quota / restricted environment errors
  }
  setRoute('office');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<OfficeFocusDeptDetail>(OFFICE_FOCUS_DEPT_EVENT, {
        detail: { departmentId },
      }),
    );
  }
}

export function isValidTargetSlug(slug: string): boolean {
  const trimmed = slug.trim();
  return trimmed.length > 0 && trimmed.length <= 120 && VALID_SLUG_RE.test(trimmed);
}

/**
 * Derives a lowercase kebab-case `targetId` slug from a Git HTTPS or SSH URL.
 */
export function deriveSlugFromGitUrl(repoUrl: string): string {
  const trimmed = repoUrl.trim();
  if (!trimmed) return '';

  let pathSegment: string;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const parts = parsed.pathname.split('/').filter(Boolean);
      pathSegment = parts[parts.length - 1] ?? '';
    } else if (trimmed.includes(':') && !trimmed.includes('://')) {
      // Handle SSH shorthand such as git@github.com:org/repo.git
      const afterColon = trimmed.split(':').slice(1).join(':');
      const parts = afterColon.split('/').filter(Boolean);
      pathSegment = parts[parts.length - 1] ?? '';
    } else {
      const parts = trimmed.split('/').filter(Boolean);
      pathSegment = parts[parts.length - 1] ?? '';
    }
  } catch {
    const parts = trimmed.split('/').filter(Boolean);
    pathSegment = parts[parts.length - 1] ?? '';
  }

  return pathSegment
    .replace(/\.git$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export function deriveDisplayNameFromSlug(slug: string): string {
  const cleaned = slug.trim().replace(/[-_]+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function deriveGithubRepoFromUrl(repoUrl: string): string | undefined {
  const trimmed = repoUrl.trim();
  if (!trimmed) return undefined;

  const httpsMatch = /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i.exec(
    trimmed,
  );
  if (httpsMatch?.[1] && httpsMatch[2]) {
    return `${httpsMatch[1]}/${httpsMatch[2]}`;
  }

  const sshMatch = /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(trimmed);
  if (sshMatch?.[1] && sshMatch[2]) {
    return `${sshMatch[1]}/${sshMatch[2]}`;
  }

  return undefined;
}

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
  for (const key of keys) {
    const count = blockers[key];
    if (count > 0) {
      items.push({ key, label: BLOCKER_LABELS[key], count });
    }
  }
  return items;
}

export type OnboardFormDraft =
  | {
      mode: 'catalog';
      targetId: string;
      githubRepo?: string;
    }
  | {
      mode: 'git_clone';
      repoUrl: string;
      targetId?: string;
      displayName?: string;
      baseBranch?: string;
      githubRepo?: string;
      language?: TargetLanguage | 'auto';
      startCommand?: string;
      healthUrl?: string;
      testCommand?: string;
      envFile?: string;
      defaultSkillPacks?: string[];
    }
  | {
      mode: 'manifest_init';
      targetId: string;
      displayName: string;
      repoRef: string;
      baseBranch?: string;
      githubRepo?: string;
      language: TargetLanguage;
      startCommand: string;
      healthUrl?: string;
      testCommand: string;
      envFile?: string;
      defaultSkillPacks?: string[];
    };

export function buildOnboardPayload(
  draft: OnboardFormDraft,
): { ok: true; payload: OnboardTargetInputDto } | { ok: false; error: string } {
  if (draft.mode === 'catalog') {
    const targetId = draft.targetId.trim();
    if (!isValidTargetSlug(targetId)) {
      return { ok: false, error: 'Select a valid catalog target.' };
    }
    const githubRepo = draft.githubRepo?.trim();
    return {
      ok: true,
      payload: {
        mode: 'catalog',
        targetId,
        ...(githubRepo ? { githubRepo } : {}),
      },
    };
  }

  if (draft.mode === 'git_clone') {
    const repoUrl = draft.repoUrl.trim();
    if (!repoUrl) {
      return { ok: false, error: 'Git HTTPS URL is required.' };
    }
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(repoUrl);
    } catch {
      return { ok: false, error: 'Enter a valid Git HTTPS URL (e.g. https://github.com/org/repo.git).' };
    }
    if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname) {
      return { ok: false, error: 'Git repository URL must use https://.' };
    }

    const targetId = draft.targetId?.trim();
    if (targetId && !isValidTargetSlug(targetId)) {
      return {
        ok: false,
        error: 'Target ID must use lowercase letters, digits, and hyphens only.',
      };
    }

    const runtimeOverrides: {
      language?: TargetLanguage;
      startCommand?: string;
      healthUrl?: string;
      testCommand?: string;
      envFile?: string;
    } = {};

    if (draft.language && draft.language !== 'auto') {
      runtimeOverrides.language = draft.language;
    }
    if (draft.startCommand?.trim()) {
      runtimeOverrides.startCommand = draft.startCommand.trim();
    }
    if (draft.healthUrl?.trim()) {
      runtimeOverrides.healthUrl = draft.healthUrl.trim();
    }
    if (draft.testCommand?.trim()) {
      runtimeOverrides.testCommand = draft.testCommand.trim();
    }
    if (draft.envFile?.trim()) {
      runtimeOverrides.envFile = draft.envFile.trim();
    }

    const displayName = draft.displayName?.trim();
    const baseBranch = draft.baseBranch?.trim();
    const githubRepo = draft.githubRepo?.trim();

    return {
      ok: true,
      payload: {
        mode: 'git_clone',
        repoUrl,
        ...(targetId ? { targetId } : {}),
        ...(displayName ? { displayName } : {}),
        ...(baseBranch ? { baseBranch } : {}),
        ...(githubRepo ? { githubRepo } : {}),
        ...(Object.keys(runtimeOverrides).length > 0 ? { runtime: runtimeOverrides } : {}),
        ...(draft.defaultSkillPacks && draft.defaultSkillPacks.length > 0
          ? { defaultSkillPacks: draft.defaultSkillPacks }
          : {}),
      },
    };
  }

  const targetId = draft.targetId.trim();
  if (!isValidTargetSlug(targetId)) {
    return {
      ok: false,
      error: 'Target ID must use lowercase letters, digits, and hyphens only (e.g. payment-core-svc).',
    };
  }
  const displayName = draft.displayName.trim();
  if (!displayName) {
    return { ok: false, error: 'Display Name is required.' };
  }
  const repoRef = draft.repoRef.trim();
  if (!repoRef) {
    return { ok: false, error: 'Repository reference (path or Git HTTPS URL) is required.' };
  }
  const startCommand = draft.startCommand.trim();
  if (!startCommand) {
    return { ok: false, error: 'Start command is required.' };
  }
  const testCommand = draft.testCommand.trim();
  if (!testCommand) {
    return { ok: false, error: 'Test command is required.' };
  }

  const baseBranch = draft.baseBranch?.trim() || 'main';
  const githubRepo = draft.githubRepo?.trim();
  const healthUrl = draft.healthUrl?.trim();
  const envFile = draft.envFile?.trim() || '.env.sandbox';

  return {
    ok: true,
    payload: {
      mode: 'manifest_init',
      targetId,
      displayName,
      repoRef,
      baseBranch,
      ...(githubRepo ? { githubRepo } : {}),
      runtime: {
        language: draft.language,
        startCommand,
        ...(healthUrl ? { healthUrl } : {}),
        testCommand,
        envFile,
      },
      ...(draft.defaultSkillPacks && draft.defaultSkillPacks.length > 0
        ? { defaultSkillPacks: draft.defaultSkillPacks }
        : {}),
    },
  };
}

export function formatTargetSourceLabel(source?: TargetSource): string {
  switch (source) {
    case 'fixture':
      return 'Fixture';
    case 'git_clone':
      return 'Git Clone';
    case 'custom_manifest':
      return 'Custom Manifest';
    default:
      return 'Registered';
  }
}

export function formatLanguageLabel(language: TargetLanguage): string {
  switch (language) {
    case 'node_ts':
      return 'Node.js / TS';
    case 'python':
      return 'Python';
    case 'other':
      return 'Other';
  }
}
