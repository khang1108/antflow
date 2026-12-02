import {
  Background,
  Controls,
  MarkerType,
  ReactFlow
} from '@xyflow/react';
import {
  GitBranch
} from 'lucide-react';
import { useMemo } from 'react';
import { deriveCampaignFocus } from '../../model/campaignFocus';
import {
  projectCampaign,
  type CampaignRecord,
  type CampaignSession
} from '../../model/campaignWorkspace';
import { CampaignGraphFit } from '../CampaignGraphFit';
import { CampaignSessionNode, type SessionNode } from './CampaignSessionNode';
import type { WorkspaceProps } from './workspaceTypes';

const NODE_TYPES = { campaignSession: CampaignSessionNode };

export function SessionGraph({
  campaign,
  state,
  dispatch,
}: Pick<WorkspaceProps, 'state' | 'dispatch'> & { campaign: CampaignRecord }) {
  const snapshot = projectCampaign(campaign, state.cursor);
  const focus = deriveCampaignFocus(snapshot, state);
  const graph = useMemo(() => {
    const positions = (() => {
      const children = new Map<string, CampaignSession[]>();
      const roots: CampaignSession[] = [];
      for (const session of snapshot.sessions) {
        if (session.parentId && snapshot.sessions.some((p) => p.id === session.parentId)) {
          const list = children.get(session.parentId) ?? [];
          list.push(session);
          children.set(session.parentId, list);
        } else {
          roots.push(session);
        }
      }
      const pos = new Map<string, { x: number; y: number }>();
      let leafX = 0;
      const place = (session: CampaignSession, depth: number): number => {
        const kids = children.get(session.id) ?? [];
        if (kids.length === 0) {
          const x = leafX * 260;
          leafX += 1;
          pos.set(session.id, { x, y: depth * 125 });
          return x;
        }
        const xs = kids.map((kid) => place(kid, depth + 1));
        const x = (Math.min(...xs) + Math.max(...xs)) / 2;
        pos.set(session.id, { x, y: depth * 125 });
        return x;
      };
      roots.forEach((root) => place(root, 0));
      return pos;
    })();
    const nodes: SessionNode[] = snapshot.sessions.map((session, index) => ({
      id: session.id,
      type: 'campaignSession',
      ariaLabel: `${session.role}, ${session.finishedAt !== undefined && session.finishedAt <= snapshot.sequence ? 'Completed' : 'Running'}, owner ${session.owner}`,
      position: positions.get(session.id) ?? { x: 0, y: index * 120 },
      data: {
        session,
        completed:
          session.finishedAt !== undefined &&
          session.finishedAt <= snapshot.sequence,
        focused: session.id === state.focusedSessionId,
        related: focus?.sessionIds.includes(session.id) ?? false,
      },
    }));
    const edges = snapshot.sessions
      .filter(
        (session) =>
          session.parentId &&
          snapshot.sessions.some((parent) => parent.id === session.parentId),
      )
      .map((session) => ({
        id: `delegation-${session.id}`,
        source: session.parentId!,
        target: session.id,
        type: 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed, color: '#71717a' },
        style: { stroke: '#52525b', strokeWidth: 1.3 },
      }));
    return { nodes, edges };
  }, [snapshot.sessions, snapshot.sequence, state.focusedSessionId, focus]);
  return (
    <div
      className="campaign-graph"
      aria-label="Agent session delegation graph"
    >
      <ReactFlow
        key={campaign.id}
        nodes={graph.nodes}
        edges={graph.edges}
        nodeTypes={NODE_TYPES}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        minZoom={0.3}
        maxZoom={1.5}
        nodesDraggable={false}
        nodesConnectable={false}
        edgesFocusable={false}
        colorMode="dark"
        onNodeClick={(_, node) =>
          dispatch({ type: 'focus-session', sessionId: node.id })
        }
        onPaneClick={() => dispatch({ type: 'focus-session', sessionId: null })}
        proOptions={{ hideAttribution: true }}
      >
        <CampaignGraphFit itemCount={snapshot.sessions.length} />
        <Background color="#29292f" gap={22} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <div className="campaign-graph-caption">
        <GitBranch size={12} />
        Delegation lineage
      </div>
    </div>
  );
}
