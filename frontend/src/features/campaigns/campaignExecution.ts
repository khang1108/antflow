import type { CampaignRecord } from './campaignWorkspace';

export interface ExecutionFocus {
  candidateId?: string | null;
  taskId?: string | null;
  expanded?: boolean;
  taskIds?: readonly string[];
  candidateIds?: readonly string[];
  scoped?: boolean;
}

// Copies only the authorized, time-visible subset inside this sandbox's service inventory.
// It never fetches global topology, mutates a Fleet cache or turns static edges into a trace.
export function projectExecution(campaign: CampaignRecord, sequence: number, focus: ExecutionFocus = {}) {
  const context = campaign.execution;
  if (!context || context.availableAt > sequence || !['T1', 'T2'].includes(campaign.tier ?? '')) return null;
  const services = context.services.filter((service) => service.recordedAt <= sequence)
    .map((service) => ({ ...service, endpoints: [...service.endpoints] }));
  const inScope = (id: string) => services.some((service) => service.id === id);
  const focusAvailable = (!focus.candidateId || campaign.candidates?.some((candidate) => candidate.id === focus.candidateId && candidate.discoveredAt <= sequence)) &&
    (!focus.taskId || campaign.tasks?.some((task) => task.id === focus.taskId && task.createdAt <= sequence));
  const matchesFocus = (item: { taskIds: readonly string[]; candidateIds: readonly string[] }) => focus.expanded || (focusAvailable &&
    (!focus.candidateId || item.candidateIds.includes(focus.candidateId)) &&
    (!focus.taskId || item.taskIds.includes(focus.taskId)) &&
    (!focus.scoped || Boolean(focus.candidateId || focus.taskId) ||
      Boolean(focus.taskIds?.some((id) => item.taskIds.includes(id))) ||
      Boolean(focus.candidateIds?.some((id) => item.candidateIds.includes(id))))
  );
  const refs = (item: { taskIds: readonly string[]; candidateIds: readonly string[] }) => ({
    taskIds: item.taskIds.filter((id) => !campaign.tasks?.some((task) => task.id === id) || campaign.tasks.some((task) => task.id === id && task.createdAt <= sequence)),
    candidateIds: item.candidateIds.filter((id) => !campaign.candidates?.some((candidate) => candidate.id === id) || campaign.candidates.some((candidate) => candidate.id === id && candidate.discoveredAt <= sequence)),
  });
  const visibleNodes = (context.graph?.nodes ?? []).filter((node) => inScope(node.serviceId) && node.recordedAt <= sequence);
  const nodes = visibleNodes.filter((node) => node.kind === 'service' || matchesFocus(node))
    .map((node) => ({ ...node, ...refs(node) }));
  const edges = (context.graph?.edges ?? []).filter((edge) => edge.recordedAt <= sequence &&
    nodes.some((node) => node.id === edge.source) && nodes.some((node) => node.id === edge.target))
    .map((edge) => ({ ...edge }));
  const actions = context.actions.filter((action) => inScope(action.serviceId) && action.recordedAt <= sequence && matchesFocus(action))
    .map((action) => {
      const { nodeId, ...base } = action;
      const mapped = nodeId !== undefined && nodes.some((node) => node.id === nodeId);
      return { ...base, ...refs(action), ...(mapped ? { nodeId } : {}), mapping: mapped ? 'observed' as const : 'unmapped' as const };
    });
  return {
    revision: context.revision,
    instance: { ...context.instance },
    services,
    graph: context.graph ? { level: context.graph.level, revision: context.graph.revision, nodes, edges } : null,
    actions,
    focused: Boolean(!focus.expanded && (focus.candidateId || focus.taskId || focus.scoped)),
  };
}
