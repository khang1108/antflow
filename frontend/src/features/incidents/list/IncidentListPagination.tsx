import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import {
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface IncidentListPaginationProps {
  safePage: number;
  setPage: Dispatch<SetStateAction<number>>;
  totalPages: number;
}

export function IncidentListPagination({ safePage, setPage, totalPages }: IncidentListPaginationProps) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-[var(--border-subtle-strong)] pt-4">
      <Button
        variant="ghost"
        size="xs"
        disabled={safePage <= 1}
        onClick={() => setPage((p) => Math.max(1, p - 1))}
      >
        <ChevronLeft className="h-3.5 w-3.5" />
        Back
      </Button>

      <div className="flex items-center gap-1">
        {Array.from({ length: totalPages }, (_, idx) => idx + 1)
          .slice(Math.max(0, safePage - 3), Math.min(totalPages, safePage + 2))
          .map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => setPage(num)}
              className={cn(
                'grid h-7 w-7 place-items-center rounded-full text-xs font-medium tabular-nums transition-colors',
                num === safePage
                  ? 'bg-zinc-100 font-semibold text-zinc-950'
                  : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100',
              )}
            >
              {num}
            </button>
          ))}
      </div>

      <Button
        variant="secondary"
        size="xs"
        disabled={safePage >= totalPages}
        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
      >
        Next
        <ChevronRight className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
