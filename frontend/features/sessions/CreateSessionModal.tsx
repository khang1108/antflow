import { useState, type FormEvent } from 'react';
import { Modal } from '@/shared/ui/Modal';
import { useWorkforceStore } from '@/store/useWorkforceStore';

interface CreateSessionModalProps {
  open: boolean;
  onClose: () => void;
}

export function CreateSessionModal({ open, onClose }: CreateSessionModalProps) {
  const orgId = useWorkforceStore((s) => s.organization.id);
  const workers = useWorkforceStore((s) => s.workers);
  const createSession = useWorkforceStore((s) => s.createSession);

  const [workerId, setWorkerId] = useState(workers[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [project, setProject] = useState('General Operations');

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const targetWorkerId = workerId || workers[0]?.id;
    if (!targetWorkerId) return;
    createSession({
      orgId,
      workerId: targetWorkerId,
      title,
      project,
    });
    setTitle('');
    onClose();
  };

  return (
    <Modal open={open} title="Start worker session" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
          Digital worker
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

        <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
          Session title
          <input
            required
            maxLength={100}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Analyze weekly revenue variance"
            className="rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2.5 text-xs text-[#e4ecfa]"
          />
        </label>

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
            Create session
          </button>
        </div>
      </form>
    </Modal>
  );
}
