import { useMemo, useState } from 'react';
import type { DigitalWorker } from '@domain/index';
import {
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Plus,
  Search,
  UserMinus,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Avatar } from '@/shared/ui/Avatar';
import { OFFICE_ANCHORS_BY_ID } from '../simulation/floorPlan';
import { OFFICE_WORKER_DRAG_MIME } from '../state/placements';
import { OFFICE_STATUS_META, ZONE_LABELS } from '../model/tokens';
import type { OfficeWorker, WorkerStatus } from '../model/types';

interface OfficeRosterPanelProps {
  studioWorkers: readonly DigitalWorker[];
  placedWorkers: readonly OfficeWorker[];
  selectedWorkerId: string | null;
  onSelectWorker: (workerId: string) => void;
  onPlaceWorker: (workerId: string) => void;
  onRemoveWorkerFromOffice: (workerId: string) => void;
  onStartDragWorker: (workerId: string) => void;
  onEndDragWorker: () => void;
  onCreateWorker: () => void;
}

let cachedBlankDragImage: HTMLImageElement | null = null;
function getBlankDragImage(): HTMLImageElement | null {
  if (typeof Image === 'undefined') return null;
  if (!cachedBlankDragImage) {
    cachedBlankDragImage = new Image();
    cachedBlankDragImage.src =
      'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  }
  return cachedBlankDragImage;
}

const FILTER_OPTIONS: readonly { id: 'all' | 'unplaced' | WorkerStatus; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unplaced', label: 'Outside' },
  { id: 'working', label: 'Working' },
  { id: 'idle', label: 'Idle' },
  { id: 'meeting', label: 'Meeting' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'error', label: 'Error' },
];

export function OfficeRosterPanel({
  studioWorkers,
  placedWorkers,
  selectedWorkerId,
  onSelectWorker,
  onPlaceWorker,
  onRemoveWorkerFromOffice,
  onStartDragWorker,
  onEndDragWorker,
  onCreateWorker,
}: OfficeRosterPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unplaced' | WorkerStatus>('all');

  const placedById = useMemo(
    () => new Map(placedWorkers.map((w) => [w.workerId, w])),
    [placedWorkers],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return studioWorkers.filter((sw) => {
      const placed = placedById.get(sw.id);
      if (statusFilter === 'unplaced') {
        if (placed) return false;
      } else if (statusFilter !== 'all') {
        if (!placed || placed.status !== statusFilter) return false;
      }
      if (!q) return true;
      return (
        sw.name.toLowerCase().includes(q) ||
        sw.role.toLowerCase().includes(q) ||
        sw.id.toLowerCase().includes(q) ||
        sw.department.toLowerCase().includes(q)
      );
    });
  }, [placedById, search, statusFilter, studioWorkers]);

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        aria-label="Expand worker roster"
        className="pointer-events-auto absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-xl border border-[#26344c] bg-[#0e1729]/92 px-2.5 py-2 text-xs font-semibold text-[#edf3ff] shadow-xl backdrop-blur hover:bg-[#17243a]"
      >
        <ChevronRight className="h-4 w-4 text-[#60a5fa]" />
        <span>
          Roster ({placedWorkers.length}/{studioWorkers.length})
        </span>
      </button>
    );
  }

  return (
    <aside
      aria-label="Digital worker roster"
      className="pointer-events-auto absolute bottom-16 left-3 top-3 z-10 flex w-72 flex-col overflow-hidden rounded-xl border border-[#26344c] bg-[#0e1729]/92 text-[#edf3ff] shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between border-b border-[#1c2a42] px-3 py-2.5">
        <div>
          <h2 className="text-xs font-bold text-[#edf3ff]">
            Worker Roster ({placedWorkers.length}/{studioWorkers.length} in Office)
          </h2>
          <p className="text-[10px] text-[#8898b3]">
            Drag into office or click to inspect
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          aria-label="Collapse worker roster"
          className="grid h-6 w-6 place-items-center rounded-md text-[#8898b3] hover:bg-[#17243a] hover:text-[#edf3ff]"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
      </div>

      {/* Search + quick status filters */}
      <div className="space-y-2 border-b border-[#1c2a42] px-2.5 py-2">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[#8898b3]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name, role..."
            aria-label="Search workers in roster"
            className="w-full rounded-lg border border-[#26344c] bg-[#09101f] py-1 pr-2 pl-7 text-[11px] text-[#edf3ff] placeholder:text-[#64748b] focus:border-[#60a5fa] focus:outline-none"
          />
        </label>

        <div className="flex flex-wrap gap-1">
          {FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={cn(
                  'rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition-colors',
                  active
                    ? 'border-[#3b82f6] bg-[#2563eb] text-white'
                    : 'border-[#26344c] bg-[#121e34] text-[#9fb2cc] hover:border-[#60a5fa] hover:text-[#edf3ff]',
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Worker list or empty state */}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {studioWorkers.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2.5 px-3 py-8 text-center">
            <p className="text-xs font-semibold text-[#edf3ff]">
              No Digital Workers yet
            </p>
            <p className="text-[11px] leading-relaxed text-[#8898b3]">
              Create your first Digital Worker in Studio to drag and drop them onto a desk in the 3D office.
            </p>
            <button
              type="button"
              onClick={onCreateWorker}
              className="inline-flex items-center gap-1 rounded-lg border border-[#3b82f6] bg-[#2563eb] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#3b82f6]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Digital Worker</span>
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px] text-[#8898b3]">
            No workers match filter.
          </p>
        ) : (
          filtered.map((sw) => {
            const placed = placedById.get(sw.id);
            const selected = sw.id === selectedWorkerId;
            const meta = placed ? OFFICE_STATUS_META[placed.status] : null;
            const deskZone = placed
              ? OFFICE_ANCHORS_BY_ID.get(placed.deskAnchorId)?.zoneId ?? 'workstations_a'
              : null;

            return (
              <div
                key={sw.id}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(OFFICE_WORKER_DRAG_MIME, sw.id);
                  event.dataTransfer.setData('text/plain', sw.name);
                  event.dataTransfer.effectAllowed = 'move';
                  const blank = getBlankDragImage();
                  if (blank) {
                    event.dataTransfer.setDragImage(blank, 0, 0);
                  }
                  onStartDragWorker(sw.id);
                }}
                onDragEnd={() => onEndDragWorker()}
                className={cn(
                  'group flex w-full items-start gap-1.5 rounded-lg border p-2 text-left transition-colors',
                  selected
                    ? 'border-[#60a5fa] bg-[#1a2d4d] shadow-xs'
                    : placed
                      ? 'border-transparent bg-[#121e34]/75 hover:border-[#3b5580] hover:bg-[#172642]'
                      : 'border-dashed border-[#2b3f61] bg-[#0c1526]/70 hover:border-[#60a5fa] hover:bg-[#121f38]',
                )}
              >
                <span
                  title="Drag onto a desk in the 3D office"
                  className="mt-1.5 shrink-0 cursor-grab text-[#64748b] group-hover:text-[#93c5fd] active:cursor-grabbing"
                >
                  <GripVertical className="h-3.5 w-3.5" />
                </span>

                <button
                  type="button"
                  onClick={() => {
                    if (placed) {
                      onSelectWorker(sw.id);
                    } else {
                      onPlaceWorker(sw.id);
                    }
                  }}
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                >
                  <Avatar
                    initials={sw.initials}
                    src={sw.avatarUrl}
                    color="blue"
                    size="sm"
                    className="mt-0.5 border border-[#2b3f61]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-bold text-[#edf3ff]">
                      {sw.name}
                    </div>
                    <p className="truncate text-[10px] text-[#8898b3]">{sw.role}</p>

                    {placed && meta && deskZone ? (
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span
                          className="inline-flex items-center rounded border px-1.5 py-px text-[9px] font-semibold"
                          style={{
                            color: meta.color,
                            backgroundColor: meta.bg,
                            borderColor: meta.border,
                          }}
                        >
                          {meta.label}
                        </span>
                        <span className="truncate font-mono text-[9px] text-[#8898b3]">
                          {placed.deskAnchorId} · {ZONE_LABELS[deskZone].replace('Workstations ', '')}
                        </span>
                      </div>
                    ) : (
                      <div className="mt-1 text-[9px] font-medium text-[#60a5fa]">
                        Outside Office · Drag onto a desk
                      </div>
                    )}
                  </div>
                </button>

                {placed ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveWorkerFromOffice(sw.id);
                    }}
                    title="Remove from Office (keeps worker in Studio)"
                    aria-label={`Remove ${sw.name} from office`}
                    className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md text-[#8898b3] transition-colors hover:bg-[#3f1c26] hover:text-[#fecaca]"
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlaceWorker(sw.id);
                    }}
                    title="Place at next available desk"
                    aria-label={`Place ${sw.name} in office`}
                    className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md border border-[#2b4269] bg-[#121e34] text-[#93c5fd] transition-colors hover:border-[#60a5fa] hover:bg-[#2563eb] hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
