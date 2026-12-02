import type { IncidentCostResponse } from "@/shared/api/incidentsApi";
import { incidentsApi, type IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useEffect } from 'react';
import { nextPublishBlock, type PublishBlock } from "../blocks/publishBlock";
import { SHIELD_EVENT_PREFIXES } from "./incidentCommandState";

export function useIncidentStream(
  setCostSummary: Dispatch<SetStateAction<IncidentCostResponse | null>>,
  setCostError: Dispatch<SetStateAction<{ incidentId: string; message: string; } | null>>,
  selectedIncidentId: string | null,
  loadDetail: (id: string) => Promise<void>,
  setLiveFeed: Dispatch<SetStateAction<{ incidentId: string; events: IncidentStreamEvent[]; traces: IncidentStreamEvent[]; publishBlock: PublishBlock | null; }>>,
  applyEvent: (incidentId: string, event: IncidentStreamEvent) => void,
  setShieldRefreshKey: Dispatch<SetStateAction<number>>,
) {
  const fetchCost = useCallback(async (incidentId: string) => {
    try {
      const next = await incidentsApi.getCost(incidentId);
      setCostSummary(next);
      setCostError(null);
    } catch (err) {
      setCostError({
        incidentId,
        message: err instanceof Error ? err.message : 'Unable to load cost',
      });
    }
    // The supplied setters are stable; preserve the original callback identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!selectedIncidentId) return;
    void loadDetail(selectedIncidentId);
    let cancelled = false;
    void (async () => {
      try {
        const next = await incidentsApi.getCost(selectedIncidentId);
        if (cancelled) return;
        setCostSummary(next);
        setCostError(null);
      } catch (err) {
        if (cancelled) return;
        setCostError({
          incidentId: selectedIncidentId,
          message: err instanceof Error ? err.message : 'Unable to load cost',
        });
      }
    })();

    let refreshTimer: number | undefined;
    const scheduleRefresh = () => {
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        void loadDetail(selectedIncidentId);
        void fetchCost(selectedIncidentId);
      }, 500);
    };

    const stop = incidentsApi.streamEvents(
      selectedIncidentId,
      0,
      (event) => {
        setLiveFeed((prev) => {
          const same = prev.incidentId === selectedIncidentId;
          const traces = same ? prev.traces : [];
          return {
            incidentId: selectedIncidentId,
            events: [...(same ? prev.events : []).slice(-19), event],
            traces: event.eventType === 'AGENT_ATTEMPT_TRACE' ? [...traces, event] : traces,
            publishBlock: nextPublishBlock(same ? prev.publishBlock : null, event),
          };
        });
        applyEvent(selectedIncidentId, event);
        if (SHIELD_EVENT_PREFIXES.some((prefix) => event.eventType.startsWith(prefix))) {
          setShieldRefreshKey((k) => k + 1);
        }
        if (event.eventType === 'COST_RECORDED') {
          void fetchCost(selectedIncidentId);
        }
        if (!event.eventType.startsWith('NOTIFICATION_')) scheduleRefresh();
      },
      () => {
        // SSE stream closed or failed; user can refresh manually
      },
    );

    return () => {
      cancelled = true;
      if (refreshTimer !== undefined) window.clearTimeout(refreshTimer);
      stop();
    };
    // The supplied setters are stable; preserve the original stream subscription triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyEvent, fetchCost, loadDetail, selectedIncidentId]);
}
