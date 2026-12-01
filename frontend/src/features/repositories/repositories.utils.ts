import type {
  OnboardTargetInputDto,
  TargetDeboardCheckDto,
  TargetEcosystem,
  TargetLanguage,
  TargetSource,
  UpdateTargetConfigInputDto,
} from '@/shared/api/securityApi';
import type { AppRoute } from '@/store/useWorkforceStore';

export type TargetsUpdatedAction = 'onboarded' | 'updated' | 'deleted' | 'resynced';

export interface TargetsUpdatedDetail {
  action: TargetsUpdatedAction;
  targetId: string;
}

export interface OpenRepoModalDetail {
  editTargetId?: string;
}

export const TARGETS_UPDATED_EVENT = 'antflow:targets-updated';
export const OPEN_REPO_ONBOARDING_EVENT = 'antflow:open-repo-onboarding';
export const OFFICE_FOCUS_DEPT_STORAGE_KEY = 'antflow:office-focus-dept';
export const OFFICE_FOCUS_DEPT_EVENT = 'antflow:office-focus-dept';
export const SANDBOX_PREPARING_EVENT = 'antflow:sandbox-preparing';

export function dispatchSandboxPreparing(targetId: string, active: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<{ targetId: string; active: boolean }>(SANDBOX_PREPARING_EVENT, {
      detail: { targetId, active },
    }),
  );
}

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
  window.dispatchEvent(
    new CustomEvent<OpenRepoModalDetail>(OPEN_REPO_ONBOARDING_EVENT, {
      detail: {},
    }),
  );
}

export function openRepoConfigModal(editTargetId: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<OpenRepoModalDetail>(OPEN_REPO_ONBOARDING_EVENT, {
      detail: { editTargetId },
    }),
  );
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

export function buildStarterPipelineYaml(serviceName = 'Payment Service'): string {
  const safeName = serviceName.trim() || 'Payment Service';
  return [
    'version: 1',
    'service:',
    `  name: ${JSON.stringify(safeName)}`,
    '  language: auto # auto-detects Node/TS, Python, Go, Java, Rust, PHP, or polyglot repos',
    '',
    'build:',
    '  # Optional custom base image (default includes Node 22 + Python 3):',
    '  # image: antflow-sandbox:latest',
    '  # Optional single command or multi-runtime list (auto-detected from lockfiles if omitted):',
    '  # install:',
    '  #   - npm ci',
    '  #   - pip install -r requirements.txt',
    '  # command: npm run build',
    '',
    'run:',
    '  command: npm run start',
    '  port: 3000',
    '  healthcheck: /healthz',
    '',
    'test:',
    '  command: npm test',
    '',
    '# Optional: route live traffic through AntFlow Shield Gateway (:4330)',
    '# gateway:',
    '#   upstreamUrl: https://your-service.azurecontainerapps.io',
    '',
    'skills:',
    '  - owasp-deep',
    '  - fintech-superapp-tt77',
    '  - anti-scam-patterns',
    '',
  ].join('\n');
}

export interface CicdOnboardDraft {
  repoUrl: string;
  targetId?: string;
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string;
  pipelineYaml?: string;
  envText?: string;
}

export function validatePipelineYamlBasic(yamlText: string): string | null {
  const trimmed = yamlText.trim();
  if (!trimmed) {
    return 'Pipeline YAML is required.';
  }
  if (/^\t+| +\t/m.test(yamlText)) {
    return 'Use spaces instead of tabs for YAML indentation.';
  }
  if (!/^service\s*:/m.test(trimmed)) {
    return "Pipeline YAML must include a 'service:' block (service name and optional language: auto).";
  }
  if (!/^run\s*:/m.test(trimmed)) {
    return "Pipeline YAML must include a 'run:' block (command, optional port & healthcheck).";
  }
  if (!/^test\s*:/m.test(trimmed)) {
    return "Pipeline YAML must include a 'test:' block (command).";
  }
  return null;
}

export function buildOnboardPayload(
  draft: CicdOnboardDraft,
): { ok: true; payload: OnboardTargetInputDto } | { ok: false; error: string } {
  const repoUrl = draft.repoUrl.trim();
  if (!repoUrl) {
    return { ok: false, error: 'Git HTTPS URL is required.' };
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(repoUrl);
  } catch {
    return {
      ok: false,
      error: 'Enter a valid Git HTTPS URL (e.g. https://github.com/org/repo.git).',
    };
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

  const pipelineYaml = draft.pipelineYaml?.trim();
  if (pipelineYaml) {
    const yamlErr = validatePipelineYamlBasic(pipelineYaml);
    if (yamlErr) {
      return { ok: false, error: yamlErr };
    }
  }

  const displayName = draft.displayName?.trim();
  const baseBranch = draft.baseBranch?.trim();
  const githubRepo = draft.githubRepo?.trim();
  const envText = draft.envText?.trim();

  return {
    ok: true,
    payload: {
      repoUrl,
      ...(targetId ? { targetId } : {}),
      ...(displayName ? { displayName } : {}),
      ...(baseBranch ? { baseBranch } : {}),
      ...(githubRepo ? { githubRepo } : {}),
      ...(pipelineYaml ? { pipelineYaml: draft.pipelineYaml } : {}),
      ...(envText ? { envText } : {}),
    },
  };
}

export function buildUpdateConfigPayload(draft: {
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string;
  pipelineYaml: string;
  envText?: string;
  clearEnv?: boolean;
  systemEnvText?: string;
  clearSystemEnv?: boolean;
}): { ok: true; payload: UpdateTargetConfigInputDto } | { ok: false; error: string } {
  const yamlErr = validatePipelineYamlBasic(draft.pipelineYaml);
  if (yamlErr) {
    return { ok: false, error: yamlErr };
  }

  const displayName = draft.displayName?.trim();
  const baseBranch = draft.baseBranch?.trim();
  const githubRepo = draft.githubRepo?.trim();
  const envText = draft.envText?.trim();

  return {
    ok: true,
    payload: {
      ...(displayName ? { displayName } : {}),
      ...(baseBranch ? { baseBranch } : {}),
      ...(draft.githubRepo !== undefined ? { githubRepo: githubRepo || null } : {}),
      pipelineYaml: draft.pipelineYaml,
      ...(draft.clearEnv ? { clearEnv: true } : envText ? { envText } : {}),
      ...(draft.clearSystemEnv
        ? { clearSystemEnv: true }
        : draft.systemEnvText?.trim()
          ? { systemEnvText: draft.systemEnvText.trim() }
          : {}),
    },
  };
}

export function formatTargetSourceLabel(source?: TargetSource): string {
  switch (source) {
    case 'fixture':
      return 'Local Workspace';
    case 'git_clone':
      return 'Git CI/CD';
    default:
      return 'Git CI/CD';
  }
}

export function formatLanguageLabel(language: TargetLanguage): string {
  switch (language) {
    case 'node_ts':
      return 'Node.js / TS';
    case 'python':
      return 'Python';
    case 'other':
      return 'Custom Runtime';
  }
}

export function formatEcosystemLabel(ecosystem: TargetEcosystem): string {
  switch (ecosystem) {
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
  if (ecosystems && ecosystems.length > 0) {
    return ecosystems.map((eco) => formatEcosystemLabel(eco)).join(' + ');
  }
  return formatLanguageLabel(language);
}
