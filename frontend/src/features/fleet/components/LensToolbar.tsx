import { Eye, EyeOff, Search } from 'lucide-react';
import type { SecurityGraphLens, TargetCodeGraphResponse } from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';

const LENS_OPTIONS: ReadonlyArray<{ id: SecurityGraphLens; label: string; hint: string }> = [
  { id: 'attack_surface', label: 'Attack Surface', hint: 'Entrypoints · Guards · Sinks' },
  { id: 'cve_reachability', label: 'CVE Reachability', hint: 'Package Calls · Fallback' },
  { id: 'shared_state', label: 'Shared State', hint: 'State Stores · Race Candidates' },
  { id: 'hubs_blast_radius', label: 'Hubs & Blast', hint: 'God Nodes · Diff Radius' },
];

interface LensToolbarProps {
  lens: SecurityGraphLens;
  onChangeLens: (lens: SecurityGraphLens) => void;
  includeGuarded: boolean;
  onToggleIncludeGuarded: () => void;
  pkgFilter: string;
  symbolFilter: string;
  onPkgFilterChange: (v: string) => void;
  onSymbolFilterChange: (v: string) => void;
  onApplyCveFilter: () => void;
  graphStats: TargetCodeGraphResponse['stats'] | null;
}

export function LensToolbar({
  lens,
  onChangeLens,
  includeGuarded,
  onToggleIncludeGuarded,
  pkgFilter,
  symbolFilter,
  onPkgFilterChange,
  onSymbolFilterChange,
  onApplyCveFilter,
  graphStats,
}: LensToolbarProps) {
  return (
    <div className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Security Graph Lenses"
          className="flex flex-wrap items-center gap-1 rounded-md border border-zinc-800 bg-[#09090b] p-1"
        >
          {LENS_OPTIONS.map((opt) => {
            const active = lens === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`lens-tab-${opt.id}`}
                onClick={() => onChangeLens(opt.id)}
                title={opt.hint}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lens === 'attack_surface' && (
            <Button
              size="xs"
              variant="secondary"
              data-testid="toggle-guarded-decoys"
              onClick={onToggleIncludeGuarded}
            >
              {includeGuarded ? <Eye className="h-3.5 w-3.5 text-emerald-400" /> : <EyeOff className="h-3.5 w-3.5 text-zinc-400" />}
              {includeGuarded ? 'Showing Guarded Decoys' : 'Unguarded Only'}
            </Button>
          )}
          {graphStats && (
            <span className="rounded border border-zinc-800 bg-[#09090b] px-2.5 py-1 font-mono text-[11px] text-zinc-400 tabular-nums">
              Showing {graphStats.shownNodes}/{graphStats.totalNodesInRepo} nodes · {graphStats.shownEdges} edges
            </span>
          )}
        </div>
      </div>

      {lens === 'cve_reachability' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onApplyCveFilter();
          }}
          className="flex flex-wrap items-end gap-2 border-t border-zinc-800/80 pt-2.5"
        >
          <label className="min-w-[160px] flex-1 space-y-1">
            <span className="block text-[11px] text-zinc-400">Package in CVE Lens</span>
            <input
              data-testid="l2-cve-package-input"
              value={pkgFilter}
              onChange={(e) => onPkgFilterChange(e.target.value)}
              placeholder="e.g. lodash or yaml"
              className="h-7 w-full rounded border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
            />
          </label>
          <label className="min-w-[160px] flex-1 space-y-1">
            <span className="block text-[11px] text-zinc-400">Symbols (comma-separated)</span>
            <input
              data-testid="l2-cve-symbol-input"
              value={symbolFilter}
              onChange={(e) => onSymbolFilterChange(e.target.value)}
              placeholder="e.g. defaultsDeep"
              className="h-7 w-full rounded border border-zinc-800 bg-[#09090b] px-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
            />
          </label>
          <Button type="submit" size="xs" variant="primary" data-testid="l2-cve-apply-btn">
            <Search className="h-3 w-3" />
            Trace Package Calls
          </Button>
        </form>
      )}
    </div>
  );
}
