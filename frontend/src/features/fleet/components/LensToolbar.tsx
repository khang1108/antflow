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
    <div className="af-island space-y-3 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Security Graph Lenses"
          className="af-pill-tabs"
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
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100'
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
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 font-mono text-[0.76rem] text-zinc-400 tabular-nums">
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
          className="flex flex-wrap items-end gap-2.5 border-t border-dashed border-[var(--border-subtle-strong)] pt-3"
        >
          <label className="min-w-[160px] flex-1 space-y-1">
            <span className="block text-[0.76rem] text-zinc-400">Package in CVE Lens</span>
            <input
              data-testid="l2-cve-package-input"
              value={pkgFilter}
              onChange={(e) => onPkgFilterChange(e.target.value)}
              placeholder="e.g. lodash or yaml"
              className="af-capsule-input h-8 w-full font-mono"
            />
          </label>
          <label className="min-w-[160px] flex-1 space-y-1">
            <span className="block text-[0.76rem] text-zinc-400">Symbols (comma-separated)</span>
            <input
              data-testid="l2-cve-symbol-input"
              value={symbolFilter}
              onChange={(e) => onSymbolFilterChange(e.target.value)}
              placeholder="e.g. defaultsDeep"
              className="af-capsule-input h-8 w-full font-mono"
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
