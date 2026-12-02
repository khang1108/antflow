import { OnboardingComplete } from '@/features/repositories/onboarding/OnboardingComplete';
import { RepositoryForm } from '@/features/repositories/onboarding/RepositoryForm';
import { useOnboardingConfig } from '@/features/repositories/onboarding/useOnboardingConfig';
import { usePrepareTargetSandbox } from '@/features/repositories/onboarding/usePrepareTargetSandbox';
import { useRepositoryDraftHandlers } from '@/features/repositories/onboarding/useRepositoryDraftHandlers';
import { useSubmitRepository } from '@/features/repositories/onboarding/useSubmitRepository';
import {
  buildStarterPipelineYaml
} from '@/features/repositories/repositories.utils';
import {
  type GitHubAuthorizedRepoDto
} from '@/shared/api/integrationsApi';
import {
  type OnboardTargetResponseDto,
  type PrepareTargetSandboxResponseDto
} from '@/shared/api/securityApi';
import { useAppStore } from '@/store/useAppStore';
import { useState } from 'react';

export interface OnboardRepositoryContentProps {
  editTargetId: string | null;
  onClose: () => void;
  onOnboarded?: (response: OnboardTargetResponseDto) => void;
  onCompletedChange: (completed: boolean) => void;
}

export function OnboardRepositoryContent({
  editTargetId,
  onClose,
  onOnboarded,
  onCompletedChange,
}: OnboardRepositoryContentProps) {
  const setRoute = useAppStore((s) => s.setRoute);
  const openKnowledgeGraph = useAppStore((s) => s.openKnowledgeGraph);
  const setSecurityTargets = useAppStore((s) => s.setSecurityTargets);
  const showToast = useAppStore((s) => s.showToast);

  const isEditMode = Boolean(editTargetId);

  const [githubConnected, setGithubConnected] = useState(false);
  const [githubRepos, setGithubRepos] = useState<GitHubAuthorizedRepoDto[]>([]);

  const [repoUrl, setRepoUrl] = useState('');
  const [targetId, setTargetId] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [baseBranch, setBaseBranch] = useState('main');
  const [githubRepo, setGithubRepo] = useState('');

  const [slugTouched, setSlugTouched] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [yamlTouched, setYamlTouched] = useState(false);

  const [pipelineYaml, setPipelineYaml] = useState(() =>
    buildStarterPipelineYaml('Payment Service'),
  );
  const [envText, setEnvText] = useState('');
  const [existingEnvKeys, setExistingEnvKeys] = useState<string[]>([]);
  const [clearEnv, setClearEnv] = useState(false);
  const [systemEnvText, setSystemEnvText] = useState('');
  const [clearSystemEnv, setClearSystemEnv] = useState(false);

  const [loadingConfig, setLoadingConfig] = useState(isEditMode);
  const [submitting, setSubmitting] = useState(false);
  const [preparingSandbox, setPreparingSandbox] = useState(false);
  const [sandboxPrepResult, setSandboxPrepResult] =
    useState<PrepareTargetSandboxResponseDto | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<OnboardTargetResponseDto | null>(null);

  useOnboardingConfig({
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
  });
  const { handleRepoUrlChange, handleSelectGithubRepo, resetStarterTemplate } = useRepositoryDraftHandlers({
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
  });
  const { handlePrepareSandboxImage } = usePrepareTargetSandbox({
    setPreparingSandbox,
    setSubmitError,
    setSandboxPrepResult,
    showToast,
  });
  const { handleSubmit } = useSubmitRepository({
    displayName,
    baseBranch,
    githubRepo,
    pipelineYaml,
    envText,
    clearEnv,
    systemEnvText,
    clearSystemEnv,
    repoUrl,
    targetId,
    setSubmitError,
    editTargetId,
    setSubmitting,
    setSecurityTargets,
    showToast,
    onOnboarded,
    onClose,
    setCompleted,
    onCompletedChange,
  });
  if(completed) {
    const { target, onboarding } = completed;
    const stats = onboarding.graphStats;

    return (
      <OnboardingComplete
        target={target}
        onboarding={onboarding}
        stats={stats}
        sandboxPrepResult={sandboxPrepResult}
        submitError={submitError}
        openKnowledgeGraph={openKnowledgeGraph}
        onClose={onClose}
        setRoute={setRoute}
        preparingSandbox={preparingSandbox}
        handlePrepareSandboxImage={handlePrepareSandboxImage}
      />
    );
  }

  if(loadingConfig) {
    return (
      <div className="py-12 text-center text-xs text-zinc-400">
        Loading CI/CD pipeline &amp; vaulted environment metadata…
      </div>
    );
  }

  return (
    <RepositoryForm
      handleSubmit={handleSubmit}
      submitError={submitError}
      isEditMode={isEditMode}
      targetId={targetId}
      githubConnected={githubConnected}
      githubRepos={githubRepos}
      handleSelectGithubRepo={handleSelectGithubRepo}
      repoUrl={repoUrl}
      handleRepoUrlChange={handleRepoUrlChange}
      baseBranch={baseBranch}
      setBaseBranch={setBaseBranch}
      setSlugTouched={setSlugTouched}
      setTargetId={setTargetId}
      displayName={displayName}
      setNameTouched={setNameTouched}
      setDisplayName={setDisplayName}
      yamlTouched={yamlTouched}
      resetStarterTemplate={resetStarterTemplate}
      pipelineYaml={pipelineYaml}
      setYamlTouched={setYamlTouched}
      setPipelineYaml={setPipelineYaml}
      existingEnvKeys={existingEnvKeys}
      clearEnv={clearEnv}
      setClearEnv={setClearEnv}
      setEnvText={setEnvText}
      envText={envText}
      clearSystemEnv={clearSystemEnv}
      setClearSystemEnv={setClearSystemEnv}
      systemEnvText={systemEnvText}
      setSystemEnvText={setSystemEnvText}
      editTargetId={editTargetId}
      preparingSandbox={preparingSandbox}
      submitting={submitting}
      handlePrepareSandboxImage={handlePrepareSandboxImage}
      onClose={onClose}
    />
  );
}
