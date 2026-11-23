import { FlaskConical } from 'lucide-react';

export function DemoBanner() {
  return (
    <div className="mb-6 flex items-center gap-3 rounded-xl border border-[#453f6b] bg-gradient-to-r from-[#211f3b] to-[#15263b] px-4 py-3 text-xs text-[#c5bff6]">
      <FlaskConical className="h-4 w-4 shrink-0 text-[#b5a3ff]" />
      <span>
        <strong className="text-[#e5ddff]">Demo mode (Milestone 0).</strong> This interface runs
        on local sample storage. Codex runtime, SQLite persistence, and GitHub integration are
        currently <code className="rounded bg-[#11192d] px-1.5 py-0.5">Not connected</code>.
      </span>
    </div>
  );
}
