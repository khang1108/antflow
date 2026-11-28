import { create } from 'zustand';
import {
  incidentsApi,
  type IncidentDetail,
  type IncidentListFilter,
  type IncidentStreamEvent,
  type IncidentSummary,
} from '@/shared/api/incidentsApi';

interface IncidentsState {
  incidents: IncidentSummary[];
  byId: Record<string, IncidentDetail>;
  selectedIncidentId: string | null;
  filter: IncidentListFilter;
  loadingList: boolean;
  loadingDetail: boolean;
  error: string | null;
  setFilter: (partial: Partial<IncidentListFilter>) => void;
  selectIncident: (id: string | null) => void;
  loadList: (overrideFilter?: IncidentListFilter) => Promise<void>;
  loadDetail: (id: string) => Promise<void>;
  applyEvent: (incidentId: string, event: IncidentStreamEvent) => void;
}

export const useIncidentsStore = create<IncidentsState>((set, get) => ({
  incidents: [],
  byId: {},
  selectedIncidentId: null,
  filter: {},
  loadingList: false,
  loadingDetail: false,
  error: null,

  setFilter(partial) {
    set((state) => ({ filter: { ...state.filter, ...partial } }));
  },

  selectIncident(id) {
    set({ selectedIncidentId: id });
  },

  async loadList(overrideFilter) {
    const activeFilter = overrideFilter ?? get().filter;
    set({ loadingList: true, error: null });
    try {
      const incidents = await incidentsApi.list(activeFilter);
      set({ incidents, loadingList: false });
    } catch (err) {
      set({
        loadingList: false,
        error: err instanceof Error ? err.message : 'Failed to load incidents',
      });
    }
  },

  async loadDetail(id) {
    set({ loadingDetail: true, error: null });
    try {
      const detail = await incidentsApi.get(id);
      set((state) => ({
        byId: { ...state.byId, [id]: detail },
        loadingDetail: false,
      }));
    } catch (err) {
      set({
        loadingDetail: false,
        error: err instanceof Error ? err.message : 'Failed to load incident detail',
      });
    }
  },

  applyEvent(incidentId, event) {
    const statusFromPayload =
      typeof event.payload?.status === 'string' ? event.payload.status : undefined;
    if (!statusFromPayload) return;

    set((state) => {
      const updatedList = state.incidents.map((item) =>
        item.id === incidentId
          ? {
              ...item,
              status: statusFromPayload as IncidentSummary['status'],
              updatedAt: event.occurredAt ?? event.createdAt ?? item.updatedAt,
            }
          : item,
      );
      const existingDetail = state.byId[incidentId];
      const updatedById = existingDetail
        ? {
            ...state.byId,
            [incidentId]: {
              ...existingDetail,
              incident: {
                ...existingDetail.incident,
                status: statusFromPayload as IncidentSummary['status'],
                updatedAt:
                  event.occurredAt ?? event.createdAt ?? existingDetail.incident.updatedAt,
              },
            },
          }
        : state.byId;

      return { incidents: updatedList, byId: updatedById };
    });
  },
}));
