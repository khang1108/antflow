import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import type { AppRoute } from '@/store/useAppStore';
import { ChevronRight } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface GraphHierarchyProps {
  setLevel: Dispatch<SetStateAction<"fleet" | "service">>;
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  level: "fleet" | "service";
  selectedTargetId: string | null;
  incidentOverlayId: string | null;
  setRoute: (route: AppRoute) => void;
  setIncidentOverlayId: Dispatch<SetStateAction<string | null>>;
}

export function GraphHierarchy({
  setLevel,
  setSelection,
  level,
  selectedTargetId,
  incidentOverlayId,
  setRoute,
  setIncidentOverlayId,
}: GraphHierarchyProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
      <nav aria-label="Knowledge graph hierarchy" className="flex items-center gap-2 text-zinc-400">
        {level === 'fleet' ? (
          <span aria-current="page" className="font-medium text-zinc-100">All Services</span>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                setLevel('fleet');
                setSelection(null);
              }}
              className="rounded-sm underline-offset-4 hover:text-zinc-100 hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-zinc-400"
            >
              All Services
            </button>
            {selectedTargetId && (
              <>
                <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
                <span aria-current="page" className="font-medium text-zinc-100">
                  {selectedTargetId}
                </span>
              </>
            )}
          </>
        )}
      </nav>

      {incidentOverlayId && (
        <div
          data-testid="incident-overlay-bar"
          className="flex items-center gap-2.5 rounded-full border border-[#fb923c]/40 bg-[#1c1410] px-3.5 py-1.5 font-mono text-[0.76rem] text-[#fb923c]"
        >
          <span>Incident Overlay: {incidentOverlayId}</span>
          <button
            type="button"
            onClick={() => setRoute('incident-command')}
            className="underline hover:text-zinc-100"
          >
            Back to Incident
          </button>
          <button
            type="button"
            onClick={() => setIncidentOverlayId(null)}
            className="text-zinc-400 hover:text-zinc-100"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
