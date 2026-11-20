import type { Edge, Node } from '@xyflow/react';
import type { WorkerAccentColor } from '@domain/index';

export type WorkforceNodeKind = 'trigger' | 'agent' | 'tool' | 'condition' | 'note';

export interface WorkforceNodeData extends Record<string, unknown> {
  kind: WorkforceNodeKind;
  title: string;
  subtitle: string;
  workerId?: string;
  initials?: string;
  accentColor?: WorkerAccentColor;
  whenToCall?: string;
  capabilities?: string[];
  hasWarning?: boolean;
}

export type WorkforceNode = Node<WorkforceNodeData, 'workforceNode'>;
export type WorkforceEdge = Edge<{ label?: string }>;
