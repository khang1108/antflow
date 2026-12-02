import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronRight,
  FolderGit2,
  Layers,
  MessageSquare,
  Network,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  TARGETS_UPDATED_EVENT,
  openRepoOnboardingModal,
  type TargetsUpdatedDetail,
} from '@/features/repositories/repositories.utils';
import {
  fleetCoordinationApi,
  type FleetIncident,
  type NegotiationMessageKind,
} from '@/shared/api/fleetCoordinationApi';
import {
  fleetGraphApi,
  type FleetDispatchPlanResponse,
  type FleetKnowledgeGraph,
  type SecurityGraphLens,
  type TargetCodeGraphResponse,
} from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useAppStore } from '@/store/useAppStore';
import { GraphInspectorRail, type InspectorSelection } from './components/GraphInspectorRail';
import { LensToolbar } from './components/LensToolbar';
import {
  getIncidentDepartmentOptions,
  getIncidentReplyDraft,
  updateIncidentReplyDraft,
  type IncidentReplyDraft,
} from './coordinationDrafts';
import { computeFleetTopologyLayout, computeLayeredGraphLayout } from './layout/layeredLayout';
import { ChannelBridgeNode } from './nodes/ChannelBridgeNode';
import { GroupRankHeaderNode } from './nodes/GroupRankHeaderNode';
import { SecurityEntityNode } from './nodes/SecurityEntityNode';
import { ServiceFleetNode } from './nodes/ServiceFleetNode';

const NODE_TYPES = {
  serviceFleet: ServiceFleetNode,
  securityEntity: SecurityEntityNode,
  channelBridge: ChannelBridgeNode,
  rankHeader: GroupRankHeaderNode,
} as const;

function collectConnectedChain(
  startId: string,
  edges: readonly { id: string; source: string; target: string }[],
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>([startId]);
  const edgeIds = new Set<string>();

  const downQueue = [startId];
  const downVisited = new Set<string>([startId]);
  while (downQueue.length > 0) {
    const cur = downQueue.shift()!;
    for (const e of edges) {
      if (e.source === cur) {
        edgeIds.add(e.id);
        nodeIds.add(e.target);
        if (!downVisited.has(e.target)) {
          downVisited.add(e.target);
          downQueue.push(e.target);
        }
      }
    }
  }

  const upQueue = [startId];
  const upVisited = new Set<string>([startId]);
  while (upQueue.length > 0) {
    const cur = upQueue.shift()!;
    for (const e of edges) {
      if (e.target === cur) {
        edgeIds.add(e.id);
        nodeIds.add(e.source);
        if (!upVisited.has(e.source)) {
          upVisited.add(e.source);
          upQueue.push(e.source);
        }
      }
    }
  }

  return { nodeIds, edgeIds };
}

export function FleetGraphPage() {
  const graphNavIntent = useAppStore((s) => s.graphNavIntent);
  const clearGraphNavIntent = useAppStore((s) => s.clearGraphNavIntent);
  const setRoute = useAppStore((s) => s.setRoute);
  const isOrgAdmin = useAppStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );

  const [level, setLevel] = useState<'fleet' | 'service'>(() =>
    graphNavIntent?.level === 'service' && graphNavIntent.targetId ? 'service' : 'fleet',
  );
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(
    () => graphNavIntent?.targetId ?? null,
  );
  const [lens, setLens] = useState<SecurityGraphLens>(() => graphNavIntent?.lens ?? 'attack_surface');
  const [incidentOverlayId, setIncidentOverlayId] = useState<string | null>(
    () => graphNavIntent?.incidentId ?? null,
  );
  const [includeGuarded, setIncludeGuarded] = useState(true);

  const [fleet, setFleet] = useState<FleetKnowledgeGraph | null>(null);
  const [showL1EdgeLabels, setShowL1EdgeLabels] = useState(false);
  const [hoveredL1NodeId, setHoveredL1NodeId] = useState<string | null>(null);
  const [hoveredL1EdgeId, setHoveredL1EdgeId] = useState<string | null>(null);
  const [hoveredL2NodeId, setHoveredL2NodeId] = useState<string | null>(null);
  const [hoveredL2EdgeId, setHoveredL2EdgeId] = useState<string | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleHoverFocus = useCallback((apply: () => void) => {
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      apply();
    }, 500);
  }, []);

  const clearHoverFocus = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredL1NodeId(null);
    setHoveredL1EdgeId(null);
    setHoveredL2NodeId(null);
    setHoveredL2EdgeId(null);
  }, []);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
    };
  }, []);
  const [fleetLoading, setFleetLoading] = useState(true);
  const [l2Graph, setL2Graph] = useState<TargetCodeGraphResponse | null>(null);
  const [l2Loading, setL2Loading] = useState(
    () => graphNavIntent?.level === 'service' && Boolean(graphNavIntent.targetId),
  );

  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pkgQuery, setPkgQuery] = useState(() => graphNavIntent?.cvePackage ?? '');
  const [symbolQuery, setSymbolQuery] = useState(() => graphNavIntent?.cveSymbol ?? '');
  const [appliedCve, setAppliedCve] = useState<{ pkg: string; syms: string }>(() => ({
    pkg: graphNavIntent?.cvePackage ?? '',
    syms: graphNavIntent?.cveSymbol ?? '',
  }));
  const [dispatchPlan, setDispatchPlan] = useState<FleetDispatchPlanResponse | null>(null);
  const [queryBusy, setQueryBusy] = useState(false);
  const [selection, setSelection] = useState<InspectorSelection | null>(null);

  const [incidents, setIncidents] = useState<FleetIncident[]>([]);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, IncidentReplyDraft>>({});
  const [cveDrawerOpen, setCveDrawerOpen] = useState(() =>
    Boolean(graphNavIntent?.cvePackage || graphNavIntent?.cveSymbol),
  );

  useEffect(() => {
    if (graphNavIntent) {
      clearGraphNavIntent();
    }
  }, [graphNavIntent, clearGraphNavIntent]);

  const loadFleet = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setFleetLoading(true);
    setError(null);
    try {
      const [res, incRes] = await Promise.all([
        fleetGraphApi.getFleetGraph(forceRefresh),
        fleetCoordinationApi.listIncidents(),
      ]);
      setFleet(res.fleet);
      setIncidents(incRes.incidents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load fleet knowledge graph');
    } finally {
      setFleetLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fleetGraphApi.getFleetGraph(false),
      fleetCoordinationApi.listIncidents(),
    ])
      .then(([res, incRes]) => {
        if (!cancelled) {
          setFleet(res.fleet);
          setIncidents(incRes.incidents);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load fleet knowledge graph');
        }
      })
      .finally(() => {
        if (!cancelled) setFleetLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onTargetsUpdated = (event: Event) => {
      const detail = (event as CustomEvent<TargetsUpdatedDetail>).detail;
      if (
        detail?.action === 'deleted' &&
        selectedTargetId &&
        detail.targetId === selectedTargetId
      ) {
        setLevel('fleet');
        setSelectedTargetId(null);
        setL2Graph(null);
        setSelection(null);
      }
      void loadFleet(true);
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    };
  }, [selectedTargetId, loadFleet]);

  useEffect(() => {
    if (level !== 'service' || !selectedTargetId) return;
    let cancelled = false;
    fleetGraphApi
      .getTargetCodeGraph(selectedTargetId, {
        lens,
        ...(incidentOverlayId ? { incidentId: incidentOverlayId } : {}),
        ...(appliedCve.pkg ? { package: appliedCve.pkg } : {}),
        ...(appliedCve.syms ? { symbols: appliedCve.syms } : {}),
        includeGuarded,
      })
      .then((res) => {
        if (!cancelled) {
          setL2Graph(res);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load service knowledge graph');
        }
      })
      .finally(() => {
        if (!cancelled) setL2Loading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [level, selectedTargetId, lens, incidentOverlayId, appliedCve, includeGuarded]);

  const drillIntoService = useCallback(
    (targetId: string, nextLens?: SecurityGraphLens) => {
      setSelection(null);
      setSelectedTargetId(targetId);
      setL2Graph(null);
      setL2Loading(true);
      if (nextLens) {
        setLens(nextLens);
      } else if (appliedCve.pkg) {
        setLens('cve_reachability');
      }
      setLevel('service');
    },
    [appliedCve.pkg],
  );

  const handleRefresh = useCallback(async () => {
    if (level === 'service' && selectedTargetId) {
      setRefreshing(true);
      setError(null);
      try {
        const res = await fleetGraphApi.getTargetCodeGraph(selectedTargetId, {
          lens,
          ...(incidentOverlayId ? { incidentId: incidentOverlayId } : {}),
          ...(appliedCve.pkg ? { package: appliedCve.pkg } : {}),
          ...(appliedCve.syms ? { symbols: appliedCve.syms } : {}),
          includeGuarded,
          refresh: true,
        });
        setL2Graph(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to rescan service knowledge graph');
      } finally {
        setRefreshing(false);
      }
      return;
    }
    await loadFleet(true);
  }, [level, selectedTargetId, lens, incidentOverlayId, appliedCve, includeGuarded, loadFleet]);

  const handleDispatchLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const pkg = pkgQuery.trim();
    const sym = symbolQuery.trim();
    if (!pkg) {
      setDispatchPlan(null);
      setAppliedCve({ pkg: '', syms: '' });
      return;
    }
    setQueryBusy(true);
    setError(null);
    setAppliedCve({ pkg, syms: sym });
    try {
      const res = await fleetGraphApi.planDispatch({
        package: pkg,
        ...(sym ? { symbols: sym.split(',').map((s) => s.trim()).filter(Boolean) } : {}),
      });
      setDispatchPlan(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dispatch lookup failed');
    } finally {
      setQueryBusy(false);
    }
  };

  const handleDispatchIncident = async () => {
    const pkg = appliedCve.pkg || pkgQuery.trim();
    const symsRaw = appliedCve.syms || symbolQuery.trim();
    const symbols = symsRaw
      ? symsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    setDispatchBusy(true);
    setError(null);
    try {
      const { incident } = await fleetCoordinationApi.dispatchIncident({
        title: pkg
          ? `CVE-${pkg}${symbols.length > 0 ? `.${symbols.join(',')}` : ''} Coordinated Fix`
          : 'Cross-Service Incident',
        ...(pkg ? { package: pkg } : {}),
        ...(symbols.length > 0 ? { symbols } : {}),
      });
      try {
        const incRes = await fleetCoordinationApi.listIncidents();
        setIncidents(incRes.incidents);
      } catch {
        setIncidents((prev) => [incident, ...prev.filter((i) => i.id !== incident.id)]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch incident');
    } finally {
      setDispatchBusy(false);
    }
  };

  const handleNegotiateReply = async (incident: FleetIncident) => {
    const draft = getIncidentReplyDraft(replyDrafts, incident);
    const text = draft.replyBody.trim();
    if (!text || draft.replyBusy) return;
    setReplyDrafts((prev) => updateIncidentReplyDraft(prev, incident, { replyBusy: true }));
    setError(null);
    try {
      const firstChannel = incident.sharedChannels[0];
      const { incident: updated } = await fleetCoordinationApi.postNegotiationMessage(incident.id, {
        fromDepartmentId: draft.fromDepartmentId,
        kind: draft.replyKind,
        body: text,
        ...(firstChannel
          ? { channelRef: `${firstChannel.protocol}:${firstChannel.channelName}` }
          : {}),
      });
      setIncidents((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      setReplyDrafts((prev) =>
        updateIncidentReplyDraft(prev, updated, { replyBody: '', replyBusy: false }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post negotiation message');
      setReplyDrafts((prev) => updateIncidentReplyDraft(prev, incident, { replyBusy: false }));
    }
  };

  const affectedSet = useMemo(
    () => new Set(dispatchPlan?.affectedServices ?? []),
    [dispatchPlan],
  );

  const l1Nodes: Node[] = useMemo(() => {
    if (!fleet) return [];
    const layout = computeFleetTopologyLayout(fleet.services, fleet.crossServiceLinks);
    const posMap = new Map(layout.map((p) => [p.id, p]));
    const selectedId = selection?.kind === 'fleet_service' ? selection.service.targetId : null;

    const activeL1Node = hoveredL1NodeId ?? selectedId;
    const activeL1Edge = hoveredL1EdgeId;

    let focusedL1NodeIds: Set<string> | null = null;
    if (activeL1Node) {
      const chainEdges = fleet.crossServiceLinks.map((l) => ({
        id: `l1-${l.producerServiceId}->${l.consumerServiceId}`,
        source: l.producerServiceId,
        target: l.consumerServiceId,
      }));
      focusedL1NodeIds = collectConnectedChain(activeL1Node, chainEdges).nodeIds;
    } else if (activeL1Edge) {
      focusedL1NodeIds = new Set();
      for (const link of fleet.crossServiceLinks) {
        if (`l1-${link.producerServiceId}->${link.consumerServiceId}` === activeL1Edge) {
          focusedL1NodeIds.add(link.producerServiceId);
          focusedL1NodeIds.add(link.consumerServiceId);
        }
      }
    }

    return fleet.services.map((svc) => {
      const pos = posMap.get(svc.targetId) ?? { x: 48, y: 48 };
      return {
        id: svc.targetId,
        type: 'serviceFleet',
        position: { x: pos.x, y: pos.y },
        style: {
          opacity: focusedL1NodeIds && !focusedL1NodeIds.has(svc.targetId) ? 0.28 : 1,
          transition: 'opacity 150ms ease',
        },
        data: {
          service: svc,
          isAffectedByCve: affectedSet.has(svc.targetId),
          isSelected: selectedId === svc.targetId,
          onInspectL2: (id: string) => drillIntoService(id),
        },
      };
    });
  }, [fleet, affectedSet, selection, drillIntoService, hoveredL1NodeId, hoveredL1EdgeId]);

  const l1Edges: Edge[] = useMemo(() => {
    if (!fleet) return [];
    const posById = new Map(l1Nodes.map((n) => [n.id, n.position]));
    const activeL1Node =
      hoveredL1NodeId ?? (selection?.kind === 'fleet_service' ? selection.service.targetId : null);

    const grouped = new Map<string, typeof fleet.crossServiceLinks>();
    for (const link of fleet.crossServiceLinks) {
      const key = `${link.producerServiceId}->${link.consumerServiceId}`;
      const list = grouped.get(key) ?? [];
      list.push(link);
      grouped.set(key, list);
    }

    const groupedEntries = [...grouped.entries()];
    const focusedL1EdgeIds = activeL1Node
      ? collectConnectedChain(
          activeL1Node,
          groupedEntries.map(([key, group]) => ({
            id: `l1-${key}`,
            source: group[0]!.producerServiceId,
            target: group[0]!.consumerServiceId,
          })),
        ).edgeIds
      : null;

    return groupedEntries.map(([key, group]) => {
      const first = group[0]!;
      const isAffected =
        affectedSet.has(first.producerServiceId) || affectedSet.has(first.consumerServiceId);
      const hasTrustGap = group.some((l) => l.trustGap === true);
      const baseLabel =
        group.length <= 2
          ? group.map((l) => `${l.protocol.toUpperCase()} ${l.channelName}`).join(' | ')
          : `${group.length} channels (${[...new Set(group.map((l) => l.protocol.toUpperCase()))].join(', ')})`;
      const label = !isAffected && hasTrustGap ? `${baseLabel} · TRUST GAP` : baseLabel;
      const isEdgeHovered = hoveredL1EdgeId === `l1-${key}`;
      const isFocused = isEdgeHovered || (focusedL1EdgeIds?.has(`l1-${key}`) ?? false);
      const stroke = isAffected
        ? '#fb923c'
        : hasTrustGap
          ? '#fb7185'
          : isFocused
            ? '#e4e4e7'
            : '#a1a1aa';
      const markerColor = isAffected
        ? '#fb923c'
        : hasTrustGap
          ? '#fb7185'
          : isFocused
            ? '#f4f4f5'
            : '#d4d4d8';

      const srcPos = posById.get(first.producerServiceId);
      const tgtPos = posById.get(first.consumerServiceId);
      const sameCol = Boolean(srcPos && tgtPos && srcPos.x === tgtPos.x);
      const sourceHandle = sameCol
        ? srcPos!.y < tgtPos!.y
          ? 'bottom-source'
          : 'top-source'
        : undefined;
      const targetHandle = sameCol
        ? srcPos!.y < tgtPos!.y
          ? 'top-target'
          : 'bottom-target'
        : undefined;

      return {
        id: `l1-${key}`,
        source: first.producerServiceId,
        target: first.consumerServiceId,
        ...(sourceHandle ? { sourceHandle } : {}),
        ...(targetHandle ? { targetHandle } : {}),
        label: showL1EdgeLabels || isFocused ? label : undefined,
        animated: isAffected || hasTrustGap,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: markerColor,
        },
        style: {
          stroke,
          strokeWidth: isEdgeHovered ? 2.4 : isAffected || hasTrustGap || isFocused ? 2 : 1.25,
          opacity:
            activeL1Node !== null || hoveredL1EdgeId !== null
              ? isFocused
                ? 1
                : 0.22
              : isAffected || hasTrustGap
                ? 1
                : 0.75,
        },
      };
    });
  }, [fleet, affectedSet, showL1EdgeLabels, l1Nodes, hoveredL1NodeId, hoveredL1EdgeId, selection]);

  const { l2Nodes, l2Edges } = useMemo(() => {
    if (!l2Graph) return { l2Nodes: [] as Node[], l2Edges: [] as Edge[] };
    const { positions, headers } = computeLayeredGraphLayout(l2Graph.nodes, l2Graph.edges);
    const posMap = new Map(positions.map((p) => [p.id, p]));
    const selectedNodeId = selection?.kind === 'l2_node' ? selection.node.id : null;
    const selectedEdgeId = selection?.kind === 'l2_edge' ? selection.edge.id : null;
    const activeL2Node = hoveredL2NodeId ?? selectedNodeId;
    const activeL2Edge = hoveredL2EdgeId ?? selectedEdgeId;

    let focusedL2NodeIds: Set<string> | null = null;
    let focusedL2EdgeIds: Set<string> | null = null;
    if (activeL2Node) {
      const chain = collectConnectedChain(activeL2Node, l2Graph.edges);
      focusedL2NodeIds = chain.nodeIds;
      focusedL2EdgeIds = chain.edgeIds;
    } else if (activeL2Edge) {
      const targetEdge = l2Graph.edges.find((e) => e.id === activeL2Edge);
      if (targetEdge) {
        focusedL2NodeIds = new Set([targetEdge.source, targetEdge.target]);
        focusedL2EdgeIds = new Set([targetEdge.id]);
      }
    }

    const headerNodes: Node[] = headers.map((h) => ({
      id: h.id,
      type: 'rankHeader',
      position: { x: h.x, y: h.y },
      selectable: false,
      draggable: false,
      data: { title: h.title, count: h.count },
    }));

    const entityNodes: Node[] = l2Graph.nodes.map((n) => {
      const pos = posMap.get(n.id) ?? { x: 48, y: 76 };
      if (n.kind === 'channel') {
        return {
          id: n.id,
          type: 'channelBridge',
          position: { x: pos.x, y: pos.y },
          style: {
            opacity: focusedL2NodeIds && !focusedL2NodeIds.has(n.id) ? 0.25 : 1,
            transition: 'opacity 150ms ease',
          },
          data: {
            entity: n,
            isSelected: selectedNodeId === n.id,
            onJumpToPeer: (peerId: string) => drillIntoService(peerId),
          },
        };
      }
      const dimmed =
        lens === 'attack_surface' &&
        (n.kind === 'entry_http' || n.kind === 'entry_bridge' || n.kind === 'entry_ai_tool') &&
        n.guarded === true &&
        includeGuarded;

      return {
        id: n.id,
        type: 'securityEntity',
        position: { x: pos.x, y: pos.y },
        style: {
          opacity: focusedL2NodeIds && !focusedL2NodeIds.has(n.id) ? 0.25 : 1,
          transition: 'opacity 150ms ease',
        },
        data: {
          entity: n,
          isSelected: selectedNodeId === n.id,
          dimmed,
        },
      };
    });

    const hasL2Focus = activeL2Node !== null || activeL2Edge !== null;
    const edges: Edge[] = l2Graph.edges.map((e) => {
      const isSelected = selectedEdgeId === e.id;
      const isEdgeHovered = hoveredL2EdgeId === e.id;
      const isConnectedToFocus = isEdgeHovered || (focusedL2EdgeIds?.has(e.id) ?? false);
      const isPriorityEdge =
        isSelected || e.highlighted || e.relation === 'guarded_by' || e.relation === 'writes_state';
      const stroke = isSelected
        ? '#f4f4f5'
        : e.highlighted
          ? '#fb923c'
          : e.relation === 'guarded_by'
            ? '#34d399'
            : e.relation === 'writes_state'
              ? '#fb7185'
              : isConnectedToFocus
                ? '#e4e4e7'
                : '#a1a1aa';
      const showLabel = hasL2Focus ? isConnectedToFocus || isSelected : isPriorityEdge;
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        label: showLabel ? e.relation : undefined,
        animated: e.highlighted && e.confidence === 'EXTRACTED',
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
        style: {
          stroke,
          strokeWidth: isEdgeHovered ? 2.4 : isSelected || e.highlighted || isConnectedToFocus ? 2 : 1.25,
          opacity: hasL2Focus
            ? isConnectedToFocus || isSelected
              ? 1
              : 0.14
            : isPriorityEdge
              ? 0.9
              : 0.45,
          ...(e.confidence !== 'EXTRACTED' ? { strokeDasharray: '5 4' } : {}),
        },
      };
    });

    return { l2Nodes: [...headerNodes, ...entityNodes], l2Edges: edges };
  }, [l2Graph, selection, lens, includeGuarded, drillIntoService, hoveredL2NodeId, hoveredL2EdgeId]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          level === 'service' && selectedTargetId
            ? `Security Knowledge Graph · ${selectedTargetId}`
            : 'Fleet Knowledge Graph'
        }
        subtitle={
          level === 'service'
            ? 'Intra-service attack surface, dependency reachability, shared-state races, and blast radius (0 LLM tokens).'
            : 'Service connections, CVE reachability, and response planning.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {level === 'service' && (
              <Button
                variant="secondary"
                data-testid="back-to-fleet-btn"
                onClick={() => {
                  setLevel('fleet');
                  setSelection(null);
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Fleet
              </Button>
            )}
            <Button
              variant="secondary"
              onClick={() => setRoute('repositories')}
            >
              <FolderGit2 className="h-3.5 w-3.5" />
              Repositories
            </Button>
            <Button
              variant="secondary"
              disabled={refreshing || fleetLoading || l2Loading}
              onClick={() => void handleRefresh()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Scanning…' : level === 'service' ? 'Rescan Service' : 'Rescan Fleet'}
            </Button>
            <Button
              variant="primary"
              disabled={!isOrgAdmin}
              title={isOrgAdmin ? 'Onboard a repository' : 'org_admin required'}
              onClick={openRepoOnboardingModal}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Repo
            </Button>
          </div>
        }
      />

      {/* Breadcrumb + Incident Overlay Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <nav aria-label="Knowledge graph hierarchy" className="af-pill-tabs font-mono text-zinc-400">
          <button
            type="button"
            onClick={() => {
              setLevel('fleet');
              setSelection(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-colors ${
              level === 'fleet'
                ? 'bg-zinc-100 font-semibold text-zinc-950 shadow-sm'
                : 'text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Fleet Topology
          </button>
          {level === 'service' && selectedTargetId && (
            <>
              <ChevronRight className="h-3.5 w-3.5 text-zinc-400" />
              <span className="rounded-full bg-[#22222c] px-3 py-1 font-semibold text-zinc-100">
                L2 · {selectedTargetId}
              </span>
            </>
          )}
        </nav>

        {incidentOverlayId && (
          <div
            data-testid="incident-overlay-bar"
            className="flex items-center gap-2.5 rounded-full border border-[#fb923c]/40 bg-[#1c1410] px-3.5 py-1.5 font-mono text-[0.76rem] text-[#fb923c]"
          >
            <span>Incident Overlay: {incidentOverlayId}</span>
            <button
              type="button"
              onClick={() => setRoute('incident-command')}
              className="underline hover:text-zinc-100"
            >
              Back to Incident
            </button>
            <button
              type="button"
              onClick={() => setIncidentOverlayId(null)}
              className="text-zinc-400 hover:text-zinc-100"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {level === 'fleet' ? (
        <>
          <div className="af-island flex items-center justify-between px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs text-zinc-300">
              <Search className="h-3.5 w-3.5 text-zinc-400" />
              <span className="font-medium">CVE Blast-Radius &amp; Dispatch Lookup</span>
              {appliedCve.pkg && (
                <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[11px] text-amber-300">
                  {appliedCve.pkg}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCveDrawerOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-input)] bg-[var(--bg-input)] px-3 py-1 text-xs font-medium text-zinc-300 hover:text-zinc-100 cursor-pointer"
            >
              {cveDrawerOpen ? 'Hide lookup' : 'Open lookup'}
              <ChevronRight className={`h-3.5 w-3.5 transition-transform ${cveDrawerOpen ? 'rotate-90' : ''}`} />
            </button>
          </div>
          <form
            hidden={!cveDrawerOpen}
            onSubmit={(e) => void handleDispatchLookup(e)}
            className={cveDrawerOpen ? 'af-island flex flex-wrap items-end gap-3 p-4 sm:p-5' : 'hidden'}
          >
            <label className="min-w-[180px] flex-1 space-y-1.5">
              <span className="block text-[0.76rem] font-medium text-zinc-400">
                CVE Package Lookup
              </span>
              <input
                value={pkgQuery}
                onChange={(e) => setPkgQuery(e.target.value)}
                placeholder="e.g. lodash or yaml"
                className="af-capsule-input w-full font-mono"
              />
            </label>
            <label className="min-w-[160px] flex-1 space-y-1.5">
              <span className="block text-[0.76rem] font-medium text-zinc-400">Symbol (optional)</span>
              <input
                value={symbolQuery}
                onChange={(e) => setSymbolQuery(e.target.value)}
                placeholder="e.g. defaultsDeep or load"
                className="af-capsule-input w-full font-mono"
              />
            </label>
            <Button type="submit" variant="primary" disabled={queryBusy}>
              <Search className="h-3.5 w-3.5" />
              {queryBusy ? 'Checking…' : 'Find Affected Services'}
            </Button>
            {dispatchPlan && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setPkgQuery('');
                  setSymbolQuery('');
                  setAppliedCve({ pkg: '', syms: '' });
                  setDispatchPlan(null);
                }}
              >
                Clear
              </Button>
            )}
          </form>

          {dispatchPlan && (
            <div className="af-island flex flex-wrap items-center justify-between gap-3 border-[#f97316]/35 p-4 text-xs sm:p-5">
              <div>
                <div className="font-semibold text-[#fb923c]">
                  Dispatch Plan: {dispatchPlan.affectedServices.length} affected service(s) ·{' '}
                  {dispatchPlan.sharedChannels.length} shared channel(s)
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {dispatchPlan.affectedServices.map((svc) => (
                    <button
                      key={svc}
                      type="button"
                      onClick={() => drillIntoService(svc, 'cve_reachability')}
                      className="rounded-full border border-[#2c2c35] bg-[#18181f] px-3 py-1 font-mono text-zinc-200 transition-colors hover:border-[#fb923c]"
                    >
                      {svc} →
                    </button>
                  ))}
                </div>
              </div>
              <Button
                type="button"
                variant="primary"
                data-testid="dispatch-affected-teams-btn"
                disabled={dispatchBusy || dispatchPlan.affectedServices.length === 0}
                onClick={() => void handleDispatchIncident()}
              >
                <Send className="h-3.5 w-3.5" />
                {dispatchBusy ? 'Dispatching…' : 'Dispatch to Affected Teams'}
              </Button>
            </div>
          )}

          {fleetLoading ? (
            <div className="af-island flex h-[420px] items-center justify-center text-xs text-zinc-400">
              Scanning org-registered repositories deterministically (0 LLM tokens)…
            </div>
          ) : !fleet || fleet.services.length === 0 ? (
            <EmptyState
              icon={<Network className="h-5 w-5" />}
              title="No registered services found"
              description="Onboard your Git repositories via CI/CD pipeline.yaml to stitch the cross-service APIGraph & Universal CPG."
              action={
                <Button
                  variant="primary"
                  disabled={!isOrgAdmin}
                  title={isOrgAdmin ? 'Onboard a repository' : 'org_admin required'}
                  onClick={openRepoOnboardingModal}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Repository
                </Button>
              }
            />
          ) : (
            <>
              <div className="af-island flex flex-col overflow-hidden bg-[#0b0b0f]/95 lg:h-[460px] lg:flex-row">
                <div className="relative h-[400px] flex-1 lg:h-full">
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    aria-pressed={showL1EdgeLabels}
                    data-testid="toggle-l1-edge-labels"
                    onClick={() => setShowL1EdgeLabels((v) => !v)}
                    className="absolute top-3 right-3 z-10"
                  >
                    {showL1EdgeLabels ? 'Hide edge labels' : 'Show edge labels'}
                  </Button>
                  <ReactFlow
                    nodes={l1Nodes}
                    edges={l1Edges}
                    nodeTypes={NODE_TYPES}
                    onNodeClick={(_ev, node) => {
                      const svc = fleet.services.find((s) => s.targetId === node.id);
                      if (!svc) return;
                      const relatedLinks = fleet.crossServiceLinks.filter(
                        (l) => l.producerServiceId === svc.targetId || l.consumerServiceId === svc.targetId,
                      );
                      setSelection({ kind: 'fleet_service', service: svc, relatedLinks });
                    }}
                    onNodeMouseEnter={(_ev, node) =>
                      scheduleHoverFocus(() => {
                        setHoveredL1EdgeId(null);
                        setHoveredL1NodeId(node.id);
                      })
                    }
                    onNodeMouseLeave={clearHoverFocus}
                    onEdgeMouseEnter={(_ev, edge) =>
                      scheduleHoverFocus(() => {
                        setHoveredL1NodeId(null);
                        setHoveredL1EdgeId(edge.id);
                      })
                    }
                    onEdgeMouseLeave={clearHoverFocus}
                    onNodeDoubleClick={(_ev, node) => drillIntoService(node.id)}
                    fitView
                    minZoom={0.2}
                  >
                    <Background color="#27272a" gap={20} />
                    <Controls />
                  </ReactFlow>
                </div>
                <GraphInspectorRail
                  selection={selection}
                  onClose={() => setSelection(null)}
                  onInspectL2={(id) => drillIntoService(id)}
                />
              </div>

              {(fleet.trustGaps?.length ?? 0) > 0 && (
                <section
                  data-testid="fleet-trust-gaps-panel"
                  className="af-island border-rose-500/30 p-5"
                >
                  <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
                    Cross-Service Trust Boundary Gaps (APIGraph L1) ({fleet.trustGaps!.length})
                  </h2>
                  <ul className="space-y-2.5 font-mono text-xs">
                    {fleet.trustGaps!.map((gap, idx) => {
                      const channelDisplay = gap.channelName ?? gap.consumerRoute ?? '';
                      const headers = gap.forwardedIdentityHeaders ?? [];
                      const fields = gap.forwardedIdentityFields ?? [];
                      return (
                        <li
                          key={`${gap.producerServiceId}-${gap.consumerServiceId}-${channelDisplay}-${idx}`}
                          className="af-subcard space-y-1.5 border-rose-500/20 px-3.5 py-3 text-zinc-200"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-100">
                              {gap.producerServiceId} → {gap.consumerServiceId}
                            </span>
                            <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2.5 py-0.5 text-[0.7rem] font-semibold text-rose-300">
                              {gap.protocol.toUpperCase()} {channelDisplay}
                            </span>
                          </div>
                          <p className="font-sans text-xs text-zinc-300">{gap.reason}</p>
                          {(headers.length > 0 || fields.length > 0) && (
                            <div className="flex flex-wrap gap-1.5 pt-0.5 text-[0.7rem]">
                              {headers.map((h) => (
                                <span
                                  key={`hdr-${h}`}
                                  className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2 py-0.5 text-rose-200"
                                >
                                  header: {h}
                                </span>
                              ))}
                              {fields.map((f) => (
                                <span
                                  key={`fld-${f}`}
                                  className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-amber-200"
                                >
                                  field: {f}
                                </span>
                              ))}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <div className="grid gap-4 lg:grid-cols-2">
                <section className="af-island p-5">
                  <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                    <Network className="h-3.5 w-3.5 text-zinc-400" />
                    Cross-Service Links ({fleet.crossServiceLinks.length})
                  </h2>
                  {fleet.crossServiceLinks.length === 0 ? (
                    <p className="text-xs text-zinc-400">No cross-service links detected yet.</p>
                  ) : (
                    <ul className="max-h-72 space-y-2 overflow-y-auto pr-1 font-mono text-xs">
                      {fleet.crossServiceLinks.map((link, idx) => (
                        <li
                          key={`${link.producerServiceId}-${link.consumerServiceId}-${idx}`}
                          className="af-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-zinc-300"
                        >
                          <span>
                            {link.producerServiceId} → {link.consumerServiceId}
                          </span>
                          <span className="rounded-full border border-[#fb923c]/25 bg-[#fb923c]/10 px-2.5 py-0.5 text-[0.7rem] text-[#fb923c]">
                            {link.protocol}:{link.channelName}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="af-island p-5">
                  <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                    Cross-Service Attack Paths ({fleet.crossServiceAttackPaths.length})
                  </h2>
                  {fleet.crossServiceAttackPaths.length === 0 ? (
                    <p className="text-xs text-zinc-400">No cross-service attack paths detected.</p>
                  ) : (
                    <ul className="max-h-72 space-y-2 overflow-y-auto pr-1 font-mono text-xs">
                      {fleet.crossServiceAttackPaths.map((p, idx) => (
                        <li
                          key={`${p.producerServiceId}-${p.consumerServiceId}-${idx}`}
                          className="af-subcard px-3.5 py-2.5 text-zinc-300"
                        >
                          <div>
                            [{p.producerServiceId}] {p.producerEntry} → [{p.consumerServiceId}]{' '}
                            {p.consumerSink}
                          </div>
                          <div className="mt-1 text-[0.76rem] text-zinc-400">
                            {p.protocol}:{p.channelName} ·{' '}
                            <span className={p.consumerGuarded ? 'text-emerald-400' : 'text-rose-400'}>
                              {p.consumerGuarded ? 'consumer guarded' : 'consumer unguarded'}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {incidents.length > 0 && (
                <section
                  data-testid="fleet-incidents-negotiation-panel"
                  className="af-island p-5"
                >
                  <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                    <MessageSquare className="h-3.5 w-3.5 text-[#fb923c]" />
                    Active Multi-Repo Incidents &amp; Peer Negotiation ({incidents.length})
                  </h2>
                  <div className="space-y-4">
                    {incidents.map((inc) => {
                      const draft = getIncidentReplyDraft(replyDrafts, inc);
                      const departmentOptions = getIncidentDepartmentOptions(inc);
                      return (
                        <div
                          key={inc.id}
                          data-testid={`fleet-incident-${inc.id}`}
                          className="af-subcard space-y-3 p-4 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-semibold text-zinc-100">{inc.title}</span>
                              <span className="ml-2 font-mono text-[0.76rem] text-zinc-400">{inc.id}</span>
                            </div>
                            <span className="rounded-full border border-[#fb923c]/30 bg-[#fb923c]/10 px-2.5 py-0.5 font-mono text-[0.76rem] text-[#fb923c]">
                              {inc.status}
                            </span>
                          </div>

                          <div className="max-h-72 space-y-1.5 overflow-y-auto border-l border-dashed border-[#2c2c35] pl-3 pr-1">
                            {inc.negotiationThread.map((msg) => (
                              <div key={msg.id} className="text-zinc-300">
                                <span className="font-mono text-[0.76rem] text-[#fb923c]">
                                  [{msg.fromDepartmentId} · {msg.kind}]
                                </span>{' '}
                                <span>{msg.body}</span>
                              </div>
                            ))}
                          </div>

                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleNegotiateReply(inc);
                            }}
                            className="flex flex-wrap items-center gap-2 pt-1"
                          >
                            <select
                              aria-label={`Sender department for ${inc.id}`}
                              value={draft.fromDepartmentId}
                              onChange={(e) =>
                                setReplyDrafts((prev) =>
                                  updateIncidentReplyDraft(prev, inc, {
                                    fromDepartmentId: e.target.value,
                                  }),
                                )
                              }
                              className="af-capsule-select h-8 font-mono"
                            >
                              {departmentOptions.map((deptId) => (
                                <option key={deptId} value={deptId}>
                                  {deptId}
                                </option>
                              ))}
                            </select>
                            <select
                              aria-label={`Reply kind for ${inc.id}`}
                              value={draft.replyKind}
                              onChange={(e) =>
                                setReplyDrafts((prev) =>
                                  updateIncidentReplyDraft(prev, inc, {
                                    replyKind: e.target.value as NegotiationMessageKind,
                                  }),
                                )
                              }
                              className="af-capsule-select h-8 font-mono"
                            >
                              <option value="proposal">proposal</option>
                              <option value="ack">ack</option>
                              <option value="counter">counter</option>
                              <option value="agreed">agreed</option>
                            </select>
                            <input
                              value={draft.replyBody}
                              onChange={(e) =>
                                setReplyDrafts((prev) =>
                                  updateIncidentReplyDraft(prev, inc, {
                                    replyBody: e.target.value,
                                  }),
                                )
                              }
                              placeholder="Peer negotiation message…"
                              className="af-capsule-input h-8 min-w-[200px] flex-1"
                            />
                            <Button
                              type="submit"
                              variant="secondary"
                              disabled={draft.replyBusy}
                            >
                              Send
                            </Button>
                          </form>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <LensToolbar
            lens={lens}
            onChangeLens={(next) => {
              setSelection(null);
              setL2Loading(true);
              setLens(next);
            }}
            includeGuarded={includeGuarded}
            onToggleIncludeGuarded={() => {
              setL2Loading(true);
              setIncludeGuarded((v) => !v);
            }}
            pkgFilter={pkgQuery}
            symbolFilter={symbolQuery}
            onPkgFilterChange={setPkgQuery}
            onSymbolFilterChange={setSymbolQuery}
            onApplyCveFilter={() => {
              setL2Loading(true);
              setAppliedCve({ pkg: pkgQuery.trim(), syms: symbolQuery.trim() });
            }}
            graphStats={l2Graph?.stats ?? null}
          />

          {/* Honest State Banners */}
          {l2Graph?.truncated && (
            <InlineAlert tone="warning">
              Showing top {l2Graph.stats.shownNodes} of {l2Graph.stats.totalNodesInRepo} security-relevant
              nodes to keep the graph legible.
            </InlineAlert>
          )}
          {l2Graph?.language === 'other' && l2Graph.nodes.length === 0 && (
            <InlineAlert tone="info">
              UNSUPPORTED_RUNTIME: Deep AST graph extraction supports Node.js/TypeScript and Python targets.
            </InlineAlert>
          )}
          {l2Graph?.reachabilitySummary && (
            <div className="af-island flex flex-wrap items-center gap-2 px-4 py-2.5 font-mono text-xs text-zinc-300">
              <span>
                Package <strong className="text-zinc-100">{l2Graph.reachabilitySummary.package}</strong>:{' '}
                {l2Graph.reachabilitySummary.pathCount} reachable entrypoint path(s)
              </span>
              {l2Graph.reachabilitySummary.conservativeFallbackUsed && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[0.76rem] text-amber-300">
                  <AlertTriangle className="h-3 w-3" />
                  Conservative Fallback · Ambiguous/Dynamic call handed off to Red Team AI
                </span>
              )}
            </div>
          )}

          {l2Loading && !l2Graph ? (
            <div className="af-island flex h-[500px] items-center justify-center text-xs text-zinc-400">
              Projecting {selectedTargetId} security graph ({lens})…
            </div>
          ) : l2Graph && l2Graph.nodes.length === 0 ? (
            <EmptyState
              icon={<Network className="h-5 w-5" />}
              title={`No matching nodes in '${lens}' lens`}
              description={
                lens === 'cve_reachability' && appliedCve.pkg
                  ? `0 reachable paths detected for package '${appliedCve.pkg}'. Try switching to Attack Surface or clearing the symbol filter.`
                  : 'No matching security entities exist in this lens for the selected target.'
              }
            />
          ) : (
            <div className="af-island flex flex-col overflow-hidden bg-[#0b0b0f]/95 lg:h-[560px] lg:flex-row">
              <div className="h-[460px] flex-1 lg:h-full">
                <ReactFlow
                  nodes={l2Nodes}
                  edges={l2Edges}
                  nodeTypes={NODE_TYPES}
                  onNodeClick={(_ev, node) => {
                    if (!l2Graph || node.type === 'rankHeader') return;
                    const found = l2Graph.nodes.find((n) => n.id === node.id);
                    if (found) {
                      setSelection({ kind: 'l2_node', targetId: l2Graph.targetId, node: found });
                    }
                  }}
                  onNodeMouseEnter={(_ev, node) => {
                    if (node.type !== 'rankHeader') {
                      scheduleHoverFocus(() => {
                        setHoveredL2EdgeId(null);
                        setHoveredL2NodeId(node.id);
                      });
                    }
                  }}
                  onNodeMouseLeave={clearHoverFocus}
                  onEdgeMouseEnter={(_ev, edge) =>
                    scheduleHoverFocus(() => {
                      setHoveredL2NodeId(null);
                      setHoveredL2EdgeId(edge.id);
                    })
                  }
                  onEdgeMouseLeave={clearHoverFocus}
                  onEdgeClick={(_ev, edge) => {
                    if (!l2Graph) return;
                    const found = l2Graph.edges.find((e) => e.id === edge.id);
                    if (found) {
                      setSelection({ kind: 'l2_edge', targetId: l2Graph.targetId, edge: found });
                    }
                  }}
                  fitView
                  minZoom={0.2}
                >
                  <Background color="#27272a" gap={20} />
                  <Controls />
                </ReactFlow>
              </div>
              <GraphInspectorRail
                selection={selection}
                onClose={() => setSelection(null)}
                onJumpToPeer={(peerId) => drillIntoService(peerId)}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
