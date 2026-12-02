import {
  type FleetDispatchPlanResponse,
  type SecurityGraphLens
} from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';
import {
  Send
} from 'lucide-react';

interface DispatchPlanProps {
  dispatchPlan: FleetDispatchPlanResponse;
  drillIntoService: (targetId: string, nextLens?: SecurityGraphLens) => void;
  dispatchBusy: boolean;
  handleDispatchIncident: () => Promise<void>;
}

export function DispatchPlan({
  dispatchPlan,
  drillIntoService,
  dispatchBusy,
  handleDispatchIncident,
}: DispatchPlanProps) {
  return (
    <div className="af-island flex flex-wrap items-center justify-between gap-3 border-[#f97316]/35 p-4 text-xs sm:p-5">
      <div>
        <div className="font-semibold text-[#fb923c]">
          Dispatch Plan: {dispatchPlan.affectedServices.length} affected service(s) ·{' '}
          {dispatchPlan.sharedChannels.length} shared channel(s)
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {dispatchPlan.affectedServices.map((svc) => (
            <button
              key={svc}
              type="button"
              onClick={() => drillIntoService(svc, 'cve_reachability')}
              className="rounded-full border border-[#2c2c35] bg-[#18181f] px-3 py-1 font-mono text-zinc-200 transition-colors hover:border-[#fb923c]"
            >
              {svc} →
            </button>
          ))}
        </div>
      </div>
      <Button
        type="button"
        variant="primary"
        data-testid="dispatch-affected-teams-btn"
        disabled={dispatchBusy || dispatchPlan.affectedServices.length === 0}
        onClick={() => void handleDispatchIncident()}
      >
        <Send className="h-3.5 w-3.5" />
        {dispatchBusy ? 'Dispatching…' : 'Dispatch to Affected Teams'}
      </Button>
    </div>
  );
}
