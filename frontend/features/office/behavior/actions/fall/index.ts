import type { OfficeActionDefinition } from '../../types';
import { applyFallPose } from './animation';

export const fallAction: OfficeActionDefinition = {
  id: 'fall',
  clipKeywords: ['fall', 'jump', 'land', 'idle'],
  applyPose: applyFallPose,
};

export {
  createDropFallState,
  DROP_PHYSICS_CONFIG,
  stepDropFall,
  type DropFallState,
} from './movement';
