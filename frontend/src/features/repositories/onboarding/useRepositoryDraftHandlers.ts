import {
  buildStarterPipelineYaml,
  deriveDisplayNameFromSlug,
  deriveGithubRepoFromUrl,
  deriveSlugFromGitUrl
} from '@/features/repositories/repositories.utils';
import {
  type GitHubAuthorizedRepoDto
} from '@/shared/api/integrationsApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseRepositoryDraftHandlersProps {
  setRepoUrl: Dispatch<SetStateAction<string>>;
  setSubmitError: Dispatch<SetStateAction<string | null>>;
  slugTouched: boolean;
  setTargetId: Dispatch<SetStateAction<string>>;
  nameTouched: boolean;
  setDisplayName: Dispatch<SetStateAction<string>>;
  yamlTouched: boolean;
  setPipelineYaml: Dispatch<SetStateAction<string>>;
  setGithubRepo: Dispatch<SetStateAction<string>>;
  githubRepos: GitHubAuthorizedRepoDto[];
  setBaseBranch: Dispatch<SetStateAction<string>>;
  setSlugTouched: Dispatch<SetStateAction<boolean>>;
  setNameTouched: Dispatch<SetStateAction<boolean>>;
  displayName: string;
  setYamlTouched: Dispatch<SetStateAction<boolean>>;
}

export function useRepositoryDraftHandlers({
  setRepoUrl,
  setSubmitError,
  slugTouched,
  setTargetId,
  nameTouched,
  setDisplayName,
  yamlTouched,
  setPipelineYaml,
  setGithubRepo,
  githubRepos,
  setBaseBranch,
  setSlugTouched,
  setNameTouched,
  displayName,
  setYamlTouched,
}: UseRepositoryDraftHandlersProps) {
  function handleRepoUrlChange(nextUrl: string) {
    setRepoUrl(nextUrl);
    setSubmitError(null);
    const derivedSlug = deriveSlugFromGitUrl(nextUrl);
    const derivedName = deriveDisplayNameFromSlug(derivedSlug);

    if(!slugTouched) {
      setTargetId(derivedSlug);
    }
    if(!nameTouched) {
      setDisplayName(derivedName);
      if(!yamlTouched && derivedName) {
        setPipelineYaml(buildStarterPipelineYaml(derivedName));
      }
    }
    setGithubRepo(deriveGithubRepoFromUrl(nextUrl) ?? '');
  }

  function handleSelectGithubRepo(fullName: string) {
    const repo = githubRepos.find((r) => r.fullName === fullName);
    if(!repo) return;
    const derivedSlug = deriveSlugFromGitUrl(repo.cloneUrl || repo.name);
    const derivedName = deriveDisplayNameFromSlug(derivedSlug || repo.name);
    setRepoUrl(repo.cloneUrl);
    setBaseBranch(repo.defaultBranch || 'main');
    setGithubRepo(repo.fullName);
    setTargetId(derivedSlug);
    setDisplayName(derivedName);
    setSlugTouched(false);
    setNameTouched(false);
    if(!yamlTouched) {
      setPipelineYaml(buildStarterPipelineYaml(derivedName));
    }
    setSubmitError(null);
  }

  function resetStarterTemplate() {
    const serviceLabel = displayName.trim() || 'Payment Service';
    setPipelineYaml(buildStarterPipelineYaml(serviceLabel));
    setYamlTouched(false);
    setSubmitError(null);
  }

  return { handleRepoUrlChange, handleSelectGithubRepo, resetStarterTemplate };
}
