import { ArrowUpRight, FileText } from 'lucide-react';
import type { DigitalWorker, WorkSession } from '@domain/index';

interface SessionInspectorProps {
  session: WorkSession;
  worker?: DigitalWorker;
}

export function SessionInspector({ session, worker }: SessionInspectorProps) {
  const metadata = [
    ['Worker', worker?.name ?? '—'],
    ['Project', session.project],
    ['Status', session.status],
    ['Session ID', session.id],
    ['Adapter', session.providerAdapter],
    ['Environment', session.environmentId],
  ];

  return (
    <aside className="min-w-0 rounded-[13px] border border-[#26344c] bg-[#0e1729] p-4">
      <h3 className="mb-3 text-xs font-semibold text-[#edf3ff]">Session context</h3>
      <div>
        {metadata.map(([label, value]) => (
          <div
            key={label}
            className="flex justify-between gap-2 border-b border-[#1c2a42] py-2.5 text-[11px]"
          >
            <span className="text-[#8192aa]">{label}</span>
            <b className="text-right font-semibold text-[#d9e4f4]">{value}</b>
          </div>
        ))}
      </div>

      <h3 className="mt-5 mb-2.5 text-xs font-semibold text-[#edf3ff]">Artifacts</h3>
      {session.artifactIds.length > 0 ? (
        <div className="space-y-2">
          {session.artifactIds.map((artifact) => (
            <div
              key={artifact}
              className="flex items-center gap-2 rounded-lg border border-[#26344c] bg-[#152138] px-3 py-2.5 text-[11px] text-[#dbe5f5]"
            >
              <FileText className="h-3.5 w-3.5 text-[#9f8cff]" />
              <span className="flex-1 truncate">{artifact}</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[#8497af]" />
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-[#9bacbf]">No artifacts yet.</p>
      )}

      <div className="my-4 border-b border-[#1c2a42]" />
      <p className="text-[11px] leading-relaxed text-[#9bacbf]">
        Execution logs, tool permissions, Git worktree and audit events will appear after
        connecting the Codex runtime adapter.
      </p>
    </aside>
  );
}
