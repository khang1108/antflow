import { useEffect, useState } from 'react';
import { campaignsApi, type AgentCatalogEntryDto, type AgentTeamDto } from '@/shared/api/campaignsApi';

/**
 * The shipped agent definitions (`GET /security/agents`). They change only with a backend release,
 * so one successful load is shared for the session; a failed load is retried on the next mount.
 */
let catalogRequest: Promise<AgentCatalogEntryDto[]> | null = null;

function loadCatalog(): Promise<AgentCatalogEntryDto[]> {
  catalogRequest ??= campaignsApi.listAgents().then(
    (res) => res.agents,
    (error: unknown) => {
      catalogRequest = null;
      throw error;
    },
  );
  return catalogRequest;
}

export type AgentCatalogState =
  | { status: 'loading' }
  | { status: 'ready'; agents: readonly AgentCatalogEntryDto[] }
  | { status: 'error' };

export function useAgentCatalog(): AgentCatalogState {
  const [state, setState] = useState<AgentCatalogState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    loadCatalog().then(
      (agents) => !cancelled && setState({ status: 'ready', agents }),
      () => !cancelled && setState({ status: 'error' }),
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

/** Agent definitions belonging to one team (`red`, `blue`, `arbiter`, `intel`). */
export function agentsByTeam(agents: readonly AgentCatalogEntryDto[], team: AgentTeamDto): AgentCatalogEntryDto[] {
  return agents.filter((agent) => agent.team === team);
}
