import type {
  ChannelProtocol,
  CodeGraphConfidence,
  TargetManifest,
  TopologyChannel,
} from '../contracts/types';
import { resolveEnvPlaceholders } from './envResolver';
import type { SecurityCodeGraph } from './types';

export interface FleetServiceInput {
  targetId: string;
  graph: SecurityCodeGraph;
  topology?: TargetManifest['topology'];
  envMap?: Record<string, string>;
}

export interface FleetServiceSummary {
  targetId: string;
  files: number;
  entrypoints: number;
  sinks: number;
  externalCalls: number;
}

export interface CrossServiceLink {
  producerServiceId: string;
  consumerServiceId: string;
  protocol: ChannelProtocol;
  channelName: string;
  source: 'declared' | 'static_ast';
  confidence: CodeGraphConfidence;
  producerLocation?: string;
  consumerLocation?: string;
}

export interface FleetDependencyUsage {
  targetId: string;
  callerId: string;
  member?: string;
  location: string;
}

export interface CrossServiceAttackPath {
  producerServiceId: string;
  producerEntry: string;
  protocol: ChannelProtocol;
  channelName: string;
  consumerServiceId: string;
  consumerSink: string;
  consumerGuarded: boolean;
}

export interface FleetKnowledgeGraph {
  services: FleetServiceSummary[];
  crossServiceLinks: CrossServiceLink[];
  fleetDependencyIndex: Record<string, FleetDependencyUsage[]>;
  crossServiceAttackPaths: CrossServiceAttackPath[];
}

export type FleetGraphQueryInput =
  | { query: 'overview' }
  | { query: 'related_services'; targetId?: string; channel?: string }
  | { query: 'cve_impact'; package: string; symbols?: readonly string[] }
  | { query: 'cross_service_attack_paths'; targetId?: string };

interface EndpointEndpoint {
  serviceId: string;
  protocol: ChannelProtocol;
  normalizedChannel: string;
  rawChannel: string;
  source: 'declared' | 'static_ast';
  confidence: CodeGraphConfidence;
  handlerId?: string;
  location?: string;
}

function normalizeChannelName(protocol: ChannelProtocol, raw: string): string {
  const trimmed = raw.trim();
  if (protocol === 'http') {
    try {
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return new URL(trimmed).pathname.replace(/\/+$/, '') || '/';
      }
    } catch {
      // fall through
    }
    const stripped = trimmed.replace(/^(GET|POST|PUT|PATCH|DELETE)\s+/i, '');
    return stripped.replace(/\/+$/, '') || '/';
  }
  return trimmed;
}

function resolveTopologyName(
  ch: TopologyChannel,
  envMap: Record<string, string>,
): string {
  if (ch.envVar && envMap[ch.envVar]) {
    return envMap[ch.envVar] ?? ch.name;
  }
  return resolveEnvPlaceholders(ch.name, envMap);
}

/**
 * Deterministically stitches per-repo `SecurityCodeGraph` instances and optional
 * `antflow.target.json` `topology` declarations into a multi-repo Fleet Knowledge Graph.
 */
export function buildFleetKnowledgeGraph(
  services: readonly FleetServiceInput[],
): FleetKnowledgeGraph {
  const serviceSummaries: FleetServiceSummary[] = [];
  const producers: EndpointEndpoint[] = [];
  const consumers: EndpointEndpoint[] = [];
  const fleetDependencyIndex: Record<string, FleetDependencyUsage[]> = {};
  const graphByService = new Map<string, SecurityCodeGraph>();

  for (const svc of services) {
    graphByService.set(svc.targetId, svc.graph);
    const envMap = svc.envMap ?? {};

    serviceSummaries.push({
      targetId: svc.targetId,
      files: svc.graph.artifact.stats.files,
      entrypoints: svc.graph.artifact.stats.entrypoints,
      sinks: svc.graph.artifact.stats.sinks,
      externalCalls: svc.graph.externalCalls.length,
    });

    // 1. Aggregate external package calls across TS & Python
    for (const call of svc.graph.externalCalls) {
      const list = fleetDependencyIndex[call.packageName] ?? [];
      list.push({
        targetId: svc.targetId,
        callerId: call.callerId,
        ...(call.member ? { member: call.member } : {}),
        location: call.location,
      });
      fleetDependencyIndex[call.packageName] = list;
    }

    // 2. Collect declared topology channels
    if (svc.topology) {
      for (const pub of svc.topology.produces) {
        const resolved = resolveTopologyName(pub, envMap);
        producers.push({
          serviceId: svc.targetId,
          protocol: pub.protocol,
          normalizedChannel: normalizeChannelName(pub.protocol, resolved),
          rawChannel: resolved,
          source: 'declared',
          confidence: 'EXTRACTED',
        });
      }
      for (const sub of svc.topology.consumes) {
        const resolved = resolveTopologyName(sub, envMap);
        consumers.push({
          serviceId: svc.targetId,
          protocol: sub.protocol,
          normalizedChannel: normalizeChannelName(sub.protocol, resolved),
          rawChannel: resolved,
          source: 'declared',
          confidence: 'EXTRACTED',
        });
      }
    }

    // 3. Collect static AST channel nodes & edges
    const channelNodes = new Map(
      svc.graph.nodes
        .filter((n) => n.kind === 'channel' && n.metadata?.channelProtocol && n.metadata.channelName)
        .map((n) => [n.id, n]),
    );

    for (const edge of svc.graph.edges) {
      if (edge.relation === 'publishes_to') {
        const chNode = channelNodes.get(edge.target);
        if (chNode?.metadata?.channelProtocol && chNode.metadata.channelName) {
          producers.push({
            serviceId: svc.targetId,
            protocol: chNode.metadata.channelProtocol,
            normalizedChannel: normalizeChannelName(
              chNode.metadata.channelProtocol,
              chNode.metadata.channelName,
            ),
            rawChannel: chNode.metadata.channelName,
            source: 'static_ast',
            confidence: edge.confidence,
            handlerId: edge.source,
            ...(edge.location ? { location: edge.location } : {}),
          });
        }
      } else if (edge.relation === 'consumes_from') {
        const chNode = channelNodes.get(edge.source);
        if (chNode?.metadata?.channelProtocol && chNode.metadata.channelName) {
          consumers.push({
            serviceId: svc.targetId,
            protocol: chNode.metadata.channelProtocol,
            normalizedChannel: normalizeChannelName(
              chNode.metadata.channelProtocol,
              chNode.metadata.channelName,
            ),
            rawChannel: chNode.metadata.channelName,
            source: 'static_ast',
            confidence: edge.confidence,
            handlerId: edge.target,
            ...(edge.location ? { location: edge.location } : {}),
          });
        }
      }
    }

    // 4. Also register HTTP entrypoints as implicit HTTP consumers
    for (const node of svc.graph.nodes) {
      if (node.kind === 'entry_http' && node.metadata?.routePath) {
        consumers.push({
          serviceId: svc.targetId,
          protocol: 'http',
          normalizedChannel: normalizeChannelName('http', node.metadata.routePath),
          rawChannel: node.metadata.routePath,
          source: 'static_ast',
          confidence: 'EXTRACTED',
          handlerId: node.id,
          location: `${node.sourceFile}:${node.line}`,
        });
      }
    }
  }

  // Stitch producers -> consumers
  const crossServiceLinks: CrossServiceLink[] = [];
  const seenLinks = new Set<string>();

  for (const pub of producers) {
    for (const sub of consumers) {
      if (pub.serviceId === sub.serviceId) continue;
      if (pub.protocol !== sub.protocol) continue;
      if (pub.normalizedChannel !== sub.normalizedChannel) continue;

      const key = `${pub.serviceId}->${sub.serviceId}:${pub.protocol}:${pub.normalizedChannel}`;
      if (seenLinks.has(key)) continue;
      seenLinks.add(key);

      crossServiceLinks.push({
        producerServiceId: pub.serviceId,
        consumerServiceId: sub.serviceId,
        protocol: pub.protocol,
        channelName: pub.normalizedChannel,
        source:
          pub.source === 'declared' || sub.source === 'declared'
            ? 'declared'
            : 'static_ast',
        confidence: pub.confidence,
        ...(pub.location ? { producerLocation: pub.location } : {}),
        ...(sub.location ? { consumerLocation: sub.location } : {}),
      });
    }
  }

  // Compute cross-service attack paths: Entry (Service A) -> Channel -> Sink (Service B)
  const crossServiceAttackPaths: CrossServiceAttackPath[] = [];
  const seenPaths = new Set<string>();

  for (const link of crossServiceLinks) {
    const prodGraph = graphByService.get(link.producerServiceId);
    const consGraph = graphByService.get(link.consumerServiceId);
    if (!prodGraph || !consGraph) continue;

    const prodEntries = prodGraph.nodes
      .filter((n) => n.kind === 'entry_http' || n.kind === 'entry_bridge' || n.kind === 'entry_ai_tool')
      .map((n) => n.label);
    const consSinks = consGraph.nodes
      .filter((n) => n.kind === 'sink')
      .map((n) => n.label);

    const consHasGuard = consGraph.edges.some((e) => e.relation === 'guarded_by');

    if (prodEntries.length > 0 && consSinks.length > 0) {
      const entryLabel = prodEntries[0] ?? link.producerServiceId;
      const sinkLabel = consSinks[0] ?? link.consumerServiceId;
      const pKey = `${link.producerServiceId}:${entryLabel}:${link.protocol}:${link.channelName}:${link.consumerServiceId}:${sinkLabel}`;
      if (!seenPaths.has(pKey)) {
        seenPaths.add(pKey);
        crossServiceAttackPaths.push({
          producerServiceId: link.producerServiceId,
          producerEntry: entryLabel,
          protocol: link.protocol,
          channelName: link.channelName,
          consumerServiceId: link.consumerServiceId,
          consumerSink: sinkLabel,
          consumerGuarded: consHasGuard,
        });
      }
    }
  }

  return {
    services: serviceSummaries,
    crossServiceLinks,
    fleetDependencyIndex,
    crossServiceAttackPaths,
  };
}

export function queryFleetKnowledgeGraph(
  fleet: FleetKnowledgeGraph,
  input: FleetGraphQueryInput,
) {
  switch (input.query) {
    case 'overview':
      return {
        services: fleet.services,
        crossServiceLinks: fleet.crossServiceLinks.length,
        indexedPackages: Object.keys(fleet.fleetDependencyIndex).length,
        crossServiceAttackPaths: fleet.crossServiceAttackPaths.length,
      };
    case 'related_services': {
      const links = fleet.crossServiceLinks.filter((l) => {
        if (input.targetId && l.producerServiceId !== input.targetId && l.consumerServiceId !== input.targetId) {
          return false;
        }
        if (input.channel && !l.channelName.includes(input.channel)) {
          return false;
        }
        return true;
      });
      return { links };
    }
    case 'cve_impact': {
      const usages = fleet.fleetDependencyIndex[input.package] ?? [];
      const filtered =
        input.symbols && input.symbols.length > 0
          ? usages.filter((u) => u.member && input.symbols?.includes(u.member))
          : usages;
      const affectedServices = [...new Set(filtered.map((u) => u.targetId))];
      return {
        package: input.package,
        affectedServices,
        usages: filtered,
      };
    }
    case 'cross_service_attack_paths': {
      const paths = input.targetId
        ? fleet.crossServiceAttackPaths.filter(
            (p) =>
              p.producerServiceId === input.targetId ||
              p.consumerServiceId === input.targetId,
          )
        : fleet.crossServiceAttackPaths;
      return { paths };
    }
  }
}

export function renderFleetGraphReport(fleet: FleetKnowledgeGraph): string {
  const lines: string[] = [
    `# Fleet Knowledge Graph Report`,
    `Services: ${fleet.services.length} | Cross-Service Links: ${fleet.crossServiceLinks.length} | Cross-Service Attack Paths: ${fleet.crossServiceAttackPaths.length}`,
    '',
    '## Cross-Service Links',
    ...fleet.crossServiceLinks.map(
      (l) =>
        `- ${l.producerServiceId} --[${l.protocol}:${l.channelName} (${l.source})]--> ${l.consumerServiceId}`,
    ),
    '',
    '## Cross-Service Attack Paths',
    ...fleet.crossServiceAttackPaths.map(
      (p) =>
        `- [${p.producerServiceId}] ${p.producerEntry} --[${p.protocol}:${p.channelName}]--> [${p.consumerServiceId}] ${p.consumerSink} (consumerGuarded=${p.consumerGuarded})`,
    ),
  ];
  return lines.join('\n');
}
