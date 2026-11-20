import { useState, type FormEvent } from 'react';
import type { AssignmentPriority } from '@domain/index';
import { Modal } from '@/shared/ui/Modal';
import { useWorkforceStore } from '@/store/useWorkforceStore';

interface CreateAssignmentModalProps {
  open: boolean;
  onClose: () => void;
}

export function CreateAssignmentModal({
  open,
  onClose,
}: CreateAssignmentModalProps) {
  const orgId = useWorkforceStore((s) => s.organization.id);
  const workers = useWorkforceStore((s) => s.workers);
  const createAssignment = useWorkforceStore((s) => s.createAssignment);

  const [title, setTitle] = useState('');
  const [workerId, setWorkerId] = useState(workers[0]?.id ?? '');
  const [project, setProject] = useState('General Operations');
  const [priority, setPriority] = useState<AssignmentPriority>('normal');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const targetWorkerId = workerId || workers[0]?.id;
    if (!targetWorkerId) return;
    createAssignment({
      orgId,
      workerId: targetWorkerId,
      title,
      businessGoal: title,
      project,
      priority,
    });
    setTitle('');
    onClose();
  };

  return (
    <Modal open={open} title="Create assignment" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
          Title
          <input
            required
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What business outcome is expected?"
            className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2.5 text-xs text-[#e4ecfa]"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
          Assigned digital worker
          <select
            required
            value={workerId || workers[0]?.id || ''}
            onChange={(e) => setWorkerId(e.target.value)}
            className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2.5 text-xs text-[#e4ecfa]"
          >
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {w.role}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
            Project
            <input
              required
              maxLength={80}
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2.5 text-xs text-[#e4ecfa]"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
            Priority
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as AssignmentPriority)}
              className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2.5 text-xs text-[#e4ecfa]"
            >
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </label>
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#26344c] bg-[#121e34] px-3.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#1c2a43]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg border border-[#a28cff] bg-[#a28cff] px-3.5 py-2 text-xs font-semibold text-[#141329] hover:bg-[#b4a4ff]"
          >
            Create assignment
          </button>
        </div>
      </form>
    </Modal>
  );
}
