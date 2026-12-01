import type {
  ChannelProtocol,
  CodeGraphConfidence,
  TargetManifest,
  TopologyChannel,
} from '../../contracts/types';
import { resolveEnvPlaceholders } from './detect/envResolver';
import type { RawCodeGraphNode, SecurityCodeGraph } from './types';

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
  forwardedIdentityHeaders?: string[];
  forwardedIdentityFields?: string[];
  trustGap?: boolean;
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
  forwardedIdentityHeaders?: string[];
  forwardedIdentityFields?: string[];
  trustGap?: boolean;
}

export interface CrossServiceTrustGap {
  producerServiceId: string;
  producerEntry?: string;
  producerLocation?: string;
  consumerServiceId: string;
  consumerRoute: string;
  consumerLocation?: string;
  protocol: ChannelProtocol;
  forwardedIdentityHeaders: string[];
  forwardedIdentityFields: string[];
  acceptedIdentityInputs: string[];
  consumerGuarded: false;
  reason: string;
}

export interface FleetKnowledgeGraph {
  services: FleetServiceSummary[];
  crossServiceLinks: CrossServiceLink[];
  fleetDependencyIndex: Record<string, FleetDependencyUsage[]>;
  crossServiceAttackPaths: CrossServiceAttackPath[];
  trustGaps: CrossServiceTrustGap[];
}

export type FleetGraphQueryInput =
  | { query: 'overview' }
  | { query: 'related_services'; targetId?: string; channel?: string }
  | { query: 'cve_impact'; package: string; symbols?: readonly string[] }
  | { query: 'cross_service_attack_paths'; targetId?: string }
  | { query: 'trust_gaps'; targetId?: string };

interface ChannelEndpoint {
  serviceId: string;
  protocol: ChannelProtocol;
  matchKey: string;
  displayChannel: string;
  source: 'declared' | 'static_ast';
  confidence: CodeGraphConfidence;
  handlerId?: string;
  location?: string;
  forwardedHeaders?: string[];
  forwardedFields?: string[];
  targetServiceId?: string;
}

function stripHttpPath(raw: string): string {
  const trimmed = raw.trim();
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      // Decode percent-encoded `{` / `}` so `${walletId}` and `{id}` stay recognizable after `new URL()`.
      const decoded = decodeURIComponent(new URL(trimmed).pathname);
      return decoded.replace(/\/+$/, '') || '/';
    }
  } catch {
    // Template expressions that fail URL parse fall through to regex stripping below.
  }
  const stripped =
    trimmed
      .replace(/^(GET|POST|PUT|PATCH|DELETE)\s+/i, '')
      .replace(/^(?:https?:\/\/[^/]+|\$\{[^}]+\})(?=\/|$)/i, '')
      .split('?')[0] ?? '';
  return stripped.replace(/\/+$/, '') || '/';
}

/**
 * Canonicalizes dynamic HTTP path segments (`:id`, `{id}`, `${walletId}`) into `:param`
 * so producer `fetch(\`.../wallets/\${id}/withdraw\`)` matches consumer `/wallets/:id/withdraw`
 * or FastAPI `/wallets/{id}/withdraw` deterministically.
 */
export function canonicalizeChannelMatchKey(protocol: ChannelProtocol, raw: string): string {
  if (protocol !== 'http') {
    return raw.trim();
  }
  const pathname = stripHttpPath(raw);
  if (pathname === '/') return '/';
  return (
    pathname
      .split('/')
      .map((seg) => {
        if (!seg) return '';
        if (seg.startsWith(':')) return ':param';
        if (/^\$\{[^}]+\}$/.test(seg) || /^\{[^}]+\}$/.test(seg)) return ':param';
        return seg;
      })
      .join('/') || '/'
  );
}

function normalizeDisplayChannel(protocol: ChannelProtocol, raw: string): string {
  return protocol === 'http' ? stripHttpPath(raw) : raw.trim();
}

function resolveTopologyName(
  ch: TopologyChannel,
  envMap: Record<string, string>,
): string {
  if (ch.envVar && envMap[ch.envVar]) {
    return resolveEnvPlaceholders(envMap[ch.envVar] ?? ch.name, envMap);
  }
  return resolveEnvPlaceholders(ch.name, envMap);
}

function isEntrypointNode(node: RawCodeGraphNode): boolean {
  return (
    node.kind === 'entry_http' ||
    node.kind === 'entry_bridge' ||
    node.kind === 'entry_ai_tool'
  );
}

/** Forward BFS over intra-service call/sink edges (`calls`, `reaches_sink`). */
function collectForwardReachableIds(graph: SecurityCodeGraph, startId: string): Set<string> {
  const adj = new Map<string, string[]>();
  for (const edge of graph.edges) {
    if (edge.relation !== 'calls' && edge.relation !== 'reaches_sink') continue;
    const list = adj.get(edge.source) ?? [];
    list.push(edge.target);
    adj.set(edge.source, list);
  }
  const visited = new Set<string>([startId]);
  const queue = [startId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const next of adj.get(curr) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

/** Reverse BFS to find entrypoints that reach `targetHandlerId` (including when `targetHandlerId` itself is an entrypoint). */
function findEntrypointsReachingHandler(
  graph: SecurityCodeGraph,
  targetHandlerId: string | undefined,
): RawCodeGraphNode[] {
  const entries = graph.nodes.filter(isEntrypointNode);
  if (!targetHandlerId) {
    return entries;
  }
  return entries.filter((entry) =>
    collectForwardReachableIds(graph, entry.id).has(targetHandlerId),
  );
}

/** Finds sinks reachable from a specific consumer handler (`handlerId`), or any sink for declared service-level links. */
function findSinksReachedFromConsumer(
  graph: SecurityCodeGraph,
  consumerHandlerId: string | undefined,
): RawCodeGraphNode[] {
  const sinks = graph.nodes.filter((n) => n.kind === 'sink');
  if (!consumerHandlerId) {
    return sinks;
  }
  const reachable = collectForwardReachableIds(graph, consumerHandlerId);
  return sinks.filter((s) => reachable.has(s.id));
}

const IDENTITY_HEADER_NAMES = new Set([
  'x-user-id',
  'x-userid',
  'x-tenant-id',
  'x-org-id',
  'x-organization-id',
  'x-principal-id',
  'x-role',
  'x-roles',
  'x-account-id',
  'x-actor-id',
  'x-member-id',
  'x-internal-user',
  'x-auth-user',
  'x-caller-id',
  'x-customer-id',
]);

const IDENTITY_FIELD_NORMALIZED = new Set([
  'userid',
  'tenantid',
  'orgid',
  'organizationid',
  'principalid',
  'role',
  'roles',
  'accountid',
  'actorid',
  'ownerid',
  'memberid',
  'internaluser',
]);

function isSpoofableIdentityHeader(rawHeader: string): boolean {
  const lower = rawHeader.trim().toLowerCase();
  if (!lower || lower === 'authorization' || lower === 'cookie') return false;
  return IDENTITY_HEADER_NAMES.has(lower);
}

function isIdentityPayloadField(rawField: string): boolean {
  const trimmed = rawField.trim();
  if (!trimmed) return false;
  const normalized = trimmed.replace(/[-_]/g, '').toLowerCase();
  return IDENTITY_FIELD_NORMALIZED.has(normalized);
}

function collectConsumerAcceptedIdentityInputs(
  graph: SecurityCodeGraph,
  consumerHandlerId: string | undefined,
): string[] {
  if (!consumerHandlerId) return [];
  const reachable = collectForwardReachableIds(graph, consumerHandlerId);
  const out = new Set<string>();

  for (const node of graph.nodes) {
    if (!reachable.has(node.id)) continue;
    for (const h of node.metadata?.acceptedHeaders ?? []) {
      if (isSpoofableIdentityHeader(h)) {
        out.add(h.trim().toLowerCase());
      }
    }
    for (const field of node.metadata?.inputSchemaFields ?? []) {
      if (field.source === 'headers') {
        if (isSpoofableIdentityHeader(field.name)) {
          out.add(field.name.trim().toLowerCase());
        }
      } else if (isIdentityPayloadField(field.name)) {
        out.add(field.name.trim());
      } else if (isSpoofableIdentityHeader(field.name)) {
        out.add(field.name.trim().toLowerCase());
      }
    }
  }

  return [...out];
}

function formatTrustGapReason(
  producerServiceId: string,
  consumerServiceId: string,
  consumerRoute: string,
  forwardedHeaders: readonly string[],
  forwardedFields: readonly string[],
  acceptedInputs: readonly string[],
): string {
  const clauses: string[] = [];
  if (forwardedHeaders.length > 0) {
    clauses.push(`forwards identity header(s) [${forwardedHeaders.join(', ')}]`);
  }
  if (forwardedFields.length > 0) {
    clauses.push(`forwards identity field(s) [${forwardedFields.join(', ')}]`);
  }
  if (acceptedInputs.length > 0) {
    clauses.push(`accepts unverified identity input(s) [${acceptedInputs.join(', ')}]`);
  }
  return `Unguarded route '${consumerRoute}' in '${consumerServiceId}' lacks authentication middleware while cross-service traffic from '${producerServiceId}' ${clauses.join(' and ')}.`;
}

/**
 * Checks whether the specific consumer handler (`consumerHandlerId`) is protected by a
 * `guarded_by` middleware edge. Never marks an unguarded consumer guarded just because
 * an unrelated `/admin` route in the same repo has a guard.
 */
function isConsumerHandlerGuarded(
  graph: SecurityCodeGraph,
  consumerHandlerId: string | undefined,
): boolean {
  if (!consumerHandlerId) {
    return false;
  }
  return graph.edges.some(
    (e) => e.source === consumerHandlerId && e.relation === 'guarded_by',
  );
}

/**
 * Deterministically stitches per-repo `SecurityCodeGraph` instances and optional
 * `antflow.target.json` `topology` declarations into a multi-repo Fleet Knowledge Graph.
 */
export function buildFleetKnowledgeGraph(
  services: readonly FleetServiceInput[],
): FleetKnowledgeGraph {
  const serviceSummaries: FleetServiceSummary[] = [];
  const producers: ChannelEndpoint[] = [];
  const consumers: ChannelEndpoint[] = [];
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
          matchKey: canonicalizeChannelMatchKey(pub.protocol, resolved),
          displayChannel: normalizeDisplayChannel(pub.protocol, resolved),
          source: 'declared',
          confidence: 'EXTRACTED',
          ...(pub.targetServiceId ? { targetServiceId: pub.targetServiceId } : {}),
        });
      }
      for (const sub of svc.topology.consumes) {
        const resolved = resolveTopologyName(sub, envMap);
        consumers.push({
          serviceId: svc.targetId,
          protocol: sub.protocol,
          matchKey: canonicalizeChannelMatchKey(sub.protocol, resolved),
          displayChannel: normalizeDisplayChannel(sub.protocol, resolved),
          source: 'declared',
          confidence: 'EXTRACTED',
          ...(sub.targetServiceId ? { targetServiceId: sub.targetServiceId } : {}),
        });
      }
    }

    // 3. Collect static AST channel nodes & edges
    const nodeById = new Map(svc.graph.nodes.map((n) => [n.id, n]));
    const channelNodes = new Map(
      svc.graph.nodes
        .filter((n) => n.kind === 'channel' && n.metadata?.channelProtocol && n.metadata.channelName)
        .map((n) => [n.id, n]),
    );

    for (const edge of svc.graph.edges) {
      if (edge.relation === 'publishes_to') {
        const chNode = channelNodes.get(edge.target);
        if (chNode?.metadata?.channelProtocol && chNode.metadata.channelName) {
          const proto = chNode.metadata.channelProtocol;
          const raw = chNode.metadata.channelName;
          const callerNode = nodeById.get(edge.source);
          const rawHeaders = [
            ...(chNode.metadata.forwardedHeaders ?? []),
            ...(callerNode?.metadata?.forwardedHeaders ?? []),
          ];
          const rawFields = [
            ...(chNode.metadata.forwardedFields ?? []),
            ...(callerNode?.metadata?.forwardedFields ?? []),
          ];
          producers.push({
            serviceId: svc.targetId,
            protocol: proto,
            matchKey: canonicalizeChannelMatchKey(proto, raw),
            displayChannel: normalizeDisplayChannel(proto, raw),
            source: 'static_ast',
            confidence: edge.confidence,
            handlerId: edge.source,
            ...(edge.location ? { location: edge.location } : {}),
            ...(rawHeaders.length > 0 ? { forwardedHeaders: rawHeaders } : {}),
            ...(rawFields.length > 0 ? { forwardedFields: rawFields } : {}),
          });
        }
      } else if (edge.relation === 'consumes_from') {
        const chNode = channelNodes.get(edge.source);
        if (chNode?.metadata?.channelProtocol && chNode.metadata.channelName) {
          const proto = chNode.metadata.channelProtocol;
          const raw = chNode.metadata.channelName;
          consumers.push({
            serviceId: svc.targetId,
            protocol: proto,
            matchKey: canonicalizeChannelMatchKey(proto, raw),
            displayChannel: normalizeDisplayChannel(proto, raw),
            source: 'static_ast',
            confidence: edge.confidence,
            handlerId: edge.target,
            ...(edge.location ? { location: edge.location } : {}),
          });
        }
      }
    }

    // 4. Register HTTP entrypoints as implicit HTTP consumers
    for (const node of svc.graph.nodes) {
      if (node.kind === 'entry_http' && node.metadata?.routePath) {
        consumers.push({
          serviceId: svc.targetId,
          protocol: 'http',
          matchKey: canonicalizeChannelMatchKey('http', node.metadata.routePath),
          displayChannel: normalizeDisplayChannel('http', node.metadata.routePath),
          source: 'static_ast',
          confidence: 'EXTRACTED',
          handlerId: node.id,
          location: `${node.sourceFile}:${node.line}`,
        });
      }
    }
  }

  // Stitch producers -> consumers and compute handler-scoped cross-service attack paths & trust gaps
  const crossServiceLinks: CrossServiceLink[] = [];
  const crossServiceAttackPaths: CrossServiceAttackPath[] = [];
  const trustGaps: CrossServiceTrustGap[] = [];
  const linkByKey = new Map<string, CrossServiceLink>();
  const pathByKey = new Map<string, CrossServiceAttackPath>();
  const trustGapByKey = new Map<string, CrossServiceTrustGap>();

  const staticProducerKeys = new Set(
    producers
      .filter((p) => p.source === 'static_ast' && p.handlerId !== undefined)
      .map((p) => `${p.serviceId}:${p.protocol}:${p.matchKey}`),
  );
  const effectiveProducers = producers.filter(
    (p) =>
      p.source !== 'declared' ||
      p.handlerId !== undefined ||
      !staticProducerKeys.has(`${p.serviceId}:${p.protocol}:${p.matchKey}`),
  );

  const staticConsumerKeys = new Set(
    consumers
      .filter((c) => c.source === 'static_ast' && c.handlerId !== undefined)
      .map((c) => `${c.serviceId}:${c.protocol}:${c.matchKey}`),
  );
  const effectiveConsumers = consumers.filter(
    (c) =>
      c.source !== 'declared' ||
      c.handlerId !== undefined ||
      !staticConsumerKeys.has(`${c.serviceId}:${c.protocol}:${c.matchKey}`),
  );

  for (const pub of effectiveProducers) {
    for (const sub of effectiveConsumers) {
      if (pub.serviceId === sub.serviceId) continue;
      if (pub.protocol !== sub.protocol) continue;
      if (pub.matchKey !== sub.matchKey) continue;
      if (pub.targetServiceId && pub.targetServiceId !== sub.serviceId) continue;
      if (sub.targetServiceId && sub.targetServiceId !== pub.serviceId) continue;

      // Prefer the consumer's canonical route display (e.g. `/wallets/:id/withdraw`) over `${walletId}`.
      const channelName =
        pub.protocol === 'http' && !sub.displayChannel.includes('${')
          ? sub.displayChannel
          : pub.displayChannel;

      const forwardedIdentityHeaders = [
        ...new Set(
          (pub.forwardedHeaders ?? [])
            .filter(isSpoofableIdentityHeader)
            .map((h) => h.trim().toLowerCase()),
        ),
      ];
      const forwardedIdentityFields = [
        ...new Set(
          (pub.forwardedFields ?? [])
            .filter(isIdentityPayloadField)
            .map((f) => f.trim()),
        ),
      ];

      const linkKey = `${pub.serviceId}->${sub.serviceId}:${pub.protocol}:${pub.matchKey}`;
      const resolvedSource: 'declared' | 'static_ast' =
        pub.source === 'declared' || sub.source === 'declared' ? 'declared' : 'static_ast';
      let link = linkByKey.get(linkKey);
      if (!link) {
        link = {
          producerServiceId: pub.serviceId,
          consumerServiceId: sub.serviceId,
          protocol: pub.protocol,
          channelName,
          source: resolvedSource,
          confidence: pub.confidence,
          ...(pub.location ? { producerLocation: pub.location } : {}),
          ...(sub.location ? { consumerLocation: sub.location } : {}),
        };
        linkByKey.set(linkKey, link);
        crossServiceLinks.push(link);
      } else if (resolvedSource === 'static_ast' && link.source === 'declared') {
        link.source = 'static_ast';
        link.confidence = pub.confidence;
        if (pub.location) link.producerLocation = pub.location;
        if (sub.location) link.consumerLocation = sub.location;
      }

      if (forwardedIdentityHeaders.length > 0) {
        link.forwardedIdentityHeaders = [
          ...new Set([...(link.forwardedIdentityHeaders ?? []), ...forwardedIdentityHeaders]),
        ];
      }
      if (forwardedIdentityFields.length > 0) {
        link.forwardedIdentityFields = [
          ...new Set([...(link.forwardedIdentityFields ?? []), ...forwardedIdentityFields]),
        ];
      }

      const prodGraph = graphByService.get(pub.serviceId);
      const consGraph = graphByService.get(sub.serviceId);
      if (!prodGraph || !consGraph) continue;

      const prodEntries = findEntrypointsReachingHandler(prodGraph, pub.handlerId);
      const consSinks = findSinksReachedFromConsumer(consGraph, sub.handlerId);
      const consumerGuarded = isConsumerHandlerGuarded(consGraph, sub.handlerId);
      const acceptedIdentityInputs = collectConsumerAcceptedIdentityInputs(consGraph, sub.handlerId);

      const isTrustGap =
        !consumerGuarded &&
        (forwardedIdentityHeaders.length > 0 ||
          forwardedIdentityFields.length > 0 ||
          acceptedIdentityInputs.length > 0);

      if (isTrustGap) {
        link.trustGap = true;
        const gapKey = `${pub.serviceId}->${sub.serviceId}:${pub.protocol}:${pub.matchKey}`;
        const existingGap = trustGapByKey.get(gapKey);
        if (existingGap) {
          existingGap.forwardedIdentityHeaders = [
            ...new Set([...existingGap.forwardedIdentityHeaders, ...forwardedIdentityHeaders]),
          ];
          existingGap.forwardedIdentityFields = [
            ...new Set([...existingGap.forwardedIdentityFields, ...forwardedIdentityFields]),
          ];
          existingGap.acceptedIdentityInputs = [
            ...new Set([...existingGap.acceptedIdentityInputs, ...acceptedIdentityInputs]),
          ];
          existingGap.reason = formatTrustGapReason(
            existingGap.producerServiceId,
            existingGap.consumerServiceId,
            existingGap.consumerRoute,
            existingGap.forwardedIdentityHeaders,
            existingGap.forwardedIdentityFields,
            existingGap.acceptedIdentityInputs,
          );
        } else {
          const gap: CrossServiceTrustGap = {
            producerServiceId: pub.serviceId,
            ...(prodEntries[0] ? { producerEntry: prodEntries[0].label } : {}),
            ...(pub.location ? { producerLocation: pub.location } : {}),
            consumerServiceId: sub.serviceId,
            consumerRoute: channelName,
            ...(sub.location ? { consumerLocation: sub.location } : {}),
            protocol: pub.protocol,
            forwardedIdentityHeaders,
            forwardedIdentityFields,
            acceptedIdentityInputs,
            consumerGuarded: false,
            reason: formatTrustGapReason(
              pub.serviceId,
              sub.serviceId,
              channelName,
              forwardedIdentityHeaders,
              forwardedIdentityFields,
              acceptedIdentityInputs,
            ),
          };
          trustGapByKey.set(gapKey, gap);
          trustGaps.push(gap);
        }
      }

      for (const entry of prodEntries) {
        for (const sink of consSinks) {
          const pKey = `${pub.serviceId}:${entry.label}:${pub.protocol}:${channelName}:${sub.serviceId}:${sink.label}`;
          let pathItem = pathByKey.get(pKey);
          if (!pathItem) {
            pathItem = {
              producerServiceId: pub.serviceId,
              producerEntry: entry.label,
              protocol: pub.protocol,
              channelName,
              consumerServiceId: sub.serviceId,
              consumerSink: sink.label,
              consumerGuarded,
            };
            pathByKey.set(pKey, pathItem);
            crossServiceAttackPaths.push(pathItem);
          }
          if (forwardedIdentityHeaders.length > 0) {
            pathItem.forwardedIdentityHeaders = [
              ...new Set([...(pathItem.forwardedIdentityHeaders ?? []), ...forwardedIdentityHeaders]),
            ];
          }
          if (forwardedIdentityFields.length > 0) {
            pathItem.forwardedIdentityFields = [
              ...new Set([...(pathItem.forwardedIdentityFields ?? []), ...forwardedIdentityFields]),
            ];
          }
          if (isTrustGap) {
            pathItem.trustGap = true;
          }
        }
      }
    }
  }

  return {
    services: serviceSummaries,
    crossServiceLinks,
    fleetDependencyIndex,
    crossServiceAttackPaths,
    trustGaps,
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
        trustGaps: fleet.trustGaps.length,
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
          ? usages.filter((u) => u.member === undefined || input.symbols?.includes(u.member))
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
    case 'trust_gaps': {
      const gaps = input.targetId
        ? fleet.trustGaps.filter(
            (g) =>
              g.producerServiceId === input.targetId ||
              g.consumerServiceId === input.targetId,
          )
        : fleet.trustGaps;
      return { total: gaps.length, trustGaps: gaps };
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

  if (fleet.trustGaps.length > 0) {
    lines.push(
      '',
      '## Cross-Service Trust Boundary Gaps',
      ...fleet.trustGaps.map(
        (g) =>
          `- [${g.producerServiceId}${g.producerEntry ? ` ${g.producerEntry}` : ''}] --[${g.protocol}:${g.consumerRoute}]--> [${g.consumerServiceId}] (consumerGuarded=false): ${g.reason}`,
      ),
    );
  }

  return lines.join('\n');
}
