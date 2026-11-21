import { useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  GitPullRequest,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { securityApi } from '@/shared/api/securityApi';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Avatar } from '@/shared/ui/Avatar';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';

export function DeliverablesPage() {
  const pullRequests = useWorkforceStore((s) => s.pullRequests);
  const workers = useWorkforceStore((s) => s.workers);
  const security = useWorkforceStore((s) => s.security);
  const showToast = useWorkforceStore((s) => s.showToast);

  const [exportingReport, setExportingReport] = useState(false);

  const filteredDecoysCount = security.verifications.filter(
    (v) => v.verdict === 'DISPROVED_FALSE_POSITIVE',
  ).length;

  async function handleExportTt77Report() {
    if (!security.activeSessionId) {
      window.print();
      return;
    }
    setExportingReport(true);
    try {
      const report = await securityApi.getTt77Report(
        security.activeSessionId,
        'markdown',
      );
      const text =
        typeof report === 'string'
          ? report
          : report
            ? JSON.stringify(report, null, 2)
            : '';
      if (!text.trim()) {
        throw new Error('Empty TT-77 report response');
      }
      const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `TT77-report-${security.activeSessionId}.md`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Exported TT-77/2025/TT-NHNN compliance report.');
    } catch {
      window.print();
    } finally {
      setExportingReport(false);
    }
  }

  async function handleDownloadPatch(findingId: string, fallbackDiff?: string) {
    if (security.activeSessionId) {
      try {
        const patch = await securityApi.getTt77Report(
          security.activeSessionId,
          'patch',
          findingId,
        );
        const text =
          typeof patch === 'string'
            ? patch
            : patch
              ? JSON.stringify(patch, null, 2)
              : '';
        if (text.trim()) {
          const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${findingId}.patch`;
          a.click();
          URL.revokeObjectURL(url);
          return;
        }
      } catch {
        // Fall through to in-memory diff if available
      }
    }
    if (fallbackDiff) {
      const blob = new Blob([fallbackDiff], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${findingId}.patch`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      showToast('No patch diff available yet for this finding.');
    }
  }

  const hasSecurityDeliverables =
    security.findingApprovals.length > 0 ||
    security.advisoryReviews.length > 0 ||
    filteredDecoysCount > 0;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Deliverables & TT-77 compliance"
        subtitle="Verified per-finding GitHub Draft PRs, .patch exports, filtered decoys, and Circular 77/2025/TT-NHNN reports."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportingReport}
              onClick={() => void handleExportTt77Report()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#4d84ff] bg-[#1b2e4f] px-3.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#243c66] disabled:opacity-50"
            >
              <FileText className="h-4 w-4 text-[#5a8dee]" />
              {exportingReport ? 'Exporting…' : 'Export TT-77 Report'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2c3f61] bg-[#121e34] px-3 py-2 text-xs font-semibold text-[#c5d3e8] hover:bg-[#1b2942]"
            >
              <Printer className="h-4 w-4" />
              Print PDF
            </button>
          </div>
        }
      />

      {hasSecurityDeliverables && (
        <section className="space-y-3 rounded-2xl border border-[#2a3b59] bg-[#0e1729] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1d2d48] pb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#edf3ff]">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              AntFlow Verified Findings &amp; Draft PRs
            </div>
            <div className="flex flex-wrap gap-2 text-xs text-[#9db4d4]">
              <span>{security.findingApprovals.length} finding gates</span>
              <span>·</span>
              <span className="text-emerald-300">
                {filteredDecoysCount} decoys filtered
              </span>
              <span>·</span>
              <span>{security.advisoryReviews.length} advisory reviews</span>
            </div>
          </div>

          <div className="space-y-2.5">
            {security.findingApprovals.map((apr) => {
              const hasRealPr =
                apr.prMode === 'github_sandbox_draft_pr' && Boolean(apr.prUrl);

              return (
                <div
                  key={apr.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#243452] bg-[#0b1322] p-3.5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-[#1d3154] px-2 py-0.5 font-mono text-xs font-semibold text-[#9cc2ff]">
                        {apr.findingId}
                      </span>
                      <strong className="text-xs text-[#edf3ff]">
                        {apr.findingTitle}
                      </strong>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-[#7f92ad]">
                      Branch: {apr.branchName} · Mode: {apr.prMode}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <StatusPill status={apr.status} />
                    {hasRealPr && apr.prUrl ? (
                      <a
                        href={apr.prUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg bg-[#233a61] px-2.5 py-1.5 text-xs font-semibold text-[#9cc2ff] hover:bg-[#2c4a7a]"
                      >
                        Draft PR #{apr.prNumber}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : (
                      <span className="rounded-lg border border-[#2c3b57] bg-[#132038] px-2.5 py-1 text-[11px] text-[#8c9eb6]">
                        {apr.prMode === 'github_not_connected'
                          ? 'GitHub Not Connected'
                          : 'Read-Only Patch Export'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleDownloadPatch(apr.findingId, apr.unifiedDiff)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#324361] px-2.5 py-1.5 text-xs text-[#c5d3e8] hover:bg-[#1b2942]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      .patch
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {pullRequests.length === 0 && !hasSecurityDeliverables ? (
        <EmptyState
          icon={<GitPullRequest className="h-5 w-5" />}
          title="No deliverables yet"
          description="Artifacts, diffs, and pull requests produced by worker sessions will appear here."
        />
      ) : pullRequests.length > 0 ? (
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
      ) : null}
    </div>
  );
}
