import { useState } from 'react';
import { Plus, Search, Trash2, Users } from 'lucide-react';
import type { DigitalWorker } from '@domain/index';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { ApiError } from '@/shared/api/httpClient';
import { workersApi } from '@/shared/api/workersApi';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Modal } from '@/shared/ui/Modal';
import { PageHeader } from '@/shared/ui/PageHeader';
import { cn } from '@/shared/lib/cn';
import { WorkerCard } from './WorkerCard';

const FILTERS = [
  { id: 'all', label: 'All workers' },
  { id: 'active', label: 'Active' },
  { id: 'qualifying', label: 'Qualifying' },
  { id: 'draft', label: 'Draft' },
];

interface WorkforcePageProps {
  onOpenNewWorker: () => void;
}

export function WorkforcePage({ onOpenNewWorker }: WorkforcePageProps) {
  const orgId = useWorkforceStore((s) => s.organization.id);
  const workers = useWorkforceStore((s) => s.workers);
  const filter = useWorkforceStore((s) => s.workerFilter);
  const search = useWorkforceStore((s) => s.workerSearch);
  const setFilter = useWorkforceStore((s) => s.setWorkerFilter);
  const setSearch = useWorkforceStore((s) => s.setWorkerSearch);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);
  const createSession = useWorkforceStore((s) => s.createSession);
  const removeWorker = useWorkforceStore((s) => s.removeWorker);

  const [workerToDelete, setWorkerToDelete] = useState<DigitalWorker | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleConfirmDelete = async () => {
    if (!workerToDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await workersApi.deleteWorker(workerToDelete.id);
      removeWorker(workerToDelete.id);
      setWorkerToDelete(null);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 404) {
        // Local-only worker without a backend record can still be removed locally
        removeWorker(workerToDelete.id);
        setWorkerToDelete(null);
      } else if (err instanceof ApiError) {
        setDeleteError(`${err.code}: ${err.message}`);
      } else {
        setDeleteError(
          err instanceof Error ? err.message : 'Failed to delete digital worker.',
        );
      }
    } finally {
      setDeleting(false);
    }
  };

  const filtered = workers.filter((w) => {
    const matchesFilter = filter === 'all' || w.lifecycle === filter;
    const haystack = `${w.name} ${w.role} ${w.department}`.toLowerCase();
    return matchesFilter && haystack.includes(search.toLowerCase());
  });

  return (
    <div>
      <PageHeader
        title="Digital workers"
        subtitle="Your organizational roster of role-bound, governed digital personnel."
        actions={
          <button
            type="button"
            onClick={onOpenNewWorker}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#f97316] bg-[#f97316] px-3.5 py-2 text-xs font-semibold text-[#0a1020] hover:bg-[#fb923c]"
          >
            <Plus className="h-4 w-4" />
            Create digital worker
          </button>
        }
      />

      <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                'rounded-lg border px-3 py-1.5 text-[11px] font-medium transition-colors',
                filter === f.id
                  ? 'border-[#a28cff] bg-[#a28cff] font-semibold text-[#141329]'
                  : 'border-[#26344c] bg-[#111c2f] text-[#91a5be] hover:text-white',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#72849f]" />
          <input
            type="search"
            aria-label="Search workers"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search workers or roles..."
            className="w-full rounded-lg border border-[#26344c] bg-[#121e32] py-2 pr-3 pl-9 text-xs text-[#edf3ff] placeholder:text-[#72849f] sm:w-60"
          />
        </div>
      </div>

      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((worker) => (
            <WorkerCard
              key={worker.id}
              worker={worker}
              onViewProfile={selectWorker}
              onStartSession={(w) =>
                createSession({
                  orgId,
                  workerId: w.id,
                  title: `New session with ${w.name}`,
                  project: 'General Operations',
                })
              }
              onDelete={(w) => {
                setDeleteError(null);
                setWorkerToDelete(w);
              }}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Users className="h-8 w-8" />}
          title="No matching workers"
          description="Try another lifecycle filter or create your first digital worker."
        />
      )}

      <Modal
        open={workerToDelete !== null}
        title="Delete digital worker"
        onClose={() => {
          if (!deleting) setWorkerToDelete(null);
        }}
        maxWidthClassName="max-w-[440px]"
      >
        {workerToDelete && (
          <div className="space-y-4">
            {deleteError && (
              <div className="rounded-lg border border-[#5f3947] bg-[#3a2430] px-3 py-2 text-xs text-[#ffc2c8]">
                {deleteError}
              </div>
            )}
            <p className="text-xs leading-relaxed text-[#cfdcf0]">
              Are you sure you want to delete{' '}
              <strong className="text-white">{workerToDelete.name}</strong> (
              {workerToDelete.role})? This permanently removes the worker along with
              its job descriptions, capability grants, and local sessions.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setWorkerToDelete(null)}
                className="rounded-lg border border-[#26344c] bg-[#121e34] px-3.5 py-2 text-xs font-semibold text-[#cfdcf0] hover:bg-[#1c2a43] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#b91c1c] bg-[#dc2626] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#ef4444] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleting ? 'Deleting...' : 'Delete worker'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
