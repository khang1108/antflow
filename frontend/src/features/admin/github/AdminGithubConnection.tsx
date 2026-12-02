import {
  type GitHubAuthorizedRepoDto,
  type GitHubIntegrationStatusDto
} from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import {
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Unplug
} from 'lucide-react';

interface AdminGithubConnectionProps {
  githubStatus: GitHubIntegrationStatusDto | null;
  githubError: string | null;
  githubBusy: boolean;
  handleLoadGitHubRepos: () => Promise<void>;
  handleAuthorizeGitHub: () => Promise<void>;
  handleDisconnectGitHub: () => Promise<void>;
  githubRepos: GitHubAuthorizedRepoDto[] | null;
}

export function AdminGithubConnection({
  githubStatus,
  githubError,
  githubBusy,
  handleLoadGitHubRepos,
  handleAuthorizeGitHub,
  handleDisconnectGitHub,
  githubRepos,
}: AdminGithubConnectionProps) {
  return (
    <section className="af-island space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-3.5">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">GitHub Connection</h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-400">
            Connect repositories for Draft PR publishing. Human approval or a signed policy is always enforced.
          </p>
        </div>

        {githubStatus && (
          <StatusPill
            status={
              githubStatus.mode === 'not_connected' ? 'not_connected' : 'connected'
            }
          />
        )}
      </div>

      {githubError && <InlineAlert tone="danger">{githubError}</InlineAlert>}

      {githubStatus?.mode === 'github_app' && githubStatus.installation ? (
        <div className="af-subcard space-y-3.5 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-zinc-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <strong className="font-medium text-zinc-100">
                @{githubStatus.installation.accountLogin}
              </strong>
              <span className="font-mono text-[0.75rem] text-zinc-400">
                {githubStatus.installation.accountType} · {githubStatus.installation.repositorySelection} repos · #{githubStatus.installation.installationId}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="xs"
                disabled={githubBusy}
                onClick={() => void handleLoadGitHubRepos()}
              >
                View Authorized Repos
              </Button>
              <Button
                variant="secondary"
                size="xs"
                disabled={githubBusy}
                onClick={() => void handleAuthorizeGitHub()}
              >
                Manage Repos
                <ExternalLink className="h-3 w-3" />
              </Button>
              <Button
                variant="danger"
                size="xs"
                disabled={githubBusy}
                onClick={() => void handleDisconnectGitHub()}
              >
                <Unplug className="h-3 w-3" />
                Disconnect
              </Button>
            </div>
          </div>

          {githubRepos && (
            <div className="space-y-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
              <div className="text-[0.75rem] font-medium text-zinc-400">
                Authorized Repositories ({githubRepos.length})
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {githubRepos.map((repo) => (
                  <a
                    key={repo.id}
                    href={repo.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2 rounded-full border border-[var(--border-input)] bg-[#121217] px-3.5 py-2 font-mono text-[0.75rem] text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100"
                  >
                    <span className="truncate">{repo.fullName}</span>
                    <span className="shrink-0 text-[0.6875rem] text-zinc-400">
                      {repo.private ? 'private' : 'public'} · {repo.defaultBranch}
                    </span>
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="af-subcard flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
          <div className="text-zinc-400">
            {githubStatus?.mode === 'pat_fallback' ? (
              <span>
                Using static PAT fallback from <code className="font-mono text-zinc-200">backend/.env</code>. Authorize a GitHub App for installation-scoped access.
              </span>
            ) : githubStatus?.configured ? (
              <span>
                GitHub App <code className="font-mono text-zinc-200">{githubStatus.appSlug}</code> is ready to authorize.
              </span>
            ) : (
              <span>
                Configure <code className="font-mono text-zinc-200">ANTFLOW_GITHUB_APP_ID</code>,{' '}
                <code className="font-mono text-zinc-200">ANTFLOW_GITHUB_APP_SLUG</code>, and{' '}
                <code className="font-mono text-zinc-200">ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH</code> in{' '}
                <code className="font-mono text-zinc-200">backend/.env</code> to enable GitHub App authorization.
              </span>
            )}
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={githubBusy || !githubStatus?.configured}
            onClick={() => void handleAuthorizeGitHub()}
          >
            <GitBranch className="h-3.5 w-3.5" />
            Authorize GitHub App
          </Button>
        </div>
      )}
    </section>
  );
}
