import type { OfficeActionDefinition } from '../../types';
import { applyIdlePose } from './animation';

export const idleAction: OfficeActionDefinition = {
  id: 'idle',
  clipKeywords: ['idle', 'stand', 'breath'],
  applyPose: applyIdlePose,
};

export { stepIdleWandering } from './movement';
