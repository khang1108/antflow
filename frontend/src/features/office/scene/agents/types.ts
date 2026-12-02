import { type MovableAgentState } from '../../behavior';
import { type CharacterVisualInstance } from '../characterAdapter';

export interface AgentRuntime extends MovableAgentState {
  displayName: string;
  preferredAnchorId?: string;
  visual: CharacterVisualInstance;
  badgeIcon?: 'work' | 'talk' | 'wait' | 'error' | 'done';
  lastDirectivePriority: number;
}
