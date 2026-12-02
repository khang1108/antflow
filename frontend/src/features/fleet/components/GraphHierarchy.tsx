import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import type { AppRoute } from '@/store/useAppStore';
import {
  ChevronRight,
  Layers
} from 'lucide-react';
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
      <nav aria-label="Knowledge graph hierarchy" className="af-pill-tabs font-mono text-zinc-400">
        <button
          type="button"
          onClick={() => {
            setLevel('fleet');
            setSelection(null);
          }}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors ${level === 'fleet'
            ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
            : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100'
            }`}
        >
          <Layers className="h-3.5 w-3.5" />
          Fleet Topology
        </button>
        {level === 'service' && selectedTargetId && (
          <>
            <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
            <span className="rounded-full bg-[#22222c] px-3 py-1 font-semibold text-zinc-100">
              L2 · {selectedTargetId}
            </span>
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
