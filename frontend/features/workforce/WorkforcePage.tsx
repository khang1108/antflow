import { Plus, Search, Users } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { EmptyState } from '@/shared/ui/EmptyState';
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
                  ? 'border-[#62528c] bg-[#292542] text-[#f0eaff]'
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
    </div>
  );
}
