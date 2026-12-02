import {
  fleetCoordinationApi,
  type FleetIncident
} from '@/shared/api/fleetCoordinationApi';
import {
  fleetGraphApi,
  type FleetDispatchPlanResponse
} from '@/shared/api/fleetGraphApi';
import type { Dispatch, SetStateAction } from 'react';

interface UseDispatchActionsProps {
  pkgQuery: string;
  symbolQuery: string;
  setDispatchPlan: Dispatch<SetStateAction<FleetDispatchPlanResponse | null>>;
  setAppliedCve: Dispatch<SetStateAction<{ pkg: string; syms: string; }>>;
  setQueryBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  appliedCve: { pkg: string; syms: string; };
  setDispatchBusy: Dispatch<SetStateAction<boolean>>;
  setIncidents: Dispatch<SetStateAction<FleetIncident[]>>;
}

export function useDispatchActions({
  pkgQuery,
  symbolQuery,
  setDispatchPlan,
  setAppliedCve,
  setQueryBusy,
  setError,
  appliedCve,
  setDispatchBusy,
  setIncidents,
}: UseDispatchActionsProps) {
  const handleDispatchLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const pkg = pkgQuery.trim();
    const sym = symbolQuery.trim();
    if(!pkg) {
      setDispatchPlan(null);
      setAppliedCve({ pkg: '', syms: '' });
      return;
    }
    setQueryBusy(true);
    setError(null);
    setAppliedCve({ pkg, syms: sym });
    try {
      const res = await fleetGraphApi.planDispatch({
        package: pkg,
        ...(sym ? { symbols: sym.split(',').map((s) => s.trim()).filter(Boolean) } : {}),
      });
      setDispatchPlan(res);
    } catch(err) {
      setError(err instanceof Error ? err.message : 'Dispatch lookup failed');
    } finally {
      setQueryBusy(false);
    }
  };

  const handleDispatchIncident = async () => {
    const pkg = appliedCve.pkg || pkgQuery.trim();
    const symsRaw = appliedCve.syms || symbolQuery.trim();
    const symbols = symsRaw
      ? symsRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      : [];
    setDispatchBusy(true);
    setError(null);
    try {
      const { incident } = await fleetCoordinationApi.dispatchIncident({
        title: pkg
          ? `CVE-${pkg}${symbols.length > 0 ? `.${symbols.join(',')}` : ''} Coordinated Fix`
          : 'Cross-Service Incident',
        ...(pkg ? { package: pkg } : {}),
        ...(symbols.length > 0 ? { symbols } : {}),
      });
      try {
        const incRes = await fleetCoordinationApi.listIncidents();
        setIncidents(incRes.incidents);
      } catch {
        setIncidents((prev) => [incident, ...prev.filter((i) => i.id !== incident.id)]);
      }
    } catch(err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch incident');
    } finally {
      setDispatchBusy(false);
    }
  };

  return { handleDispatchLookup, handleDispatchIncident };
}
