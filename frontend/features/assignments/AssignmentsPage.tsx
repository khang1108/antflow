import { Plus } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Avatar } from '@/shared/ui/Avatar';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';

interface AssignmentsPageProps {
  onOpenNewAssignment: () => void;
}

export function AssignmentsPage({ onOpenNewAssignment }: AssignmentsPageProps) {
  const assignments = useWorkforceStore((s) => s.assignments);
  const workers = useWorkforceStore((s) => s.workers);

  return (
    <div>
      <PageHeader
        title="Assignments"
        subtitle="Work units have business goals, owners, priority and measurable outputs."
        actions={
          <button
            type="button"
            onClick={onOpenNewAssignment}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3.5 py-2 text-xs font-semibold text-[#0a1020] hover:bg-[#fb923c]"
          >
            <Plus className="h-4 w-4" />
            New assignment
          </button>
        }
      />

      <div className="overflow-hidden rounded-[13px] border border-[#26344c] bg-[#0e1729]">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[#1c2a42] text-[10px] font-bold tracking-wider text-[#788ba7] uppercase">
              <th className="px-5 py-3.5">Assignment</th>
              <th className="px-5 py-3.5">Worker</th>
              <th className="px-5 py-3.5">Priority</th>
              <th className="px-5 py-3.5">Project</th>
              <th className="px-5 py-3.5">Status</th>
            </tr>
          </thead>
          <tbody>
            {assignments.map((assignment) => {
              const worker = workers.find((w) => w.id === assignment.workerId);
              return (
                <tr
                  key={assignment.id}
                  className="border-b border-[#1b2940] text-xs text-[#c7d3e4] last:border-b-0 hover:bg-[#152138]"
                >
                  <td className="px-5 py-3.5">
                    <strong className="block text-[#e8effe]">{assignment.title}</strong>
                    <span className="mt-1 block font-mono text-[10px] text-[#8898b3]">
                      {assignment.id}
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
                  <td className="px-5 py-3.5 capitalize">{assignment.priority}</td>
                  <td className="px-5 py-3.5">{assignment.project}</td>
                  <td className="px-5 py-3.5">
                    <StatusPill status={assignment.state} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
