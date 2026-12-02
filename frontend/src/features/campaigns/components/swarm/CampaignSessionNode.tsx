import { cn } from '@/shared/lib/cn';
import {
  Handle,
  Position,
  type Node,
  type NodeProps
} from '@xyflow/react';
import {
  Check,
  Radio
} from 'lucide-react';
import type {
  CampaignSession,
} from '../../model/campaignWorkspace';

export type SessionNode = Node<
  { session: CampaignSession; completed: boolean; focused: boolean; related: boolean },
  'campaignSession'
>;

function sessionRoleTone(owner: string): 'recon' | 'red' | 'blue' {
  const lower = owner.toLowerCase();
  if (lower.includes('recon') || lower.includes('intel') || lower.includes('triage') || lower.includes('arbiter')) return 'recon';
  if (lower.includes('blue')) return 'blue';
  return 'red';
}

export function CampaignSessionNode({ data }: NodeProps<SessionNode>) {
  const tone = sessionRoleTone(data.session.owner);
  return (
    <div
      className={cn('campaign-session-node', data.focused && 'is-focused', data.related && 'is-related')}
      data-role-tone={tone}
      title={`${data.completed ? 'Completed' : 'Running'} · ${data.session.task}`}
    >
      <Handle type="target" position={Position.Top} />
      <div className="campaign-node-heading">
        <span className={cn('campaign-node-status-dot', data.completed ? 'is-done' : 'is-active')}>
          {data.completed ? (
            <Check size={11} aria-label="Completed" />
          ) : (
            <Radio size={11} className="campaign-node-running" aria-label="Running" />
          )}
        </span>
        <strong>{data.session.role}</strong>
        <span className={cn('campaign-node-badge', data.completed ? 'is-done' : 'is-active')}>
          {data.completed ? (data.session.outcome ?? 'Done') : 'Active'}
        </span>
      </div>
      <span className="campaign-node-owner">{data.session.owner}</span>
      <span className="campaign-node-task">{data.session.task}</span>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
