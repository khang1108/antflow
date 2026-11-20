import { useState, type FormEvent } from 'react';
import { Users } from 'lucide-react';
import { Avatar } from '@/shared/ui/Avatar';
import { cn } from '@/shared/lib/cn';
import { Modal } from '@/shared/ui/Modal';
import { useWorkforceStore } from '@/store/useWorkforceStore';

interface CreateTeamModalProps {
  open: boolean;
  onClose: () => void;
}

export function CreateTeamModal({ open, onClose }: CreateTeamModalProps) {
  const workers = useWorkforceStore((s) => s.workers);
  const createTeam = useWorkforceStore((s) => s.createTeam);

  const [name, setName] = useState('');
  const [bu, setBu] = useState('');
  const [fsu, setFsu] = useState('');
  const [mission, setMission] = useState('');
  const [purpose, setPurpose] = useState('');
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const toggleWorker = (workerId: string, checked: boolean) => {
    setSelectedWorkerIds((prev) =>
      checked
        ? Array.from(new Set([...prev, workerId]))
        : prev.filter((id) => id !== workerId),
    );
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      createTeam({
        name,
        bu,
        fsu,
        mission,
        purpose,
        workerIds: selectedWorkerIds,
      });
      setName('');
      setBu('');
      setFsu('');
      setMission('');
      setPurpose('');
      setSelectedWorkerIds([]);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create team.');
    }
  };

  const inputClass =
    'rounded-lg border border-[#384761] bg-[#0d1729] px-3 py-2 text-xs text-[#e4ecfa] placeholder:text-[#5c708f] focus:border-[#7c66dc] focus:outline-none';

  return (
    <Modal
      open={open}
      title="Create team"
      onClose={onClose}
      maxWidthClassName="max-w-[640px]"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-[#5f3947] bg-[#3a2430] px-3 py-2 text-xs text-[#ffc2c8]">
            {error}
          </div>
        )}

        <div className="max-h-[64vh] space-y-4 overflow-y-auto pr-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd] sm:col-span-2">
              <span>
                Team name <span className="text-[#f87171]">*</span>
              </span>
              <input
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Core Platform Squad"
                className={inputClass}
              />
            </label>

            <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
              BU (optional)
              <input
                maxLength={40}
                value={bu}
                onChange={(e) => setBu(e.target.value)}
                placeholder="e.g. GEU, C99"
                className={inputClass}
              />
            </label>

            <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
              FSU (optional)
              <input
                maxLength={40}
                value={fsu}
                onChange={(e) => setFsu(e.target.value)}
                placeholder="e.g. FDS, SME"
                className={inputClass}
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
            <span>
              Team mission <span className="text-[#f87171]">*</span>
            </span>
            <textarea
              required
              rows={2}
              maxLength={500}
              value={mission}
              onChange={(e) => setMission(e.target.value)}
              placeholder="Core responsibilities and operational scope of this team..."
              className={inputClass}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
            Team purpose / business goal
            <textarea
              rows={2}
              maxLength={500}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Expected business outcomes and collaboration target..."
              className={inputClass}
            />
          </label>

          <div className="space-y-2 rounded-xl border border-[#26344c] bg-[#0e1729]/70 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#cfdcf0]">
                <Users className="h-3.5 w-3.5 text-[#9c82ff]" />
                Assign digital workers ({selectedWorkerIds.length} selected)
              </span>
              <span className="text-[11px] text-[#7f91ad]">
                Workers can belong to multiple teams
              </span>
            </div>

            {workers.length > 0 ? (
              <div className="max-h-48 divide-y divide-[#1a2538] overflow-y-auto rounded-lg border border-[#26344c] bg-[#0b1322]">
                {workers.map((worker) => {
                  const checked = selectedWorkerIds.includes(worker.id);
                  return (
                    <label
                      key={worker.id}
                      className={cn(
                        'flex cursor-pointer items-center gap-3 px-3 py-2 text-xs transition-colors hover:bg-[#131f36]',
                        checked && 'bg-[#171d36]',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => toggleWorker(worker.id, e.target.checked)}
                        className="h-4 w-4 rounded border-[#384761] bg-[#0d1729] accent-[#8e74f6]"
                      />
                      <Avatar
                        initials={worker.initials}
                        src={worker.avatarUrl}
                        color={worker.accentColor}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[#e4ecfa]">
                          {worker.name}
                        </div>
                        <div className="truncate text-[11px] text-[#7f91ad]">
                          {worker.role} · {worker.department}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-[#7f91ad]">
                No digital workers available yet. Create workers first to assign them.
              </p>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2.5 border-t border-[#26344c] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#384761] bg-[#16233a] px-3.5 py-2 text-xs font-medium text-[#d4e0f2] hover:bg-[#1e304e]"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-lg border border-[#8e74f6] bg-[#9c82ff] px-4 py-2 text-xs font-semibold text-[#110f24] hover:bg-[#ab95ff]"
          >
            Create team
          </button>
        </div>
      </form>
    </Modal>
  );
}
