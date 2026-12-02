import {
  type FleetDispatchPlanResponse
} from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';
import {
  Search
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface CveLookupFormProps {
  cveDrawerOpen: boolean;
  handleDispatchLookup: (e: React.FormEvent) => Promise<void>;
  pkgQuery: string;
  setPkgQuery: Dispatch<SetStateAction<string>>;
  symbolQuery: string;
  setSymbolQuery: Dispatch<SetStateAction<string>>;
  queryBusy: boolean;
  dispatchPlan: FleetDispatchPlanResponse | null;
  setAppliedCve: Dispatch<SetStateAction<{ pkg: string; syms: string; }>>;
  setDispatchPlan: Dispatch<SetStateAction<FleetDispatchPlanResponse | null>>;
}

export function CveLookupForm({
  cveDrawerOpen,
  handleDispatchLookup,
  pkgQuery,
  setPkgQuery,
  symbolQuery,
  setSymbolQuery,
  queryBusy,
  dispatchPlan,
  setAppliedCve,
  setDispatchPlan,
}: CveLookupFormProps) {
  return (
    <form
      hidden={!cveDrawerOpen}
      onSubmit={(e) => void handleDispatchLookup(e)}
      className={cveDrawerOpen ? 'af-island flex flex-wrap items-end gap-3 p-4 sm:p-5' : 'hidden'}
    >
      <label className="min-w-[180px] flex-1 space-y-1.5">
        <span className="block text-[0.76rem] font-medium text-zinc-400">
          CVE Package Lookup
        </span>
        <input
          value={pkgQuery}
          onChange={(e) => setPkgQuery(e.target.value)}
          placeholder="e.g. lodash or yaml"
          className="af-capsule-input w-full font-mono"
        />
      </label>
      <label className="min-w-[160px] flex-1 space-y-1.5">
        <span className="block text-[0.76rem] font-medium text-zinc-400">Symbol (optional)</span>
        <input
          value={symbolQuery}
          onChange={(e) => setSymbolQuery(e.target.value)}
          placeholder="e.g. defaultsDeep or load"
          className="af-capsule-input w-full font-mono"
        />
      </label>
      <Button type="submit" variant="primary" disabled={queryBusy}>
        <Search className="h-3.5 w-3.5" />
        {queryBusy ? 'Checking…' : 'Find Affected Services'}
      </Button>
      {dispatchPlan && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setPkgQuery('');
            setSymbolQuery('');
            setAppliedCve({ pkg: '', syms: '' });
            setDispatchPlan(null);
          }}
        >
          Clear
        </Button>
      )}
    </form>
  );
}
