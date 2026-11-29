import { Background, Controls, MarkerType, ReactFlow } from '@xyflow/react';
import { Button } from '@/shared/ui/Button';
import { CampaignGraphFit } from './CampaignGraphFit';
import { projectExecution } from '../model/campaignExecution';
import type { CampaignRecord, projectCampaign } from '../model/campaignWorkspace';

export function CampaignExecution({ campaign, snapshot, candidateId, taskId, relatedTaskIds = [], relatedCandidateIds = [], hasFocus = false, expanded, onToggleExpanded }: {
  campaign: CampaignRecord;
  snapshot: ReturnType<typeof projectCampaign>;
  candidateId: string | null;
  taskId?: string | null;
  relatedTaskIds?: readonly string[];
  relatedCandidateIds?: readonly string[];
  hasFocus?: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  const context = projectExecution(campaign, snapshot.sequence, { candidateId, taskId, expanded, taskIds: relatedTaskIds, candidateIds: relatedCandidateIds, scoped: hasFocus });
  if (!context) return (
    <div className="campaign-detail-view" role="status">
      <h3>{campaign.tier === 'T3' ? 'Analysis only · T3' : 'Execution context unavailable'}</h3>
      <p>No runnable sandbox telemetry is supplied in this snapshot. Hypotheses are not confirmed findings or Incidents.</p>
      <p>Evidence remains available separately; no request trace is invented.</p>
    </div>
  );
  const focusUnavailable = !expanded && ((candidateId && !snapshot.candidates.some((candidate) => candidate.id === candidateId)) ||
    (taskId && !snapshot.tasks.some((task) => task.id === taskId)));
  const graph = context.graph;
  const nodes = (graph?.nodes ?? []).map((node, index) => ({
    id: node.id,
    position: { x: index * 200, y: node.kind === 'service' ? 0 : 85 },
    data: { label: <><strong>{node.label}</strong><br /><span>{node.kind}{context.actions.some((action) => action.nodeId === node.id) ? ' · Recorded action' : ' · Static'}</span></> },
    style: { background: '#19191f', color: '#f4f4f5', border: '1px solid #52525b', borderRadius: 10, fontSize: 11, width: 175 },
  }));
  const edges = (graph?.edges ?? []).map((edge) => ({
    id: edge.id, source: edge.source, target: edge.target,
    markerEnd: { type: MarkerType.ArrowClosed, color: '#71717a' },
    style: { stroke: '#71717a', strokeDasharray: '4 4' },
  }));
  return (
    <div className="campaign-detail-view campaign-execution-view">
      <h3>Scoped sandbox context · {campaign.tier} · Demo</h3>
      <p>{context.instance.kind} instance: {context.instance.id} · revision {context.revision}</p>
      <p>Exploration state is not confirmation evidence. Clean verifier resets and independent controls are inspected in Evidence.</p>
      <div className="campaign-execution-scope">
        <span>{expanded ? 'User-expanded within sandbox inventory' : context.focused ? 'Selected investigation context' : 'Sandbox inventory scope'}</span>
        <Button size="xs" variant="secondary" onClick={onToggleExpanded}>{expanded ? 'Use focused context' : 'Expand within sandbox'}</Button>
      </div>
      {focusUnavailable && <p role="status">Selected investigation unavailable in this snapshot; no unrelated context was selected.</p>}
      <div className="campaign-instance-grid">
        {context.services.map((service) => (
          <article key={service.id}><h4>{service.label}</h4><p>Inventory: {service.inventorySource}</p><p>{service.endpoints.join(' · ') || 'Endpoint inventory unavailable'}</p></article>
        ))}
      </div>
      {graph && nodes.length > 0 ? (
        <>
          <p className="campaign-muted">{graph.level} static graph · {graph.revision} · Dashed edges are topology, not HTTP/DB request traces.</p>
          <div className="campaign-execution-graph" aria-label="Scoped sandbox static graph">
            <ReactFlow key={`${campaign.id}:${candidateId}:${taskId}:${relatedTaskIds.join('|')}:${relatedCandidateIds.join('|')}:${hasFocus}:${expanded}`} nodes={nodes} edges={edges} fitView minZoom={0.2} maxZoom={1.5} nodesDraggable={false} nodesConnectable={false} colorMode="dark" proOptions={{ hideAttribution: true }}>
              <CampaignGraphFit itemCount={nodes.length} /><Background color="#29292f" gap={22} /><Controls showInteractive={false} />
            </ReactFlow>
          </div>
        </>
      ) : <p className="campaign-quiet-note">{campaign.tier === 'T2' ? 'Inventory-only fallback · extractor unavailable. OpenAPI/observed inventory is not a static call graph.' : 'Static graph unavailable for this scope.'}</p>}
      <h3>Recorded actions</h3>
      {context.actions.length === 0 && <p>No recorded actions in this scope. Static relationships do not imply execution.</p>}
      {context.actions.map((action) => <article className="campaign-action-record" key={action.id}><strong>{action.kind} · {action.mapping === 'observed' ? 'Observed action' : 'Unmapped action'}</strong><p>{action.summary}</p><span className="campaign-muted">{action.nodeId ? `Static node ref: ${action.nodeId}` : 'No in-scope node path supplied'} · {action.traceRef ? `Recorded trace ref: ${action.traceRef}` : 'Trace unavailable'}</span></article>)}
    </div>
  );
}
