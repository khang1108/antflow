import {
  ExternalLink,
  FolderGit2
} from 'lucide-react';
import { TARGET_REPOS } from "../data/targetBriefData";

export function TargetRepositoryCards() {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-zinc-100">3 Target Repositories</h2>
        <span className="font-mono text-[0.72rem] text-zinc-400">
          System: paymesh-e2e
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {TARGET_REPOS.map((repo) => (
          <article key={repo.id} className="af-island flex flex-col justify-between gap-3 p-5">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FolderGit2 className="h-4 w-4 text-zinc-400" />
                  <h3 className="font-mono text-sm font-semibold text-zinc-100">{repo.name}</h3>
                </div>
                <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.68rem] text-zinc-300">
                  {repo.runtime}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-zinc-400">{repo.role}</p>
              <a
                href={repo.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-mono text-[0.7rem] text-sky-400 transition-colors hover:text-sky-300 hover:underline"
              >
                <span className="truncate">{repo.repoUrl}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>

            <div className="space-y-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
              <div className="flex flex-wrap gap-1.5">
                {repo.files.map((f) => (
                  <span
                    key={f}
                    className="rounded-md border border-[#262630] bg-[#14141a] px-2 py-0.5 font-mono text-[0.68rem] text-zinc-300"
                  >
                    {f}
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {repo.cases.map((c) => (
                  <span
                    key={c}
                    className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 font-mono text-[0.68rem] font-medium text-amber-300"
                  >
                    {c}
                  </span>
                ))}
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
