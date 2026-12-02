import { validatePipelineYamlBasic } from '@/features/repositories/model/pipelineYaml';
import { isValidTargetSlug } from '@/features/repositories/model/repositoryIdentity';
import type {
  OnboardTargetInputDto,
  UpdateTargetConfigInputDto
} from '@/shared/api/securityApi';

export interface CicdOnboardDraft {
  repoUrl: string;
  targetId?: string;
  displayName?: string;
  baseBranch?: string;
  githubRepo?: string;
  pipelineYaml?: string;
  envText?: string;
}

export function buildOnboardPayload(
  draft: CicdOnboardDraft,
): { ok: true; payload: OnboardTargetInputDto } | { ok: false; error: string } {
  const repoUrl = draft.repoUrl.trim();
  if(!repoUrl) {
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
  if(parsedUrl.protocol !== 'https:' || !parsedUrl.hostname) {
    return { ok: false, error: 'Git repository URL must use https://.' };
  }

  const targetId = draft.targetId?.trim();
  if(targetId && !isValidTargetSlug(targetId)) {
    return {
      ok: false,
      error: 'Target ID must use lowercase letters, digits, and hyphens only.',
    };
  }

  const pipelineYaml = draft.pipelineYaml?.trim();
  if(pipelineYaml) {
    const yamlErr = validatePipelineYamlBasic(pipelineYaml);
    if(yamlErr) {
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
  if(yamlErr) {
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
