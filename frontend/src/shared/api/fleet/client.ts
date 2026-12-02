import { httpClient } from '@/shared/auth/authClient';
import type { SecurityGraphLens, FleetGraphQueryInput, FleetGraphResponse, FleetDispatchPlanResponse } from './topologyTypes';
import type { TargetCodeGraphResponse, TargetCodeSnippetResponse } from './projectionTypes';

export const fleetGraphApi = {
  getFleetGraph(refresh = false): Promise<FleetGraphResponse> {
    const qs = refresh ? '?refresh=true' : '';
    return httpClient.get<FleetGraphResponse>(`/security/fleet-graph${qs}`);
  },
  queryFleetGraph(payload: FleetGraphQueryInput): Promise<unknown> {
    return httpClient.post<unknown>('/security/fleet-graph/query', payload);
  },
  planDispatch(payload: {
    package?: string;
    symbols?: string[];
    targetId?: string;
    channel?: string;
  }): Promise<FleetDispatchPlanResponse> {
    return httpClient.post<FleetDispatchPlanResponse>('/security/fleet-graph/dispatch-plan', payload);
  },
  getTargetCodeGraph(
    targetId: string,
    params: {
      lens?: SecurityGraphLens;
      incidentId?: string;
      package?: string;
      symbols?: string;
      includeGuarded?: boolean;
      refresh?: boolean;
    },
  ): Promise<TargetCodeGraphResponse> {
    const search = new URLSearchParams();
    if (params.lens) search.set('lens', params.lens);
    if (params.incidentId) search.set('incidentId', params.incidentId);
    if (params.package) search.set('package', params.package);
    if (params.symbols) search.set('symbols', params.symbols);
    if (params.includeGuarded !== undefined) {
      search.set('includeGuarded', String(params.includeGuarded));
    }
    if (params.refresh) search.set('refresh', 'true');
    const qs = search.toString();
    return httpClient.get<TargetCodeGraphResponse>(
      `/security/targets/${encodeURIComponent(targetId)}/code-graph${qs ? `?${qs}` : ''}`,
    );
  },
  getTargetCodeSnippet(
    targetId: string,
    params: { relativePath: string; line?: number; contextLines?: number },
  ): Promise<TargetCodeSnippetResponse> {
    const search = new URLSearchParams({
      relativePath: params.relativePath,
      line: String(params.line ?? 1),
      contextLines: String(params.contextLines ?? 10),
    });
    return httpClient.get<TargetCodeSnippetResponse>(
      `/security/targets/${encodeURIComponent(targetId)}/code-snippet?${search.toString()}`,
    );
  },
};
