import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPlus,
  ExternalLink,
  RotateCcw,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Avatar } from '@/shared/ui/Avatar';
import { createId } from '@/shared/lib/format';
import { OFFICE_ANCHORS_BY_ID } from '../simulation/floorPlan';
import { OFFICE_STATUS_META, ZONE_LABELS } from '../model/tokens';
import type {
  ConnectionState,
  OfficeWorker,
  TaskAck,
  TaskCommand,
} from '../model/types';

interface OfficeInspectorPanelProps {
  worker: OfficeWorker;
  connectionState: ConnectionState;
  onClose: () => void;
  onSubmitTask: (command: TaskCommand) => Promise<TaskAck>;
  onRemoveFromOffice: (workerId: string) => void;
  onOpenWorkerProfile: (workerId: string) => void;
  onOpenAssignments: () => void;
}

export function OfficeInspectorPanel({
  worker,
  connectionState,
  onClose,
  onSubmitTask,
  onRemoveFromOffice,
  onOpenWorkerProfile,
  onOpenAssignments,
}: OfficeInspectorPanelProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [priority, setPriority] = useState<TaskCommand['priority']>('normal');
  const [project, setProject] = useState('Digital Workforce Office');
  const [idempotencyKey, setIdempotencyKey] = useState(() => createId('idem'));

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastAck, setLastAck] = useState<TaskAck | null>(null);

  const statusMeta = OFFICE_STATUS_META[worker.status];
  const deskAnchor = OFFICE_ANCHORS_BY_ID.get(worker.deskAnchorId);
  const isOffline = connectionState === 'disconnected' || connectionState === 'reconnecting';
  const canAssign = !isOffline && worker.status !== 'offline';

  const formattedUpdated = (() => {
    const dt = new Date(worker.lastUpdatedAt);
    return Number.isNaN(dt.getTime())
      ? worker.lastUpdatedAt
      : dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  })();

  const executeSubmit = async (keyToUse: string) => {
    const trimmedTitle = title.trim();
    const trimmedInstructions = instructions.trim();
    if (!trimmedTitle) {
      setFormError('Please enter a task title.');
      return;
    }
    if (!trimmedInstructions) {
      setFormError('Please enter task instructions.');
      return;
    }
    if (submitting) return;

    setSubmitting(true);
    setFormError(null);

    try {
      const ack = await onSubmitTask({
        workerId: worker.workerId,
        title: trimmedTitle,
        instructions: trimmedInstructions,
        priority,
        project: project.trim() || 'Digital Workforce Office',
        idempotencyKey: keyToUse,
      });
      setLastAck(ack);
      setTitle('');
      setInstructions('');
      setIdempotencyKey(createId('idem'));
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to submit task');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    void executeSubmit(idempotencyKey);
  };

  return (
    <aside
      aria-label="Worker inspector"
      className="pointer-events-auto absolute bottom-16 right-3 top-14 z-10 flex w-80 flex-col overflow-hidden rounded-xl border border-[#26344c] bg-[#0e1729]/95 text-[#edf3ff] shadow-2xl backdrop-blur sm:w-96"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-[#1c2a42] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar
            initials={worker.initials}
            src={worker.avatarUrl}
            color="blue"
            size="md"
            className="border border-[#2b3f61]"
          />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-[#edf3ff]">
              {worker.displayName}
            </h2>
            <p className="truncate text-[11px] font-medium text-[#8898b3]">
              {worker.role} · {worker.department}
            </p>
            <p className="truncate font-mono text-[10px] text-[#8898b3]">
              id: {worker.workerId}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[#8898b3] hover:bg-[#17243a] hover:text-[#edf3ff]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
        {/* Status + location */}
        <div className="rounded-lg border border-[#1e2e49] bg-[#121e34]/85 p-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold"
              style={{
                color: statusMeta.color,
                backgroundColor: statusMeta.bg,
                borderColor: statusMeta.border,
              }}
            >
              {statusMeta.label}
            </span>
            <span className="text-[10px] font-medium text-[#8898b3]">
              Updated {formattedUpdated}
            </span>
          </div>
          {isOffline && (
            <p className="mt-1.5 text-[10px] font-semibold text-[#f87171]">
              Connection offline — status shown above may be stale.
            </p>
          )}
          <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#1e2e49] pt-2 text-[11px]">
            <div>
              <span className="block text-[10px] text-[#8898b3]">Home Desk</span>
              <span className="font-mono font-semibold text-[#edf3ff]">
                {worker.deskAnchorId}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-[#8898b3]">Home Zone</span>
              <span className="font-semibold text-[#edf3ff]">
                {deskAnchor ? ZONE_LABELS[deskAnchor.zoneId] : 'Workstations'}
              </span>
            </div>
          </div>
          {worker.accountableHumanName && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#8898b3]">
              <UserCheck className="h-3.5 w-3.5 text-[#60a5fa]" />
              <span>Owner: {worker.accountableHumanName}</span>
            </div>
          )}
        </div>

        {/* Active Task card */}
        <div className="rounded-lg border border-[#1e2e49] bg-[#121e34]/85 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wide text-[#8898b3] uppercase">
              Current Task / Activity
            </span>
            {worker.activeTaskId && (
              <button
                type="button"
                onClick={onOpenAssignments}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#60a5fa] hover:underline"
              >
                Assignments <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>
          {worker.activeTaskTitle ? (
            <div className="mt-1.5">
              <p className="text-xs font-semibold text-[#edf3ff]">
                {worker.activeTaskTitle}
              </p>
              {worker.activeTaskId && (
                <p className="mt-0.5 font-mono text-[10px] text-[#8898b3]">
                  {worker.activeTaskId}
                </p>
              )}
              {worker.activityLabel && (
                <p className="mt-1 text-[11px] text-[#8898b3]">{worker.activityLabel}</p>
              )}
            </div>
          ) : (
            <p className="mt-1.5 text-[11px] text-[#8898b3]">
              {worker.activityLabel || 'No active task assigned yet.'}
            </p>
          )}
          {worker.errorMessage && (
            <p className="mt-2 rounded border border-[#f87171]/40 bg-[#2c141b] px-2 py-1 text-[11px] font-medium text-[#fecaca]">
              {worker.errorMessage}
            </p>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!canAssign}
            onClick={() => {
              setFormOpen((v) => !v);
              setFormError(null);
            }}
            title={
              !canAssign
                ? isOffline
                  ? 'Reconnect before assigning tasks'
                  : 'Worker is offline'
                : 'Assign a new task to this worker'
            }
            className={cn(
              'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors',
              canAssign
                ? 'border-[#3b82f6] bg-[#2563eb] text-white hover:bg-[#3b82f6]'
                : 'cursor-not-allowed border-[#26344c] bg-[#151f33] text-[#64748b]',
            )}
          >
            <ClipboardPlus className="h-3.5 w-3.5" />
            <span>{formOpen ? 'Close assignment form' : 'Assign task'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenWorkerProfile(worker.workerId)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#2b3e5e] bg-[#121e34] px-2.5 py-2 text-xs font-semibold text-[#edf3ff] hover:bg-[#1a2b48]"
          >
            Profile
          </button>

          <button
            type="button"
            onClick={() => onRemoveFromOffice(worker.workerId)}
            title="Remove worker from 3D office (keeps worker in Studio)"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#f87171]/40 bg-[#2c141b]/85 px-2.5 py-2 text-xs font-semibold text-[#fecaca] transition-colors hover:border-[#f87171] hover:bg-[#3f1c26]"
          >
            <UserMinus className="h-3.5 w-3.5" />
            <span>Remove from Office</span>
          </button>
        </div>

        {/* Truthful Accepted confirmation */}
        {lastAck && lastAck.workerId === worker.workerId && (
          <div className="rounded-lg border border-[#2e9365]/60 bg-[#0d2822] p-3 text-[#a7f3d0]">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#34d399]" />
              <div className="min-w-0 flex-1 text-[11px]">
                <p className="font-bold">Accepted · {lastAck.taskId}</p>
                <p className="mt-0.5 text-[#6ee7b7]">{lastAck.message}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={onOpenAssignments}
                    className="rounded border border-[#34d399]/60 bg-[#12382e] px-2 py-0.5 text-[10px] font-semibold text-[#a7f3d0] hover:bg-[#194a3d]"
                  >
                    View Assignments
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Inline assign-task form */}
        {formOpen && (
          <form
            onSubmit={handleFormSubmit}
            className="space-y-2.5 rounded-lg border border-[#3b82f6] bg-[#121e34] p-3 shadow-lg"
          >
            <div className="border-b border-[#1e2e49] pb-1.5">
              <p className="text-[11px] font-bold text-[#edf3ff]">
                Assign a task to {worker.displayName}
              </p>
              <p className="font-mono text-[10px] text-[#8898b3]">
                target workerId: {worker.workerId}
              </p>
            </div>

            {formError && (
              <div className="flex items-start justify-between gap-2 rounded border border-[#f87171]/50 bg-[#2c141b] p-2 text-[11px] text-[#fecaca]">
                <span className="inline-flex items-start gap-1.5">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{formError}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void executeSubmit(idempotencyKey)}
                  className="inline-flex shrink-0 items-center gap-1 rounded border border-[#f87171]/60 bg-[#3d1b24] px-1.5 py-0.5 text-[10px] font-semibold text-[#fecaca]"
                >
                  <RotateCcw className="h-2.5 w-2.5" /> Retry
                </button>
              </div>
            )}

            <label className="block text-[11px] font-semibold text-[#c7d3e4]">
              Title <span className="text-[#f87171]">*</span>
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Refactor auth token validator"
                className="mt-1 w-full rounded-md border border-[#2b3e5e] bg-[#09101f] px-2.5 py-1.5 text-xs text-[#edf3ff] placeholder:text-[#64748b] focus:border-[#60a5fa] focus:outline-none"
              />
            </label>

            <label className="block text-[11px] font-semibold text-[#c7d3e4]">
              Description / Instructions <span className="text-[#f87171]">*</span>
              <textarea
                required
                rows={3}
                maxLength={1000}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                placeholder="Scope of changes, acceptance criteria, Git branch..."
                className="mt-1 w-full rounded-md border border-[#2b3e5e] bg-[#09101f] px-2.5 py-1.5 text-xs text-[#edf3ff] placeholder:text-[#64748b] focus:border-[#60a5fa] focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[11px] font-semibold text-[#c7d3e4]">
                Priority
                <select
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as TaskCommand['priority'])
                  }
                  className="mt-1 w-full rounded-md border border-[#2b3e5e] bg-[#09101f] px-2 py-1.5 text-xs text-[#edf3ff] focus:border-[#60a5fa] focus:outline-none"
                >
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </label>

              <label className="block text-[11px] font-semibold text-[#c7d3e4]">
                Project
                <input
                  type="text"
                  maxLength={80}
                  value={project}
                  onChange={(e) => setProject(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#2b3e5e] bg-[#09101f] px-2 py-1.5 text-xs text-[#edf3ff] focus:border-[#60a5fa] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-md border border-[#2b3e5e] bg-[#0e1729] px-2.5 py-1.5 text-[11px] font-semibold text-[#8898b3] hover:bg-[#17243a] hover:text-[#edf3ff]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className={cn(
                  'rounded-md border border-[#3b82f6] bg-[#2563eb] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#3b82f6]',
                  submitting && 'cursor-wait opacity-70',
                )}
              >
                {submitting ? 'Submitting...' : 'Assign task'}
              </button>
            </div>
          </form>
        )}

        {/* Recent worker timeline */}
        <div className="rounded-lg border border-[#1e2e49] bg-[#121e34]/85 p-3">
          <h3 className="text-[10px] font-bold tracking-wide text-[#8898b3] uppercase">
            Recent Activity ({worker.recentEvents.length})
          </h3>
          {worker.recentEvents.length === 0 ? (
            <p className="mt-2 text-[11px] text-[#8898b3]">
              No runtime events recorded yet. Status changes appear here when delivered.
            </p>
          ) : (
            <ul className="mt-2 space-y-2">
              {worker.recentEvents.slice(0, 8).map((ev) => (
                <li
                  key={ev.id}
                  className="border-l-2 border-[#60a5fa] pl-2 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-1 text-[10px] text-[#8898b3]">
                    <span className="font-semibold text-[#edf3ff]">
                      {OFFICE_STATUS_META[ev.status].label}
                    </span>
                    <span>
                      {new Date(ev.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-[#c7d3e4]">{ev.summary}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
