import { ValidationError } from '../../core/errors';
import type { VariantRequest } from '../../contracts/incident';
import type { FleetKnowledgeGraph } from '../../engine/code-graph';
import { systemPathLabel, type SystemPathInput } from '../../workforce/playbookRunner';

/**
 * Design §14.6: the cross-service paths a system campaign hunts on — fleet attack paths and trust
 * gaps whose producer and consumer are both members. A system of one has none.
 */
export function systemPathsFrom(fleet: Pick<FleetKnowledgeGraph, 'crossServiceAttackPaths' | 'trustGaps'>, memberIds: readonly string[]): SystemPathInput[] {
  const members = new Set(memberIds);
  if (members.size < 2) return [];
  const byLabel = new Map<string, SystemPathInput>();
  const add = (path: SystemPathInput) => {
    const label = systemPathLabel(path);
    const existing = byLabel.get(label);
    byLabel.set(label, existing ? { ...existing, trustGap: existing.trustGap || path.trustGap } : path);
  };
  for (const p of fleet.crossServiceAttackPaths) {
    if (!members.has(p.producerServiceId) || !members.has(p.consumerServiceId) || p.producerServiceId === p.consumerServiceId) continue;
    add({
      producerServiceId: p.producerServiceId,
      producerEntry: p.producerEntry,
      consumerServiceId: p.consumerServiceId,
      consumerSink: p.consumerSink,
      protocol: p.protocol,
      channelName: p.channelName,
      consumerGuarded: p.consumerGuarded,
      trustGap: p.trustGap === true,
    });
  }
  for (const g of fleet.trustGaps) {
    if (!members.has(g.producerServiceId) || !members.has(g.consumerServiceId) || g.producerServiceId === g.consumerServiceId) continue;
    const covered = [...byLabel.values()].some(
      (p) => p.producerServiceId === g.producerServiceId && p.consumerServiceId === g.consumerServiceId && p.consumerSink === g.consumerRoute,
    );
    if (covered) continue;
    add({
      producerServiceId: g.producerServiceId,
      producerEntry: g.producerEntry ?? '(entry unknown)',
      consumerServiceId: g.consumerServiceId,
      consumerSink: g.consumerRoute,
      protocol: g.protocol,
      channelName: g.consumerRoute,
      consumerGuarded: false,
      trustGap: true,
    });
  }
  return [...byLabel.values()].sort((a, b) => systemPathLabel(a).localeCompare(systemPathLabel(b)));
}

/**
 * For anything that boots ONE member alone (fresh per-probe instance, the Arbiter's confirmation
 * runs): a request may only name that member. The `service` field is dropped; any other member
 * is refused rather than silently sent to the wrong app.
 */
export function routeToSingleMember(requests: readonly VariantRequest[], targetId: string): VariantRequest[] {
  return requests.map(({ service, ...rest }) => {
    if (service !== undefined && service !== targetId) {
      throw new ValidationError(`This run boots '${targetId}' alone; a request to '${service}' needs the whole system instance`);
    }
    return rest;
  });
}
