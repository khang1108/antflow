import { INPUT_CLASS, SELECT_CLASS } from '@/features/repositories/onboarding/formClasses';
import {
  type GitHubAuthorizedRepoDto
} from '@/shared/api/integrationsApi';
import {
  FolderGit2,
  GitBranch
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface RepositoryFieldsProps {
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
}

export function RepositoryFields({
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
}: RepositoryFieldsProps) {
  return (
    <section className="af-subcard space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
          <FolderGit2 className="h-3.5 w-3.5 text-zinc-400" />
          <span>1. Git Repository &amp; Branch</span>
        </div>
        {isEditMode && (
          <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
            {targetId}
          </span>
        )}
      </div>

      {!isEditMode && githubConnected && githubRepos.length > 0 && (
        <div>
          <label className="mb-1 block text-[0.75rem] font-medium text-zinc-400">
            Quick-Fill from Connected GitHub App
          </label>
          <select
            defaultValue=""
            onChange={(e) => handleSelectGithubRepo(e.target.value)}
            className={SELECT_CLASS}
          >
            <option value="">— Select an authorized GitHub repository —</option>
            {githubRepos.map((repo) => (
              <option key={repo.id} value={repo.fullName}>
                {repo.fullName} ({repo.private ? 'private' : 'public'} · {repo.defaultBranch})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label
            htmlFor="cicd-repo-url"
            className="mb-1 block text-[0.75rem] font-medium text-zinc-300"
          >
            Repository HTTPS URL
          </label>
          <input
            id="cicd-repo-url"
            value={repoUrl}
            disabled={isEditMode}
            onChange={(e) => handleRepoUrlChange(e.target.value)}
            placeholder="https://github.com/mopay-org/mopay-checkout.git"
            className={`${INPUT_CLASS} font-mono`}
          />
        </div>

        <div>
          <label
            htmlFor="cicd-branch"
            className="mb-1 block text-[0.75rem] font-medium text-zinc-300"
          >
            Base Branch
          </label>
          <div className="relative">
            <GitBranch className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              id="cicd-branch"
              value={baseBranch}
              onChange={(e) => setBaseBranch(e.target.value)}
              placeholder="main"
              className={`${INPUT_CLASS} pl-9 font-mono`}
            />
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="cicd-target-id"
            className="mb-1 block text-[0.75rem] font-medium text-zinc-400"
          >
            Service Slug (`targetId`)
          </label>
          <input
            id="cicd-target-id"
            value={targetId}
            disabled={isEditMode}
            onChange={(e) => {
              setSlugTouched(true);
              setTargetId(e.target.value);
            }}
            placeholder="mopay-checkout"
            className={`${INPUT_CLASS} font-mono`}
          />
        </div>

        <div>
          <label
            htmlFor="cicd-display-name"
            className="mb-1 block text-[0.75rem] font-medium text-zinc-400"
          >
            Display Name
          </label>
          <input
            id="cicd-display-name"
            value={displayName}
            onChange={(e) => {
              setNameTouched(true);
              setDisplayName(e.target.value);
            }}
            placeholder="MoPay Checkout Gateway"
            className={INPUT_CLASS}
          />
        </div>
      </div>
    </section>
  );
}
