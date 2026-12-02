import {
  integrationsApi,
  type GitHubAuthorizedRepoDto,
} from '@/shared/api/integrationsApi';
import type { RegisteredTargetDto, SkillPackDto } from '@/shared/api/securityApi';
import {
  securityApi
} from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';
import { useEffect } from 'react';

interface UseOnboardingConfigProps {
  editTargetId: string | null;
  setRepoUrl: Dispatch<SetStateAction<string>>;
  setTargetId: Dispatch<SetStateAction<string>>;
  setDisplayName: Dispatch<SetStateAction<string>>;
  setBaseBranch: Dispatch<SetStateAction<string>>;
  setGithubRepo: Dispatch<SetStateAction<string>>;
  setPipelineYaml: Dispatch<SetStateAction<string>>;
  setExistingEnvKeys: Dispatch<SetStateAction<string[]>>;
  setEnvText: Dispatch<SetStateAction<string>>;
  setClearEnv: Dispatch<SetStateAction<boolean>>;
  setYamlTouched: Dispatch<SetStateAction<boolean>>;
  setSubmitError: Dispatch<SetStateAction<string | null>>;
  setLoadingConfig: Dispatch<SetStateAction<boolean>>;
  setSecurityTargets: (targets: RegisteredTargetDto[], skillPacks: SkillPackDto[]) => void;
  setGithubConnected: Dispatch<SetStateAction<boolean>>;
  setGithubRepos: Dispatch<SetStateAction<GitHubAuthorizedRepoDto[]>>;
}

export function useOnboardingConfig({
  editTargetId,
  setRepoUrl,
  setTargetId,
  setDisplayName,
  setBaseBranch,
  setGithubRepo,
  setPipelineYaml,
  setExistingEnvKeys,
  setEnvText,
  setClearEnv,
  setYamlTouched,
  setSubmitError,
  setLoadingConfig,
  setSecurityTargets,
  setGithubConnected,
  setGithubRepos,
}: UseOnboardingConfigProps) {
  useEffect(() => {
    let cancelled = false;

    if(editTargetId) {
      void securityApi
        .getTargetConfig(editTargetId)
        .then((cfg) => {
          if(cancelled) return;
          setRepoUrl(cfg.repoRef);
          setTargetId(cfg.targetId);
          setDisplayName(cfg.displayName);
          setBaseBranch(cfg.baseBranch || 'main');
          setGithubRepo(cfg.githubRepo ?? '');
          setPipelineYaml(cfg.pipelineYaml);
          setExistingEnvKeys(cfg.envKeys);
          setEnvText('');
          setClearEnv(false);
          setYamlTouched(true);
        })
        .catch((err: unknown) => {
          if(!cancelled) {
            setSubmitError(
              err instanceof Error ? err.message : 'Failed to load target CI/CD configuration.',
            );
          }
        })
        .finally(() => {
          if(!cancelled) setLoadingConfig(false);
        });

      return () => {
        cancelled = true;
      };
    }

    void Promise.allSettled([
      securityApi.listTargets(),
      integrationsApi.getGitHubStatus(),
    ]).then(async ([targetsRes, ghStatusRes]) => {
      if(cancelled) return;

      if(targetsRes.status === 'fulfilled') {
        setSecurityTargets(targetsRes.value.targets, targetsRes.value.skillPacks);
      }

      if(
        ghStatusRes.status === 'fulfilled' &&
        ghStatusRes.value.configured &&
        ghStatusRes.value.mode === 'github_app'
      ) {
        setGithubConnected(true);
        try {
          const reposRes = await integrationsApi.listGitHubRepos();
          if(!cancelled) {
            setGithubRepos(reposRes.repositories);
          }
        } catch {
          if(!cancelled) setGithubRepos([]);
        }
      } else {
        setGithubConnected(false);
        setGithubRepos([]);
      }
    });

    return () => {
      cancelled = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- Owning component supplies stable setters/refs; retain the original dependencies.
  }, [editTargetId, setSecurityTargets]);

  return {};
}
