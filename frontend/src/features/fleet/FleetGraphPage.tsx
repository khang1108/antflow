import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import { MessageSquare, Network, RefreshCw, Search, Send, ShieldAlert } from 'lucide-react';
import {
  fleetCoordinationApi,
  type FleetIncident,
  type NegotiationMessageKind,
} from '@/shared/api/fleetCoordinationApi';
import {
  fleetGraphApi,
  type FleetDispatchPlanResponse,
  type FleetKnowledgeGraph,
} from '@/shared/api/fleetGraphApi';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';

export function FleetGraphPage() {
  const [fleet, setFleet] = useState<FleetKnowledgeGraph | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pkgQuery, setPkgQuery] = useState('');
  const [symbolQuery, setSymbolQuery] = useState('');
  const [dispatchPlan, setDispatchPlan] = useState<FleetDispatchPlanResponse | null>(null);
  const [queryBusy, setQueryBusy] = useState(false);
  const [incidents, setIncidents] = useState<FleetIncident[]>([]);
  const [dispatchBusy, setDispatchBusy] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyKind, setReplyKind] = useState<NegotiationMessageKind>('agreed');
  const [replyBusy, setReplyBusy] = useState(false);

  const loadGraph = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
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
      setLoading(false);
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
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDispatchLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const pkg = pkgQuery.trim();
    const sym = symbolQuery.trim();
    if (!pkg) {
      setDispatchPlan(null);
      return;
    }
    setQueryBusy(true);
    setError(null);
    try {
      const res = await fleetGraphApi.planDispatch({
        package: pkg,
        ...(sym ? { symbols: [sym] } : {}),
      });
      setDispatchPlan(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dispatch lookup failed');
    } finally {
      setQueryBusy(false);
    }
  };

  const handleDispatchIncident = async () => {
    const pkg = pkgQuery.trim();
    const sym = symbolQuery.trim();
    setDispatchBusy(true);
    setError(null);
    try {
      const { incident } = await fleetCoordinationApi.dispatchIncident({
        title: pkg ? `CVE-${pkg}${sym ? `.${sym}` : ''} Coordinated Fix` : 'Cross-Service Incident',
        ...(pkg ? { package: pkg } : {}),
        ...(sym ? { symbols: [sym] } : {}),
      });
      setIncidents((prev) => [incident, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch incident');
    } finally {
      setDispatchBusy(false);
    }
  };

  const handleNegotiateReply = async (incident: FleetIncident) => {
    const text = replyBody.trim();
    if (!text) return;
    setReplyBusy(true);
    setError(null);
    try {
      const fromDept = incident.affectedDepartments[0] ?? 'fleet-command';
      const firstChannel = incident.sharedChannels[0];
      const { incident: updated } = await fleetCoordinationApi.postNegotiationMessage(incident.id, {
        fromDepartmentId: fromDept,
        kind: replyKind,
        body: text,
        ...(firstChannel ? { channelRef: `${firstChannel.protocol}:${firstChannel.channelName}` } : {}),
      });
      setIncidents((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
      setReplyBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post negotiation message');
    } finally {
      setReplyBusy(false);
    }
  };

  const affectedSet = useMemo(
    () => new Set(dispatchPlan?.affectedServices ?? []),
    [dispatchPlan],
  );

  const nodes: Node[] = useMemo(() => {
    if (!fleet) return [];
    return fleet.services.map((svc, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const isHighlighted = affectedSet.has(svc.targetId);
      return {
        id: svc.targetId,
        position: { x: 40 + col * 280, y: 40 + row * 150 },
        data: {
          label: (
            <div className="text-left">
              <div className="font-mono text-xs font-semibold text-zinc-100">{svc.targetId}</div>
              <div className="mt-1 font-mono text-[11px] text-zinc-400">
                {svc.files} files · {svc.entrypoints} entries · {svc.sinks} sinks
              </div>
            </div>
          ),
        },
        style: {
          background: isHighlighted ? '#1c1410' : '#111114',
          border: isHighlighted ? '1px solid #fb923c' : '1px solid #27272a',
          borderRadius: '10px',
          padding: '10px 14px',
          width: 230,
          color: '#f4f4f5',
        },
      };
    });
  }, [fleet, affectedSet]);

  const edges: Edge[] = useMemo(() => {
    if (!fleet) return [];
    return fleet.crossServiceLinks.map((link, idx) => {
      const isAffected =
        affectedSet.has(link.producerServiceId) || affectedSet.has(link.consumerServiceId);
      return {
        id: `${link.producerServiceId}-${link.consumerServiceId}-${link.protocol}-${idx}`,
        source: link.producerServiceId,
        target: link.consumerServiceId,
        label: `${link.protocol.toUpperCase()} · ${link.channelName}`,
        animated: isAffected,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: isAffected ? '#fb923c' : '#71717a',
        },
        style: {
          stroke: isAffected ? '#fb923c' : '#52525b',
          strokeWidth: isAffected ? 2 : 1.25,
        },
      };
    });
  }, [fleet, affectedSet]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fleet Knowledge Graph"
        subtitle="Cross-service topology (HTTP, Kafka, MQ, gRPC), CVE reachability, and peer-dispatch planning."
        actions={
          <Button
            variant="secondary"
            disabled={refreshing || loading}
            onClick={() => void loadGraph(true)}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Scanning…' : 'Rescan Fleet'}
          </Button>
        }
      />

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {/* Quick CVE / Dispatch Lookup */}
      <form
        onSubmit={(e) => void handleDispatchLookup(e)}
        className="flex flex-wrap items-end gap-3 rounded-lg border border-zinc-800 bg-[#111114] p-4"
      >
        <label className="min-w-[180px] flex-1 space-y-1">
          <span className="block text-[11px] font-medium text-zinc-400">
            CVE Package Lookup (TS &amp; Python)
          </span>
          <input
            value={pkgQuery}
            onChange={(e) => setPkgQuery(e.target.value)}
            placeholder="e.g. lodash or yaml"
            className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
          />
        </label>
        <label className="min-w-[160px] flex-1 space-y-1">
          <span className="block text-[11px] font-medium text-zinc-400">Symbol (optional)</span>
          <input
            value={symbolQuery}
            onChange={(e) => setSymbolQuery(e.target.value)}
            placeholder="e.g. defaultsDeep or load"
            className="h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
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
              setDispatchPlan(null);
            }}
          >
            Clear
          </Button>
        )}
      </form>

      {dispatchPlan && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#f97316]/30 bg-[#111114] p-4 text-xs">
          <div>
            <div className="font-semibold text-[#fb923c]">
              Dispatch Plan: {dispatchPlan.affectedServices.length} affected service(s) ·{' '}
              {dispatchPlan.sharedChannels.length} shared channel(s)
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {dispatchPlan.affectedServices.map((svc) => (
                <span
                  key={svc}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-zinc-200"
                >
                  {svc}
                </span>
              ))}
            </div>
          </div>
          <Button
            type="button"
            variant="primary"
            disabled={dispatchBusy || dispatchPlan.affectedServices.length === 0}
            onClick={() => void handleDispatchIncident()}
          >
            <Send className="h-3.5 w-3.5" />
            {dispatchBusy ? 'Dispatching…' : 'Dispatch to Affected Teams'}
          </Button>
        </div>
      )}

      {/* Interactive Service Map */}
      {loading ? (
        <div className="flex h-[380px] items-center justify-center rounded-lg border border-zinc-800 bg-[#111114] text-xs text-zinc-500">
          Building Fleet Knowledge Graph…
        </div>
      ) : !fleet || fleet.services.length === 0 ? (
        <EmptyState
          icon={<Network className="h-5 w-5" />}
          title="No registered services found"
          description="Register product targets with antflow.target.json to stitch the fleet graph."
        />
      ) : (
        <>
          <div className="h-[400px] overflow-hidden rounded-lg border border-zinc-800 bg-[#09090b]">
            <ReactFlow nodes={nodes} edges={edges} fitView>
              <Background color="#27272a" gap={20} />
              <Controls />
            </ReactFlow>
          </div>

          {/* Links & Cross-Service Attack Paths */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
              <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <Network className="h-3.5 w-3.5 text-zinc-400" />
                Cross-Service Links ({fleet.crossServiceLinks.length})
              </h2>
              {fleet.crossServiceLinks.length === 0 ? (
                <p className="text-xs text-zinc-500">No cross-service links detected yet.</p>
              ) : (
                <ul className="space-y-2 font-mono text-xs">
                  {fleet.crossServiceLinks.map((link, idx) => (
                    <li
                      key={`${link.producerServiceId}-${link.consumerServiceId}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800/80 bg-[#09090b] px-3 py-2 text-zinc-300"
                    >
                      <span>
                        {link.producerServiceId} → {link.consumerServiceId}
                      </span>
                      <span className="text-[#fb923c]">
                        {link.protocol}:{link.channelName}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
              <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                Cross-Service Attack Paths ({fleet.crossServiceAttackPaths.length})
              </h2>
              {fleet.crossServiceAttackPaths.length === 0 ? (
                <p className="text-xs text-zinc-500">No cross-service attack paths detected.</p>
              ) : (
                <ul className="space-y-2 font-mono text-xs">
                  {fleet.crossServiceAttackPaths.map((p, idx) => (
                    <li
                      key={`${p.producerServiceId}-${p.consumerServiceId}-${idx}`}
                      className="rounded border border-zinc-800/80 bg-[#09090b] px-3 py-2 text-zinc-300"
                    >
                      <div>
                        [{p.producerServiceId}] {p.producerEntry} → [{p.consumerServiceId}]{' '}
                        {p.consumerSink}
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-500">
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
            <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
              <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <MessageSquare className="h-3.5 w-3.5 text-[#fb923c]" />
                Active Multi-Repo Incidents &amp; Peer Negotiation ({incidents.length})
              </h2>
              <div className="space-y-4">
                {incidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="space-y-3 rounded-md border border-zinc-800/80 bg-[#09090b] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-zinc-100">{inc.title}</span>
                        <span className="ml-2 font-mono text-[11px] text-zinc-500">{inc.id}</span>
                      </div>
                      <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-[#fb923c]">
                        {inc.status}
                      </span>
                    </div>

                    <div className="space-y-1.5 border-l border-zinc-800 pl-3">
                      {inc.negotiationThread.map((msg) => (
                        <div key={msg.id} className="text-zinc-300">
                          <span className="font-mono text-[11px] text-[#fb923c]">
                            [{msg.fromDepartmentId} · {msg.kind}]
                          </span>{' '}
                          <span>{msg.body}</span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <select
                        value={replyKind}
                        onChange={(e) => setReplyKind(e.target.value as NegotiationMessageKind)}
                        className="h-8 rounded-md border border-zinc-800 bg-[#111114] px-2 font-mono text-xs text-zinc-200 outline-none"
                      >
                        <option value="proposal">proposal</option>
                        <option value="ack">ack</option>
                        <option value="counter">counter</option>
                        <option value="agreed">agreed</option>
                      </select>
                      <input
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                        placeholder="Peer negotiation message…"
                        className="h-8 min-w-[200px] flex-1 rounded-md border border-zinc-800 bg-[#111114] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={replyBusy}
                        onClick={() => void handleNegotiateReply(inc)}
                      >
                        Send
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
