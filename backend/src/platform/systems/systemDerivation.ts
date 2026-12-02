import { createHash } from 'node:crypto';
import {
  MAX_SYSTEM_MEMBERS,
  type EntryExposure,
  type SystemDescriptor,
  type SystemLink,
  type SystemOverrides,
} from '../../contracts/system';

/** The parts of an onboarded target system derivation needs (pure; no DB, no fleet service). */
export interface SystemTargetInput {
  targetId: string;
  displayName: string;
  /** Fronted by the Shield Gateway (`manifest.production.upstreamUrl`). */
  gatewayFronted: boolean;
}

export interface SystemLinkInput {
  producerServiceId: string;
  consumerServiceId: string;
  protocol: string;
  channelName: string;
  trustGap?: boolean;
}

/** Stable id: `sys-` + first 12 hex chars of sha256 over the sorted member targetIds (§14.3). */
export function systemIdFor(targetIds: readonly string[]): string {
  const sorted = [...new Set(targetIds)].sort();
  return `sys-${createHash('sha256').update(sorted.join('\n')).digest('hex').slice(0, 12)}`;
}

/**
 * Derives the org's systems: connected components over cross-service links (undirected), then
 * admin override groups replace the components of the targets they list. Deterministic: the same
 * targets, links and overrides always give the same systems in the same order.
 *
 * - Links that touch a non-onboarded service are ignored (a link never adds a member).
 * - Override targets that are no longer onboarded are dropped; an emptied group disappears.
 * - A system with more than MAX_SYSTEM_MEMBERS members is returned with `error` set; it cannot be
 *   audited until the admin splits it.
 */
export function deriveSystems(
  targets: readonly SystemTargetInput[],
  links: readonly SystemLinkInput[],
  overrides: SystemOverrides | null,
): SystemDescriptor[] {
  const byId = new Map(targets.map((t) => [t.targetId, t]));
  const knownLinks = links.filter(
    (l) => byId.has(l.producerServiceId) && byId.has(l.consumerServiceId) && l.producerServiceId !== l.consumerServiceId,
  );

  // Union-find over onboarded targets.
  const parent = new Map<string, string>(targets.map((t) => [t.targetId, t.targetId]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root)!;
    let cur = id;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur)!;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  for (const link of knownLinks) {
    const a = find(link.producerServiceId);
    const b = find(link.consumerServiceId);
    if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
  }

  const overrideGroups = (overrides?.groups ?? [])
    .map((g) => [...new Set(g.targetIds.filter((id) => byId.has(id)))].sort())
    .filter((g) => g.length > 0);
  const overridden = new Set(overrideGroups.flat());

  const components = new Map<string, string[]>();
  for (const t of targets) {
    if (overridden.has(t.targetId)) continue;
    const root = find(t.targetId);
    const list = components.get(root) ?? [];
    list.push(t.targetId);
    components.set(root, list);
  }

  const groups: Array<{ ids: string[]; origin: SystemDescriptor['origin'] }> = [
    ...[...components.values()].map((ids) => ({ ids: ids.sort(), origin: 'derived' as const })),
    ...overrideGroups.map((ids) => ({ ids, origin: 'override' as const })),
  ];

  const systems = groups.map(({ ids, origin }): SystemDescriptor => {
    const memberSet = new Set(ids);
    const systemLinks: SystemLink[] = knownLinks
      .filter((l) => memberSet.has(l.producerServiceId) && memberSet.has(l.consumerServiceId))
      .map((l) => ({
        producerTargetId: l.producerServiceId,
        consumerTargetId: l.consumerServiceId,
        protocol: l.protocol,
        channelName: l.channelName,
        trustGap: l.trustGap === true,
      }))
      .sort((a, b) =>
        `${a.producerTargetId}|${a.consumerTargetId}|${a.protocol}|${a.channelName}`.localeCompare(
          `${b.producerTargetId}|${b.consumerTargetId}|${b.protocol}|${b.channelName}`,
        ),
      );
    // A link's producer calls its consumer: a member nobody calls is an edge (public).
    const called = new Set(systemLinks.map((l) => l.consumerTargetId));
    const members = ids.map((targetId) => {
      const t = byId.get(targetId)!;
      const exposure: EntryExposure = t.gatewayFronted || !called.has(targetId) ? 'public' : 'internal';
      return { targetId, displayName: t.displayName, exposure };
    });
    return {
      systemId: systemIdFor(ids),
      members,
      links: systemLinks,
      origin,
      error:
        ids.length > MAX_SYSTEM_MEMBERS
          ? `System has ${ids.length} services; the limit is ${MAX_SYSTEM_MEMBERS}. Split it in the system overrides.`
          : null,
    };
  });

  return systems.sort((a, b) => a.members[0]!.targetId.localeCompare(b.members[0]!.targetId));
}

/** The system that contains `targetId`, or null when the target is not onboarded. */
export function systemOfTarget(systems: readonly SystemDescriptor[], targetId: string): SystemDescriptor | null {
  return systems.find((s) => s.members.some((m) => m.targetId === targetId)) ?? null;
}
