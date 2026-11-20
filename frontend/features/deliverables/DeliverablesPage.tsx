import { GitPullRequest } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Avatar } from '@/shared/ui/Avatar';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';

export function DeliverablesPage() {
  const pullRequests = useWorkforceStore((s) => s.pullRequests);
  const workers = useWorkforceStore((s) => s.workers);

  return (
    <div>
      <PageHeader
        title="Deliverables & pull requests"
        subtitle="Engineering deliverables, checks and review state. Other worker roles produce non-code artifacts."
      />

      {pullRequests.length === 0 ? (
        <EmptyState
          icon={<GitPullRequest className="h-5 w-5" />}
          title="No deliverables yet"
          description="Artifacts, diffs, and pull requests produced by worker sessions will appear here."
        />
      ) : (
        <div className="overflow-hidden rounded-[13px] border border-[#26344c] bg-[#0e1729]">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#1c2a42] text-[10px] font-bold tracking-wider text-[#788ba7] uppercase">
                <th className="px-5 py-3.5">Pull request</th>
              <th className="px-5 py-3.5">Owner</th>
              <th className="px-5 py-3.5">Checks</th>
              <th className="px-5 py-3.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {pullRequests.map((pr) => {
              const worker = workers.find((w) => w.id === pr.workerId);
              return (
                <tr
                  key={pr.id}
                  className="border-b border-[#1b2940] text-xs text-[#c7d3e4] last:border-b-0 hover:bg-[#152138]"
                >
                  <td className="px-5 py-3.5">
                    <strong className="block text-[#e8effe]">
                      #{pr.number} · {pr.title}
                    </strong>
                    <span className="mt-1 block text-[11px] text-[#8898b3]">
                      {pr.repo} · <span className="font-mono">{pr.branch}</span>
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    {worker ? (
                      <div className="flex items-center gap-2.5">
                        <Avatar
                          initials={worker.initials}
                          color={worker.accentColor}
                          size="sm"
                        />
                        <div>
                          <strong className="block text-xs text-[#e8effe]">
                            {worker.name}
                          </strong>
                          <span className="block text-[10px] text-[#8898b3]">
                            {worker.role}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <span className="text-[#8898b3]">Unknown worker</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5">{pr.checksSummary}</td>
                  <td className="px-5 py-3.5">
                    <StatusPill status={pr.status} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}

      <div className="mt-4 rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5 text-xs leading-relaxed text-[#aabbd0]">
        <h2 className="mb-2 text-sm font-semibold text-[#edf3ff]">
          GitHub integration status: Not connected
        </h2>
        <p>
          Connect GitHub and isolated Git worktree execution (Milestones 3 &amp; 5) to inspect
          real diffs, CI checks, and pull requests with explicit human approval before any remote
          mutation.
        </p>
      </div>
    </div>
  );
}
