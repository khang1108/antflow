import { Plus, Trash2, UserCheck } from 'lucide-react';
import type { DigitalWorker } from '@domain/index';
import { Avatar } from '@/shared/ui/Avatar';

interface WorkerCardProps {
  worker: DigitalWorker;
  onViewProfile: (workerId: string) => void;
  onStartSession: (worker: DigitalWorker) => void;
  onDelete?: (worker: DigitalWorker) => void;
}

export function WorkerCard({
  worker,
  onViewProfile,
  onStartSession,
  onDelete,
}: WorkerCardProps) {
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5 transition-colors hover:border-[#455373]">
      <div className="flex items-start justify-between gap-2">
        <Avatar initials={worker.initials} src={worker.avatarUrl} color={worker.accentColor} size="md" className="h-11 w-11 text-[15px]" />
        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(worker)}
            aria-label={`Delete ${worker.name}`}
            title={`Delete ${worker.name}`}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[#26344c] bg-[#121e34] text-[#8c9eb6] transition-colors hover:border-[#7f3947] hover:bg-[#3a2430] hover:text-[#ffc2c8]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div>
        <div className="text-[15px] font-bold text-[#edf3ff]">{worker.name}</div>
        <div className="mt-1 text-[11px] text-[#99abc4]">
          {worker.role} · {worker.department}
        </div>
      </div>

      <p className="min-h-[54px] text-xs leading-relaxed text-[#a8b6cb]">
        {worker.summary}
      </p>

      <div className="flex justify-between gap-2 border-t border-[#1c2a42] pt-3.5 text-[11px] text-[#8294af]">
        <div>
          <span>Success rate</span>
          <strong className="mt-1 block text-[15px] text-[#dce5f5]">
            {worker.demoMetrics.successRate}%
          </strong>
        </div>
        <div>
          <span>Assignments</span>
          <strong className="mt-1 block text-[15px] text-[#dce5f5]">
            {worker.demoMetrics.assignmentCount}
          </strong>
        </div>
        <div>
          <span>Reports to</span>
          <strong className="mt-1 flex items-center gap-1 text-[11px] text-[#dce5f5]">
            <UserCheck className="h-3 w-3 text-[#8898b3]" />
            {worker.accountableHumanName}
          </strong>
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onViewProfile(worker.id)}
          className="inline-flex flex-1 items-center justify-center rounded-lg border border-[#26344c] bg-[#121e34] px-2.5 py-1.5 text-[11px] font-semibold text-[#edf3ff] hover:border-[#657490] hover:bg-[#1c2a43]"
        >
          View profile
        </button>
        <button
          type="button"
          onClick={() => onStartSession(worker)}
          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-[#a28cff] bg-[#a28cff] px-2.5 py-1.5 text-[11px] font-semibold text-[#141329] hover:bg-[#b4a4ff]"
        >
          <Plus className="h-3.5 w-3.5" />
          Session
        </button>
      </div>
    </article>
  );
}
