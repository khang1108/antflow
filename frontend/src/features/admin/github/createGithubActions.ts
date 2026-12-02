import {
  integrationsApi,
  type GitHubAuthorizedRepoDto,
  type GitHubIntegrationStatusDto
} from '@/shared/api/integrationsApi';
import type { Dispatch, SetStateAction } from 'react';

export function createGithubActions(
  setGithubError: Dispatch<SetStateAction<string | null>>,
  setGithubBusy: Dispatch<SetStateAction<boolean>>,
  setGithubRepos: Dispatch<SetStateAction<GitHubAuthorizedRepoDto[] | null>>,
  setGithubStatus: Dispatch<SetStateAction<GitHubIntegrationStatusDto | null>>,
  showToast: (message: string) => void,
) {
  const handleAuthorizeGitHub = async () => {
    setGithubError(null);
    setGithubBusy(true);
    try {
      const { installUrl } = await integrationsApi.startGitHubInstall();
      window.location.assign(installUrl);
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Failed to start GitHub App installation.');
      setGithubBusy(false);
    }
  };

  const handleLoadGitHubRepos = async () => {
    setGithubError(null);
    setGithubBusy(true);
    try {
      const { repositories } = await integrationsApi.listGitHubRepos();
      setGithubRepos(repositories);
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Failed to load GitHub repositories.');
    } finally {
      setGithubBusy(false);
    }
  };

  const handleDisconnectGitHub = async () => {
    setGithubError(null);
    setGithubBusy(true);
    try {
      await integrationsApi.disconnectGitHub();
      setGithubRepos(null);
      const next = await integrationsApi.getGitHubStatus();
      setGithubStatus(next);
      showToast('Disconnected GitHub App installation.');
    } catch (err) {
      setGithubError(err instanceof Error ? err.message : 'Failed to disconnect GitHub App.');
    } finally {
      setGithubBusy(false);
    }
  };
  return { handleLoadGitHubRepos, handleAuthorizeGitHub, handleDisconnectGitHub };
}
