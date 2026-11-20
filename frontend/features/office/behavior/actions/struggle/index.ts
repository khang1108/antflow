import type { OfficeActionDefinition } from '../../types';
import { applyStrugglePose } from './animation';

export const struggleAction: OfficeActionDefinition = {
  id: 'struggle',
  clipKeywords: ['struggle', 'fall', 'jump', 'flail', 'idle'],
  applyPose: applyStrugglePose,
};
