import type { OfficeActionDefinition } from '../../types';
import { applyWalkPose } from './animation';

export const walkAction: OfficeActionDefinition = {
  id: 'walk',
  clipKeywords: ['walk', 'run', 'jog', 'move'],
  applyPose: applyWalkPose,
};

export { advanceAgentMovement, lerpAngle } from './movement';
