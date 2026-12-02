import {
  ChevronRight,
  Search
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface CveLookupToggleProps {
  appliedCve: { pkg: string; syms: string; };
  setCveDrawerOpen: Dispatch<SetStateAction<boolean>>;
  cveDrawerOpen: boolean;
}

export function CveLookupToggle({
  appliedCve,
  setCveDrawerOpen,
  cveDrawerOpen,
}: CveLookupToggleProps) {
  return (
    <div className="af-island flex items-center justify-between px-4 py-2.5">
      <div className="flex items-center gap-2 text-xs text-zinc-300">
        <Search className="h-3.5 w-3.5 text-zinc-400" />
        <span className="font-medium">CVE Blast-Radius &amp; Dispatch Lookup</span>
        {appliedCve.pkg && (
          <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-amber-300">
            {appliedCve.pkg}
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={() => setCveDrawerOpen((v) => !v)}
        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-input)] bg-[var(--bg-input)] px-3 py-1 text-xs font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer"
      >
        {cveDrawerOpen ? 'Hide lookup' : 'Open lookup'}
        <ChevronRight className={`h-3.5 w-3.5 transition-transform ${cveDrawerOpen ? 'rotate-90' : ''}`} />
      </button>
    </div>
  );
}
