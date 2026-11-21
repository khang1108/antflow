import type { Edge, Node } from '@xyflow/react';
import type { WorkerAccentColor } from '@domain/index';

export type WorkforceNodeKind = 'trigger' | 'agent' | 'tool' | 'condition' | 'note';

export interface WorkforceNodeData extends Record<string, unknown> {
  kind: WorkforceNodeKind;
  title: string;
  subtitle: string;
  workerId?: string;
  toolKind?: 'dual_oracle' | 'github_draft_pr' | 'tt77_report';
  predicateKey?:
    | 'has_confirmed_vulns'
    | 'has_high_or_critical'
    | 'dual_oracle_passed'
    | 'human_approval_gate';
  initials?: string;
  accentColor?: WorkerAccentColor;
  whenToCall?: string;
  capabilities?: string[];
  hasWarning?: boolean;
}

export type WorkforceNode = Node<WorkforceNodeData, 'workforceNode'>;
export type WorkforceEdge = Edge<{ label?: string }>;
