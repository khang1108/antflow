import { EnvironmentFields } from '@/features/repositories/onboarding/EnvironmentFields';
import { EnvironmentProposalPanel } from '@/features/repositories/onboarding/EnvironmentProposalPanel';
import { PipelineFields } from '@/features/repositories/onboarding/PipelineFields';
import { RepositoryFields } from '@/features/repositories/onboarding/RepositoryFields';
import {
  type GitHubAuthorizedRepoDto
} from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  Container
} from 'lucide-react';
import type { Dispatch, FormEvent, SetStateAction } from 'react';

interface RepositoryFormProps {
  handleSubmit: (e: FormEvent) => Promise<void>;
  submitError: string | null;
  isEditMode: boolean;
  targetId: string;
  githubConnected: boolean;
  githubRepos: GitHubAuthorizedRepoDto[];
  handleSelectGithubRepo: (fullName: string) => void;
  repoUrl: string;
  handleRepoUrlChange: (nextUrl: string) => void;
  baseBranch: string;
  setBaseBranch: Dispatch<SetStateAction<string>>;
  setSlugTouched: Dispatch<SetStateAction<boolean>>;
  setTargetId: Dispatch<SetStateAction<string>>;
  displayName: string;
  setNameTouched: Dispatch<SetStateAction<boolean>>;
  setDisplayName: Dispatch<SetStateAction<string>>;
  yamlTouched: boolean;
  resetStarterTemplate: () => void;
  pipelineYaml: string;
  setYamlTouched: Dispatch<SetStateAction<boolean>>;
  setPipelineYaml: Dispatch<SetStateAction<string>>;
  existingEnvKeys: string[];
  clearEnv: boolean;
  setClearEnv: Dispatch<SetStateAction<boolean>>;
  setEnvText: Dispatch<SetStateAction<string>>;
  envText: string;
  clearSystemEnv: boolean;
  setClearSystemEnv: Dispatch<SetStateAction<boolean>>;
  systemEnvText: string;
  setSystemEnvText: Dispatch<SetStateAction<string>>;
  editTargetId: string | null;
  preparingSandbox: boolean;
  submitting: boolean;
  handlePrepareSandboxImage: (forTargetId: string) => Promise<void>;
  onClose: () => void;
}

export function RepositoryForm({
  handleSubmit,
  submitError,
  isEditMode,
  targetId,
  githubConnected,
  githubRepos,
  handleSelectGithubRepo,
  repoUrl,
  handleRepoUrlChange,
  baseBranch,
  setBaseBranch,
  setSlugTouched,
  setTargetId,
  displayName,
  setNameTouched,
  setDisplayName,
  yamlTouched,
  resetStarterTemplate,
  pipelineYaml,
  setYamlTouched,
  setPipelineYaml,
  existingEnvKeys,
  clearEnv,
  setClearEnv,
  setEnvText,
  envText,
  clearSystemEnv,
  setClearSystemEnv,
  systemEnvText,
  setSystemEnvText,
  editTargetId,
  preparingSandbox,
  submitting,
  handlePrepareSandboxImage,
  onClose,
}: RepositoryFormProps) {
  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {submitError && <InlineAlert tone="danger">{submitError}</InlineAlert>}

      {/* Step 1: Repository & Branch */}
      <RepositoryFields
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
      />

      {isEditMode && editTargetId && (
        <EnvironmentProposalPanel
          editTargetId={editTargetId}
          pipelineYaml={pipelineYaml}
          setPipelineYaml={setPipelineYaml}
          setYamlTouched={setYamlTouched}
          existingEnvKeys={existingEnvKeys}
          envText={envText}
          setEnvText={setEnvText}
        />
      )}

      {/* Step 2: Build & Run Pipeline YAML */}
      <PipelineFields
        isEditMode={isEditMode}
        yamlTouched={yamlTouched}
        resetStarterTemplate={resetStarterTemplate}
        pipelineYaml={pipelineYaml}
        setYamlTouched={setYamlTouched}
        setPipelineYaml={setPipelineYaml}
      />

      {/* Step 3: Vaulted Sandbox Environment Variables (.env) */}
      <EnvironmentFields
        isEditMode={isEditMode}
        existingEnvKeys={existingEnvKeys}
        clearEnv={clearEnv}
        setClearEnv={setClearEnv}
        setEnvText={setEnvText}
        envText={envText}
        clearSystemEnv={clearSystemEnv}
        setClearSystemEnv={setClearSystemEnv}
        systemEnvText={systemEnvText}
        setSystemEnvText={setSystemEnvText}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
        <div>
          {isEditMode && editTargetId && (
            <Button
              type="button"
              variant="secondary"
              disabled={preparingSandbox || submitting}
              onClick={() => void handlePrepareSandboxImage(editTargetId)}
            >
              <Container className="h-3.5 w-3.5" />
              {preparingSandbox ? 'Building Sandbox Image…' : 'Rebuild Sandbox Image'}
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting
              ? isEditMode
                ? 'Saving Pipeline…'
                : 'Cloning & Indexing…'
              : isEditMode
                ? 'Save Pipeline & Sync'
                : 'Clone & Onboard Service'}
          </Button>
        </div>
      </div>
    </form>
  );
}
