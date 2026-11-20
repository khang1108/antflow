import type { OfficeActionDefinition } from '../../types';
import { applyWorkPose } from './animation';

export const workAction: OfficeActionDefinition = {
  id: 'work',
  clipKeywords: ['work', 'type', 'interact', 'sit', 'idle'],
  applyPose: applyWorkPose,
};
