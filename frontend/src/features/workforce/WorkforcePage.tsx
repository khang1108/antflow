import { useEffect, useState } from 'react';
import { Search, Users } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { workersApi, type WorkerOperationalMetricsDto } from '@/shared/api/workersApi';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { cn } from '@/shared/lib/cn';
import { WorkerCard } from './WorkerCard';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'qualifying', label: 'Qualifying' },
  { id: 'draft', label: 'Draft' },
];

export function WorkforcePage() {
  const workers = useWorkforceStore((s) => s.workers);
  const filter = useWorkforceStore((s) => s.workerFilter);
  const search = useWorkforceStore((s) => s.workerSearch);
  const setFilter = useWorkforceStore((s) => s.setWorkerFilter);
  const setSearch = useWorkforceStore((s) => s.setWorkerSearch);
  const selectWorker = useWorkforceStore((s) => s.selectWorker);

  const [metricsById, setMetricsById] = useState<Map<string, WorkerOperationalMetricsDto>>(
    () => new Map(),
  );

  useEffect(() => {
    let active = true;
    void workersApi
      .listWorkers()
      .then((res) => {
        if (!active) return;
        const next = new Map<string, WorkerOperationalMetricsDto>();
        for (const bw of res.workers) {
          if (bw.metrics) {
            next.set(bw.id, bw.metrics);
          }
        }
        setMetricsById(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const filtered = workers.filter((w) => {
    const matchesFilter = filter === 'all' || w.lifecycle === filter;
    const haystack = `${w.name} ${w.role} ${w.department}`.toLowerCase();
    return matchesFilter && haystack.includes(search.toLowerCase());
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Response Team"
        subtitle="Fixed 24/7 security response roster. Manage AI models, accountability, IAM restrictions, and suspension."
      />

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="inline-flex rounded-md border border-zinc-800 bg-[#111114] p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                'rounded px-2.5 py-1 text-xs font-medium transition-colors',
                filter === f.id
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200',
              )}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="search"
            aria-label="Search workers"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search workers or roles…"
            className="h-8 w-full rounded-md border border-zinc-800 bg-[#111114] pr-3 pl-8 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600 sm:w-64"
          />
        </div>
      </div>

      {filtered.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((worker) => (
            <WorkerCard
              key={worker.id}
              worker={worker}
              metrics={metricsById.get(worker.id)}
              onViewProfile={selectWorker}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No matching workers"
          description="Try another lifecycle filter or search term."
        />
      )}
    </div>
  );
}
