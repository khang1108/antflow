import type { AvailableLlmModelProviderDto } from '@/shared/api/integrationsApi';
import type { LlmReasoningEffortDto, WorkerModelSelectionDto } from '@/shared/api/workersApi';

export const EFFORT_LABELS: Record<LlmReasoningEffortDto, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};

export function describeModelSelection(
  selection: WorkerModelSelectionDto | null,
  catalog: readonly AvailableLlmModelProviderDto[],
): { provider: string; model: string; effort: string } {
  if (!selection) {
    const orgDefault = catalog.find((cfg) => cfg.isDefault);
    return {
      provider: orgDefault ? `Org default · ${orgDefault.displayName}` : 'Org default',
      model: orgDefault?.defaultModel ?? orgDefault?.models[0] ?? 'Not configured',
      effort: 'Provider default',
    };
  }
  const cfg = catalog.find((entry) => entry.id === selection.providerConfigId);
  return {
    provider: cfg ? `${cfg.displayName} (${cfg.provider})` : selection.providerConfigId,
    model: selection.modelId,
    effort: selection.effort ? EFFORT_LABELS[selection.effort] : 'Provider default',
  };
}
